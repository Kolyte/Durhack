package com.codefugue.backend.compose;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Finished analyses of public repositories, kept in memory so the next visitor gets the city at once
 * (the whole event stream is replayed in one go instead of re-reading GitHub). Also the source for
 * pictures of a repo's city (link previews, README badges). Private repositories are never stored.
 */
@Component
public class AnalysisCache {

    static final long TTL_MS = 12 * 60 * 60 * 1000L;
    static final int MAX_ENTRIES = 300;

    record Entry(long at, List<ComposeEvent> events) {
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
    private final long ttlMs;

    public AnalysisCache() {
        this(TTL_MS);
    }

    AnalysisCache(long ttlMs) {
        this.ttlMs = ttlMs;
    }

    static String key(String repoName, int maxFiles) {
        return repoName.toLowerCase(Locale.ROOT) + "#" + maxFiles;
    }

    /** The events of a finished, public, error-free analysis (in the order they were sent). */
    public synchronized Optional<List<ComposeEvent>> get(String repoName, int maxFiles) {
        Entry e = entries.get(key(repoName, maxFiles));
        if (e == null || System.currentTimeMillis() - e.at() > ttlMs) return Optional.empty();
        return Optional.of(e.events());
    }

    /** Stores a complete stream; ignored unless it is public, finished and has no error. */
    public synchronized void put(List<ComposeEvent> events, int maxFiles) {
        if (events.isEmpty() || !(events.getFirst() instanceof ComposeEvent.RepoTree tree) || tree.privateRepo()) return;
        if (!(events.getLast() instanceof ComposeEvent.CompositionReady)) return;
        if (events.stream().anyMatch(ev -> ev instanceof ComposeEvent.ErrorEvent)) return;
        entries.put(key(tree.repoName(), maxFiles), new Entry(System.currentTimeMillis(), List.copyOf(events)));
    }

    /** The newest cached city of a repo (whatever its size), for pictures. */
    public synchronized Optional<Snapshot> snapshot(String repoName) {
        String prefix = repoName.toLowerCase(Locale.ROOT) + "#";
        Entry best = null;
        for (var e : entries.entrySet()) {
            if (!e.getKey().startsWith(prefix) || System.currentTimeMillis() - e.getValue().at() > ttlMs) continue;
            if (best == null || e.getValue().at() > best.at()) best = e.getValue();
        }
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

    public synchronized boolean isFresh(String repoName, int maxFiles, long withinMs) {
        Entry e = entries.get(key(repoName, maxFiles));
        return e != null && System.currentTimeMillis() - e.at() < withinMs;
    }
}
