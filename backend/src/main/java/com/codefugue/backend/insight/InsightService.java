package com.codefugue.backend.insight;

import com.codefugue.backend.wrapped.GitHubApi;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What teams want to know about their code, straight from GitHub:
 *  - one file: its code, who wrote most of it and when it last changed;
 *  - churn: how often each file changed in the last year (with complexity, this marks the risky spots);
 *  - pull requests: which files one changes, and by how much.
 * Results for public repos are cached (six hours for churn, ten minutes for the rest).
 */
@Service
public class InsightService {

    static final int MAX_CODE_LINES = 3000;
    static final int MAX_CHURN_PATHS = 200;
    private static final long CHURN_CACHE_MS = 6 * 60 * 60 * 1000L;
    private static final long SHORT_CACHE_MS = 10 * 60 * 1000L;
    private static final Pattern LAST_PAGE = Pattern.compile("[?&]page=(\\d+)>;\\s*rel=\"last\"");

    private final GitHubApi github;
    private final Map<String, Map.Entry<Long, Object>> cache = new ConcurrentHashMap<>();

    public InsightService(GitHubApi github) {
        this.github = github;
    }

    static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    /** A path for the contents API: every segment encoded, slashes kept. */
    static String encPath(String path) {
        List<String> segs = new ArrayList<>();
        for (String s : path.split("/")) segs.add(enc(s).replace("+", "%20"));
        return String.join("/", segs);
    }

