package com.codefugue.backend.compose;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Finished analyses of public repositories, shared by every visitor: the whole event stream is replayed in one
 * go instead of asking GitHub again. This is what lets Sonyx serve many people on one GitHub allowance, because
 * most visitors open the same popular repos.
 *
 * <ul>
 *   <li>Kept in memory (the most recent few hundred) and in the database (all of them, across restarts and servers).</li>
 *   <li>Each entry remembers the GitHub ETag of the repo's file tree. After {@link #CHECK_MS} the next visitor's
 *   request asks GitHub "has this changed?" with that ETag; an unchanged repo answers 304, which doesn't count
 *   against the allowance, and the saved city is used again. Only a changed repo is analysed again.</li>
 *   <li>Private repositories are never stored.</li>
 * </ul>
 * Also the source for pictures of a repo's city (link previews, README badges, pull request clips).
 */
@Component
public class AnalysisCache {

    private static final Logger log = LoggerFactory.getLogger(AnalysisCache.class);
    /** How long a saved city is used without asking GitHub whether the repo changed. */
    static final long CHECK_MS = 15 * 60 * 1000L;
    static final int MAX_ENTRIES = 300;

    /** A saved analysis. {@code checkedAt}: when GitHub last confirmed it was current. */
    public record Entry(long savedAt, long checkedAt, List<ComposeEvent> events, String branch, String etag) {
        public String repoName() {
            return ((ComposeEvent.RepoTree) events.getFirst()).repoName();
        }
    }

    /** A repo's city as files and imports, rebuilt from its cached events. */
    public record Snapshot(String repoName, int stars, int totalCodeFiles, List<FileNode> nodes, List<String[]> edges) {
    }