    static int lastPage(String link) {
        if (link == null) return -1;
        Matcher m = LAST_PAGE.matcher(link);
        return m.find() ? Integer.parseInt(m.group(1)) : -1;
    }

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, long ttl, String token, Loader<T> loader) throws Exception {
        if (token == null) {
            var hit = cache.get(key);
            if (hit != null && System.currentTimeMillis() - hit.getKey() < ttl) return (T) hit.getValue();
        }
        T value = loader.load();
        if (token == null) {
            if (cache.size() > 2000) cache.clear();
            cache.put(key, Map.entry(System.currentTimeMillis(), value));
        }
        return value;
    }

    interface Loader<T> {
        T load() throws Exception;
    }

    /** One file: code (up to {@value MAX_CODE_LINES} lines), last change, main authors over its last 100 commits. */
    public Map<String, Object> file(String owner, String repo, String path, String token) throws Exception {
        String key = ("file:" + owner + "/" + repo + ":" + path).toLowerCase(Locale.ROOT);
        return cached(key, SHORT_CACHE_MS, token, () -> {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("path", path);
            JsonNode commits = github.page("/repos/" + owner + "/" + repo + "/commits?per_page=100&path=" + enc(path), token).body();
            Map<String, Map<String, Object>> authors = new LinkedHashMap<>();
            for (JsonNode c : commits) {
                String login = c.path("author").path("login").asString("");
                String name = c.path("commit").path("author").path("name").asString("Someone");
                String id = login.isEmpty() ? name : login;
                Map<String, Object> a = authors.computeIfAbsent(id, k -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("login", login.isEmpty() ? null : login);
                    m.put("name", name);
                    m.put("avatar", c.path("author").path("avatar_url").asString(null));
                    m.put("commits", 0);
                    return m;
                });
                a.put("commits", (int) a.get("commits") + 1);
            }
            List<Map<String, Object>> top = new ArrayList<>(authors.values());
            top.sort(Comparator.comparingInt((Map<String, Object> a) -> (int) a.get("commits")).reversed());
            out.put("authors", top.subList(0, Math.min(5, top.size())));
            out.put("commits", commits.size());
            out.put("moreCommits", commits.size() >= 100);
            if (!commits.isEmpty()) {
                JsonNode last = commits.get(0);
                Map<String, Object> change = new LinkedHashMap<>();
                change.put("date", last.path("commit").path("author").path("date").asString(null));
                change.put("author", last.path("author").path("login").asString(last.path("commit").path("author").path("name").asString("")));
                String msg = last.path("commit").path("message").asString("");
                change.put("message", msg.contains("\n") ? msg.substring(0, msg.indexOf('\n')) : msg);
                change.put("url", last.path("html_url").asString(null));
                out.put("lastChange", change);
            }
            out.put("code", code(owner, repo, path, token));
            return out;
        });
    }

    private Map<String, Object> code(String owner, String repo, String path, String token) {
        Map<String, Object> out = new LinkedHashMap<>();
        try {
            JsonNode c = github.page("/repos/" + owner + "/" + repo + "/contents/" + encPath(path), token).body();
            String b64 = c.path("content").asString("").replaceAll("\\s", "");
            String text = new String(Base64.getDecoder().decode(b64), StandardCharsets.UTF_8);
            String[] lines = text.split("\n", -1);
            out.put("text", lines.length > MAX_CODE_LINES ? String.join("\n", java.util.Arrays.copyOf(lines, MAX_CODE_LINES)) : text);
            out.put("lines", lines.length);
            out.put("truncated", lines.length > MAX_CODE_LINES);
            out.put("url", c.path("html_url").asString(null));
        } catch (Exception e) {
            out.put("text", null); // too big for the contents API, or binary
        }
        return out;
    }

    /** Commits that touched each path in the last year (GitHub counts them for us via pagination). */
    public Map<String, Integer> churn(String owner, String repo, List<String> paths, String token) throws Exception {
        List<String> sorted = paths.stream().sorted().toList();
        String key = ("churn:" + owner + "/" + repo + ":" + sorted.hashCode()).toLowerCase(Locale.ROOT);
        return cached(key, CHURN_CACHE_MS, token, () -> {
            String since = Instant.now().minus(365, ChronoUnit.DAYS).truncatedTo(ChronoUnit.DAYS).toString();
            try {
                return churnGraphql(owner, repo, sorted, since, token);
            } catch (GitHubApi.GitHubException e) {
                if (e.status() == 403 || e.status() == 429) throw e;
                // No token for GraphQL (local development): count with REST, one request per file.
            }
            Map<String, Integer> out = new ConcurrentHashMap<>();
            Semaphore limiter = new Semaphore(8);
            List<Future<?>> jobs = new ArrayList<>();
            try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
                for (String p : sorted) {
                    jobs.add(executor.submit(() -> {
                        limiter.acquire();
                        try {
                            GitHubApi.Page page = github.page("/repos/" + owner + "/" + repo + "/commits?per_page=1&since=" + since
                                    + "&path=" + enc(p), token);
                            int last = lastPage(page.link());
                            out.put(p, last > 0 ? last : page.body().size());
                        } finally {
                            limiter.release();
                        }
                        return null;
                    }));
                }
                for (Future<?> f : jobs) {
                    try {
                        f.get();
                    } catch (java.util.concurrent.ExecutionException e) {
                        if (e.getCause() instanceof GitHubApi.GitHubException g && (g.status() == 403 || g.status() == 429)) throw g;
                    }
                }
            }
            return new LinkedHashMap<>(out);
        });
    }

    static final int GRAPHQL_BATCH = 50;

    /**
     * Churn with GraphQL: one request counts the last year's commits for 50 files at once (four requests for 200
     * files, instead of 200 REST requests).
     */
    Map<String, Integer> churnGraphql(String owner, String repo, List<String> paths, String since, String token) throws Exception {
        Map<String, Integer> out = new LinkedHashMap<>();
        tools.jackson.databind.json.JsonMapper json = tools.jackson.databind.json.JsonMapper.builder().build();
        for (int from = 0; from < paths.size(); from += GRAPHQL_BATCH) {
            List<String> batch = paths.subList(from, Math.min(paths.size(), from + GRAPHQL_BATCH));
            StringBuilder q = new StringBuilder("query($owner:String!,$name:String!,$since:GitTimestamp!){repository(owner:$owner,name:$name)"
                    + "{defaultBranchRef{target{... on Commit{");
            for (int i = 0; i < batch.size(); i++) {
                q.append("f").append(i).append(":history(path:").append(json.writeValueAsString(batch.get(i)))
                        .append(",since:$since){totalCount} ");
            }
            q.append("}}}}}");
            JsonNode target = github.graphql(q.toString(), Map.of("owner", owner, "name", repo, "since", since), token)
                    .path("repository").path("defaultBranchRef").path("target");
            for (int i = 0; i < batch.size(); i++) out.put(batch.get(i), target.path("f" + i).path("totalCount").asInt(0));
        }
        return out;
    }

    /** Open pull requests, newest first. */
    public List<Map<String, Object>> pulls(String owner, String repo, String token) throws Exception {
        String key = ("pulls:" + owner + "/" + repo).toLowerCase(Locale.ROOT);
        return cached(key, SHORT_CACHE_MS, token, () -> {
            List<Map<String, Object>> out = new ArrayList<>();
            for (JsonNode p : github.page("/repos/" + owner + "/" + repo + "/pulls?state=open&per_page=30", token).body()) {
                out.add(Map.of("number", p.path("number").asInt(), "title", p.path("title").asString(""),
                        "author", p.path("user").path("login").asString("")));
            }
            return out;
        });
    }

    /** One pull request and its changed files (up to 300). */
    public Map<String, Object> pull(String owner, String repo, int number, String token) throws Exception {
        String key = ("pull:" + owner + "/" + repo + "#" + number).toLowerCase(Locale.ROOT);
        return cached(key, SHORT_CACHE_MS, token, () -> {
            JsonNode pr = github.page("/repos/" + owner + "/" + repo + "/pulls/" + number, token).body();
            List<Map<String, Object>> files = new ArrayList<>();
            for (int page = 1; page <= 3; page++) {
                JsonNode batch = github.page("/repos/" + owner + "/" + repo + "/pulls/" + number + "/files?per_page=100&page=" + page, token).body();
                for (JsonNode f : batch) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("path", f.path("filename").asString());
                    m.put("status", f.path("status").asString("modified"));
                    m.put("additions", f.path("additions").asInt());
                    m.put("deletions", f.path("deletions").asInt());
                    if (f.has("previous_filename")) m.put("previousPath", f.path("previous_filename").asString());
                    files.add(m);
                }
                if (batch.size() < 100) break;
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("number", number);
            out.put("title", pr.path("title").asString(""));
            out.put("state", pr.path("merged").asBoolean(false) ? "merged" : pr.path("state").asString("open"));
            out.put("author", pr.path("user").path("login").asString(""));
            out.put("url", pr.path("html_url").asString(null));
            out.put("files", files);
            return out;
        });
    }
}