    private final Map<String, Entry> entries = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Entry> eldest) {
            return size() > MAX_ENTRIES;
        }
    };
    private final long checkMs;
    private final JdbcClient jdbc;
    private final JsonMapper mapper = JsonMapper.builder().build();
    private volatile boolean schemaReady;
    private volatile long dbDownUntil;

    public AnalysisCache() {
        this(CHECK_MS, null);
    }

    AnalysisCache(long checkMs) {
        this(checkMs, null);
    }

    AnalysisCache(long checkMs, JdbcClient jdbc) {
        this.checkMs = checkMs;
        this.jdbc = jdbc;
    }

    @Autowired
    public AnalysisCache(ObjectProvider<JdbcClient> jdbc) {
        this(CHECK_MS, jdbc.getIfAvailable());
    }

    static String key(String repoName, int maxFiles) {
        return repoName.toLowerCase(Locale.ROOT) + "#" + maxFiles;
    }

    /** The saved analysis, however old (the caller decides whether to check it with {@link #needsCheck}). */
    public Optional<Entry> lookup(String repoName, int maxFiles) {
        String key = key(repoName, maxFiles);
        synchronized (this) {
            Entry e = entries.get(key);
            if (e != null) return Optional.of(e);
        }
        Optional<Entry> stored = load(key);
        stored.ifPresent(e -> {
            synchronized (this) {
                entries.put(key, e);
            }
        });
        return stored;
    }

    public boolean needsCheck(Entry e) {
        return System.currentTimeMillis() - e.checkedAt() > checkMs;
    }

    /** The events of a saved analysis confirmed current within the last {@link #CHECK_MS} (no GitHub request needed). */
    public Optional<List<ComposeEvent>> get(String repoName, int maxFiles) {
        return lookup(repoName, maxFiles).filter(e -> !needsCheck(e)).map(Entry::events);
    }

    /** GitHub confirmed the repo hasn't changed: use the saved city for another {@link #CHECK_MS}. */
    public void confirm(String repoName, int maxFiles) {
        String key = key(repoName, maxFiles);
        Entry e;
        synchronized (this) {
            e = entries.get(key);
            if (e == null) return;
            e = new Entry(e.savedAt(), System.currentTimeMillis(), e.events(), e.branch(), e.etag());
            entries.put(key, e);
        }
        Entry saved = e;
        if (usable()) Thread.startVirtualThread(() -> touch(key, saved.checkedAt()));
    }

    public void put(List<ComposeEvent> events, int maxFiles) {
        put(events, maxFiles, null);
    }

    /** Stores a complete stream; ignored unless it is public, finished and has no error. */
    public void put(List<ComposeEvent> events, int maxFiles, GitHubAnalyzerService.Info info) {
        if (events.isEmpty() || !(events.getFirst() instanceof ComposeEvent.RepoTree tree) || tree.privateRepo()) return;
        if (!(events.getLast() instanceof ComposeEvent.CompositionReady)) return;
        if (events.stream().anyMatch(ev -> ev instanceof ComposeEvent.ErrorEvent)) return;
        long now = System.currentTimeMillis();
        String key = key(tree.repoName(), maxFiles);
        Entry e = new Entry(now, now, List.copyOf(events), info == null ? tree.branch() : info.branch, info == null ? null : info.treeEtag);
        synchronized (this) {
            entries.put(key, e);
        }
        if (usable()) Thread.startVirtualThread(() -> save(key, e));
    }

    public boolean isFresh(String repoName, int maxFiles, long withinMs) {
        return lookup(repoName, maxFiles).map(e -> System.currentTimeMillis() - e.checkedAt() < withinMs).orElse(false);
    }

    /** The newest saved city of a repo (whatever its size), for pictures. */
    public Optional<Snapshot> snapshot(String repoName) {
        String prefix = repoName.toLowerCase(Locale.ROOT) + "#";
        Entry best = null;
        synchronized (this) {
            for (var e : entries.entrySet()) {
                if (e.getKey().startsWith(prefix) && (best == null || e.getValue().savedAt() > best.savedAt())) best = e.getValue();
            }
        }
        if (best == null) best = loadNewest(repoName.toLowerCase(Locale.ROOT)).orElse(null);
        return best == null ? Optional.empty() : Optional.of(toSnapshot(best.events()));
    }

    static Snapshot toSnapshot(List<ComposeEvent> events) {
        ComposeEvent.RepoTree tree = (ComposeEvent.RepoTree) events.getFirst();
        Map<String, FileNode> nodes = new LinkedHashMap<>();
        for (FileNode n : tree.nodes()) nodes.put(n.id(), n);
        List<String[]> edges = new ArrayList<>();
        for (ComposeEvent ev : events) {
            if (ev instanceof ComposeEvent.NodeMetrics m) nodes.put(m.node().id(), m.node());
            else if (ev instanceof ComposeEvent.EdgeFound e) edges.add(new String[]{e.sourceId(), e.targetId()});
        }
        return new Snapshot(tree.repoName(), tree.stars(), tree.totalCodeFiles(), List.copyOf(nodes.values()), edges);
    }

    // ---------- database ----------

    private boolean usable() {
        return jdbc != null && System.currentTimeMillis() > dbDownUntil;
    }

    private void down(Exception e) {
        // The app keeps working from memory; try the database again in a minute.
        dbDownUntil = System.currentTimeMillis() + 60_000;
        log.debug("Analysis cache database unavailable: {}", e.getMessage());
    }

    private synchronized void ensureSchema() {
        if (schemaReady) return;
        jdbc.sql("""
                CREATE TABLE IF NOT EXISTS analysis_cache (
                    cache_key  TEXT        PRIMARY KEY,
                    repo       TEXT        NOT NULL,
                    branch     TEXT,
                    etag       TEXT,
                    events     TEXT        NOT NULL,
                    saved_at   TIMESTAMPTZ NOT NULL,
                    checked_at TIMESTAMPTZ NOT NULL
                )""").update();
        jdbc.sql("CREATE INDEX IF NOT EXISTS analysis_cache_repo ON analysis_cache (repo, saved_at DESC)").update();
        schemaReady = true;
    }

    private void save(String key, Entry e) {
        try {
            ensureSchema();
            jdbc.sql("""
                            INSERT INTO analysis_cache (cache_key, repo, branch, etag, events, saved_at, checked_at)
                            VALUES (:key, :repo, :branch, :etag, :events, :saved, :checked)
                            ON CONFLICT (cache_key) DO UPDATE SET branch = EXCLUDED.branch, etag = EXCLUDED.etag,
                                events = EXCLUDED.events, saved_at = EXCLUDED.saved_at, checked_at = EXCLUDED.checked_at""")
                    .param("key", key).param("repo", e.repoName().toLowerCase(Locale.ROOT)).param("branch", e.branch())
                    .param("etag", e.etag()).param("events", mapper.writeValueAsString(e.events()))
                    .param("saved", new Timestamp(e.savedAt())).param("checked", new Timestamp(e.checkedAt())).update();
        } catch (Exception ex) {
            down(ex);
        }
    }

    private void touch(String key, long checkedAt) {
        try {
            ensureSchema();
            jdbc.sql("UPDATE analysis_cache SET checked_at = :checked WHERE cache_key = :key")
                    .param("checked", new Timestamp(checkedAt)).param("key", key).update();
        } catch (Exception ex) {
            down(ex);
        }
    }

    private Optional<Entry> load(String key) {
        if (!usable()) return Optional.empty();
        try {
            ensureSchema();
            return jdbc.sql("SELECT branch, etag, events, saved_at, checked_at FROM analysis_cache WHERE cache_key = :key")
                    .param("key", key).query((rs, i) -> new Entry(rs.getTimestamp("saved_at").getTime(), rs.getTimestamp("checked_at").getTime(),
                            parse(rs.getString("events")), rs.getString("branch"), rs.getString("etag"))).optional();
        } catch (Exception ex) {
            down(ex);
            return Optional.empty();
        }
    }

    private Optional<Entry> loadNewest(String repo) {
        if (!usable()) return Optional.empty();
        try {
            ensureSchema();
            return jdbc.sql("SELECT branch, etag, events, saved_at, checked_at FROM analysis_cache WHERE repo = :repo ORDER BY saved_at DESC LIMIT 1")
                    .param("repo", repo).query((rs, i) -> new Entry(rs.getTimestamp("saved_at").getTime(), rs.getTimestamp("checked_at").getTime(),
                            parse(rs.getString("events")), rs.getString("branch"), rs.getString("etag"))).optional();
        } catch (Exception ex) {
            down(ex);
            return Optional.empty();
        }
    }

    /** Events back from their JSON (each carries its "type"). */
    List<ComposeEvent> parse(String json) {
        List<ComposeEvent> out = new ArrayList<>();
        for (JsonNode n : mapper.readTree(json)) {
            Class<? extends ComposeEvent> type = switch (n.path("type").asString()) {
                case "REPO_TREE" -> ComposeEvent.RepoTree.class;
                case "MORE_FILES" -> ComposeEvent.MoreFiles.class;
                case "NODE_METRICS" -> ComposeEvent.NodeMetrics.class;
                case "EDGE_FOUND" -> ComposeEvent.EdgeFound.class;
                case "DEPENDENCIES" -> ComposeEvent.Dependencies.class;
                case "COMPOSITION_READY" -> ComposeEvent.CompositionReady.class;
                default -> ComposeEvent.ErrorEvent.class;
            };
            out.add(mapper.treeToValue(n, type));
        }
        return out;
    }

    String serialise(List<ComposeEvent> events) {
        return mapper.writeValueAsString(events);
    }
}
