package com.codefugue.backend.compose;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.codefugue.backend.github.GitHubBudget;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class GitHubAnalyzerService {

    public static final int MAX_CODE_FILES = 48;
    /** Pro subscribers get bigger repositories analysed. */
    public static final int PRO_MAX_CODE_FILES = 120;
    static final int MAX_CONFIG_FILES = 8;
    static final int MAX_DOC_FILES = 6;
    private static final int MAX_CONCURRENT_FETCHES = 12;
    private static final int MAX_EDGES_PER_FILE = 6;
    /** Larger "source" files are almost always generated (register maps, bundles, data tables): skipped. */
    static final int MAX_FILE_BYTES = 400_000;
    /** Big repos load in stages: each stage adds this many more of the largest source files. */
    public static final int STAGE_FILES = 48;
    /** How far "load more" may go: free accounts get two stages, Pro many more. */
    public static final int MAX_TOTAL_FILES = 96;
    public static final int PRO_MAX_TOTAL_FILES = 480;

    private static final Set<String> CODE_EXTS = Set.of(
            ".java", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".go", ".rs", ".cpp", ".cc", ".h", ".hpp",
            ".c", ".cs", ".kt", ".swift", ".rb", ".php", ".scala"
    );
    private static final Set<String> CONFIG_EXTS = Set.of(
            ".json", ".yml", ".yaml", ".toml", ".xml", ".gradle", ".properties", ".ini", ".cfg"
    );
    private static final Set<String> CONFIG_NAMES = Set.of(
            "dockerfile", "makefile", "pom.xml", "package.json", "build.gradle", "cargo.toml", "go.mod",
            "pyproject.toml", "setup.py", "tsconfig.json", "requirements.txt", ".eslintrc", ".babelrc"
    );
    private static final Set<String> LOCK_FILES = Set.of(
            "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "cargo.lock", "poetry.lock", "go.sum", "composer.lock"
    );
    private static final Set<String> DOC_EXTS = Set.of(".md", ".mdx", ".rst", ".adoc");

    private static final Pattern COMPLEXITY_PATTERN =
            Pattern.compile("\\b(if|else|for|while|switch|case|catch)\\b|&&|\\|\\||\\?\\s*[^:?]+:");
    private static final Pattern CONCURRENCY_PATTERN =
            Pattern.compile("\\b(async|await|CompletableFuture|Thread|Executor\\w*|synchronized|WebSocket|Flux|Mono"
                    + "|Promise|goroutine|go\\s+func|chan|Mutex|tokio|asyncio|threading|Worker)\\b");
    /** Captures the imported module/path in JS/TS, Python, Java/Kotlin, Go, Rust, C/C++ and C#. */
    private static final Pattern IMPORT_PATTERN = Pattern.compile(
            "(?m)^\\s*(?:import\\s+(?:static\\s+)?(?:[\\w*{}\\s,]+\\s+from\\s+)?[\"']?([\\w./@-]+)"
                    + "|from\\s+([\\w.]+)\\s+import"
                    + "|#include\\s+[\"<]([\\w./-]+)"
                    + "|use\\s+([\\w:]+)"
                    + "|using\\s+([\\w.]+);)"
                    + "|require\\(\\s*[\"']([\\w./@-]+)[\"']\\s*\\)");

    private final HttpClient http = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NORMAL)
            .proxy(ProxySelector.getDefault()) // honour -Dhttps.proxyHost etc. if set
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    /** One slow file must not hold up the whole city: each request gives up after this long. */
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(25);
    private final JsonMapper mapper = JsonMapper.builder().build();
    /** From GITHUB_TOKEN: an environment variable or a line in backend/.env (see application.properties). */
    private final String githubToken;

    private final GitHubBudget budget;

    public GitHubAnalyzerService() {
        this(System.getenv("GITHUB_TOKEN"));
    }

    public GitHubAnalyzerService(String githubToken) {
        this(githubToken, new GitHubBudget());
    }

    @Autowired
    public GitHubAnalyzerService(@Value("${GITHUB_TOKEN:}") String githubToken, GitHubBudget budget) {
        this.githubToken = githubToken;
        this.budget = budget;
    }

    /** A finished analysis's GitHub details, so the cache can later ask "has this changed?" for free. */
    public static final class Info {
        volatile String branch;
        volatile String treeEtag;
    }

    /**
     * True if the repo's file tree is unchanged since {@code etag} (GitHub answers 304, which costs nothing when
     * the request is authorised). False if it changed. Throws if GitHub can't be asked right now.
     */
    public boolean unchanged(String repoName, String branch, String etag, String token) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create("https://api.github.com/repos/" + repoName + "/git/trees/"
                        + java.net.URLEncoder.encode(branch, java.nio.charset.StandardCharsets.UTF_8) + "?recursive=1"))
                .timeout(REQUEST_TIMEOUT)
                .header("User-Agent", "Sonyx")
                .header("If-None-Match", etag);
        String auth = token != null && !token.isBlank() ? token : githubToken;
        if (auth != null && !auth.isBlank()) req.header("Authorization", "Bearer " + auth);
        HttpResponse<Void> res = http.send(req.build(), HttpResponse.BodyHandlers.discarding());
        if (token == null || token.isBlank()) budget.record(res.headers());
        if (res.statusCode() == 304) return true;
        if (res.statusCode() == 200) return false;
        throw new RuntimeException("GitHub HTTP " + res.statusCode());
    }

    public void analyzeAndStream(String repoUrl, Consumer<ComposeEvent> emit) {
        analyzeAndStream(repoUrl, MAX_CODE_FILES, emit);
    }

    public void analyzeAndStream(String repoUrl, int maxCodeFiles, Consumer<ComposeEvent> emit) {
        analyzeAndStream(repoUrl, maxCodeFiles, null, emit);
    }

    /**
     * @param maxCodeFiles how many of the largest source files to analyse (more for Pro).
     * @param userToken    the signed-in user's GitHub token (private repos, Pro), or null for public access.
     */
    public void analyzeAndStream(String repoUrl, int maxCodeFiles, String userToken, Consumer<ComposeEvent> emit) {
        analyzeAndStream(repoUrl, maxCodeFiles, 0, userToken, emit);
    }

    /**
     * @param offset 0 for the first stage (the repo tree, config, docs and the largest source files). A later
     *               stage ("load more") skips the {@code offset} largest source files already shown and sends
     *               the next {@code maxCodeFiles} as a {@link ComposeEvent.MoreFiles} event.
     */
    public void analyzeAndStream(String repoUrl, int maxCodeFiles, int offset, String userToken, Consumer<ComposeEvent> emit) {
        analyzeAndStream(repoUrl, maxCodeFiles, offset, userToken, emit, null);
    }

    /** @param info filled in with the branch and the tree's ETag (for the cache's free change checks), or null */
    public void analyzeAndStream(String repoUrl, int maxCodeFiles, int offset, String userToken, Consumer<ComposeEvent> emit, Info info) {
        try {
            String[] parts = parseOwnerRepo(repoUrl);
            String owner = parts[0], repo = parts[1];

            JsonNode meta = fetchJson("https://api.github.com/repos/" + owner + "/" + repo, userToken);
            boolean privateRepo = meta.path("private").asBoolean(false);
            String branch = meta.path("default_branch").asString("main");
            int stars = meta.path("stargazers_count").asInt(0);
            int bpm = Math.clamp(76 + (int) (Math.log10(stars + 1) * 4), 76, 96);

            HttpResponse<String> treeRes = send("https://api.github.com/repos/" + owner + "/" + repo + "/git/trees/" + branch + "?recursive=1", userToken);
            JsonNode treeRoot = mapper.readTree(treeRes.body());
            if (info != null) {
                info.branch = branch;
                info.treeEtag = treeRes.headers().firstValue("etag").orElse(null);
            }

            List<JsonNode> code = new ArrayList<>(), config = new ArrayList<>(), docs = new ArrayList<>();
            for (JsonNode item : treeRoot.path("tree")) {
                if (!"blob".equals(item.path("type").asString())) continue;
                String path = item.path("path").asString();
                if (isIgnored(path) || item.path("size").asInt() > MAX_FILE_BYTES) continue;
                switch (classifyRole(path)) {
                    case "config" -> config.add(item);
                    case "docs" -> docs.add(item);
                    case "source", "test" -> code.add(item);
                    default -> { }
                }
            }

            Comparator<JsonNode> bySizeDesc = Comparator.comparingInt((JsonNode n) -> n.path("size").asInt()).reversed();
            code.sort(bySizeDesc);
            // Shallow config/doc files first (root README, package.json…), then the largest.
            Comparator<JsonNode> byShallowThenSize = Comparator
                    .comparingLong((JsonNode n) -> n.path("path").asString().chars().filter(c -> c == '/').count())
                    .thenComparing(bySizeDesc);
            // Package manifests first (their libraries become moons in the galaxy), then shallow, then large.
            config.sort(Comparator.comparing((JsonNode n) -> !ManifestParser.isManifest(n.path("path").asString()))
                    .thenComparing(byShallowThenSize));
            docs.sort(byShallowThenSize);

            List<JsonNode> selected = new ArrayList<>();
            int from = Math.min(offset, code.size());
            int to = Math.min(code.size(), from + maxCodeFiles);
            selected.addAll(code.subList(from, to));
            if (offset == 0) {
                selected.addAll(config.stream().limit(MAX_CONFIG_FILES).toList());
                selected.addAll(docs.stream().limit(MAX_DOC_FILES).toList());
            }

            List<FileNode> initialNodes = new ArrayList<>();
            for (JsonNode item : selected) initialNodes.add(baseNode(item));
            // Imports may point at files from earlier stages, so resolve them against everything shown so far.
            List<FileNode> known = new ArrayList<>(initialNodes);
            for (JsonNode item : code.subList(0, from)) known.add(baseNode(item));

            if (offset == 0) {
                emit.accept(new ComposeEvent.RepoTree(owner + "/" + repo, branch, bpm, stars, code.size(), to,
                        treeRoot.path("truncated").asBoolean(false), privateRepo, initialNodes));
            } else {
                emit.accept(new ComposeEvent.MoreFiles(initialNodes, to));
            }

            Semaphore limiter = new Semaphore(MAX_CONCURRENT_FETCHES);
            try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
                for (FileNode node : initialNodes) {
                    executor.submit(() -> {
                        limiter.acquire();
                        try {
                            String rawUrl = "https://raw.githubusercontent.com/" + owner + "/" + repo + "/"
                                    + branch + "/" + node.path();
                            String text = fetchText(rawUrl, privateRepo ? userToken : null);
                            emit.accept(new ComposeEvent.NodeMetrics(scanFile(node, text)));
                            if (ManifestParser.isManifest(node.path())) {
                                ManifestParser.parse(node.path(), text).ifPresent(m -> emit.accept(new ComposeEvent.Dependencies(
                                        node.id(), m.ecosystem(), m.dependencies(), m.devDependencies())));
                            }

                            if (isCode(node)) {
                                for (String targetId : resolveImports(text, known, node.id())) {
                                    emit.accept(new ComposeEvent.EdgeFound(node.id(), targetId));
                                }
                            }
                        } catch (Exception ignored) {
                            // One unreadable file shouldn't stop the composition.
                        } finally {
                            limiter.release();
                        }
                        return null;
                    });
                }
            }

            emit.accept(new ComposeEvent.CompositionReady(initialNodes.size()));
        } catch (Exception e) {
            String msg = e.getMessage() == null ? "" : e.getMessage();
            if (msg.startsWith("GitHub HTTP 404 for https://api.github.com/repos/")) {
                // GitHub answers 404 for private repos it won't show you, so this is usually "private".
                emit.accept(new ComposeEvent.ErrorEvent(userToken == null
                        ? "Repository not found. If it's private, connect your private repos (Sonyx Pro)."
                        : "Repository not found, or your GitHub account can't see it."));
            } else if (msg.startsWith("GitHub HTTP 403") || msg.startsWith("GitHub HTTP 429")) {
                emit.accept(userToken == null
                        ? ComposeEvent.ErrorEvent.signIn()
                        : new ComposeEvent.ErrorEvent("Your GitHub account has used its hourly allowance. Try again in a few minutes."));
            } else if (msg.startsWith("GitHub HTTP 5")) {
                emit.accept(new ComposeEvent.ErrorEvent("GitHub is having trouble right now. Try again shortly."));
            } else if (msg.startsWith("Use format")) {
                emit.accept(new ComposeEvent.ErrorEvent("That doesn't look like a repository. Use owner/name, for example facebook/react."));
            } else {
                emit.accept(new ComposeEvent.ErrorEvent("Couldn't read that repository: " + msg));
            }
        }
    }

    private static FileNode baseNode(JsonNode item) {
        String path = item.path("path").asString();
        String dir = path.contains("/") ? path.substring(0, path.lastIndexOf('/')) : "";
        int depth = (int) path.chars().filter(ch -> ch == '/').count();
        int approxLoc = Math.max(5, item.path("size").asInt() / 35);
        return new FileNode(path, path, dir, depth, approxLoc, 1, 0, 0, classifyRole(path), false);
    }

    FileNode scanFile(FileNode base, String text) {
        int loc = (int) text.lines().filter(l -> !l.isBlank()).count();
        boolean code = isCode(base);
        int complexity = code ? 1 + countMatches(COMPLEXITY_PATTERN, text) : 1;
        int concurrency = code ? countMatches(CONCURRENCY_PATTERN, text) : 0;
        int imports = code ? countMatches(IMPORT_PATTERN, text) : 0;
        return new FileNode(base.id(), base.path(), base.directory(), base.depth(),
                Math.max(1, loc), complexity, concurrency, imports, base.role(), true);
    }

    /** Resolves import statements to other sampled files by matching the imported module's leaf name. */
    List<String> resolveImports(String code, List<FileNode> allNodes, String selfId) {
        List<String> targets = new ArrayList<>();
        Matcher m = IMPORT_PATTERN.matcher(code);
        while (m.find() && targets.size() < MAX_EDGES_PER_FILE) {
            String token = firstGroup(m);
            if (token == null) continue;
            String leaf = leafName(token);
            if (leaf.length() < 2) continue;
            for (FileNode candidate : allNodes) {
                if (candidate.id().equals(selfId) || !isCode(candidate) || targets.contains(candidate.id())) continue;
                if (matchesLeaf(candidate.path(), leaf)) {
                    targets.add(candidate.id());
                    break;
                }
            }
        }
        return targets;
    }

    private static String firstGroup(Matcher m) {
        for (int g = 1; g <= m.groupCount(); g++) {
            if (m.group(g) != null) return m.group(g);
        }
        return null;
    }

    /** "./router" → "router", "com.foo.UserService" → "UserService", "crate::net::conn" → "conn". */
    static String leafName(String token) {
        String t = token.replace("::", "/").replaceAll("[/.]+$", "");
        // Strip a file extension on path-style imports ("./a/b.js", "util.h").
        if (t.contains("/") || t.startsWith(".")) {
            t = t.replaceAll("\\.(js|jsx|ts|tsx|mjs|h|hpp)$", "");
            return t.substring(t.lastIndexOf('/') + 1);
        }
        t = t.replaceAll("\\.(h|hpp)$", "");
        return t.contains(".") ? t.substring(t.lastIndexOf('.') + 1) : t;
    }

    /** True if the file's base name is the leaf, or it is an index/__init__/mod file inside a folder named leaf. */
    static boolean matchesLeaf(String path, String leaf) {
        String file = path.substring(path.lastIndexOf('/') + 1);
        int dot = file.lastIndexOf('.');
        String base = dot > 0 ? file.substring(0, dot) : file;
        if (base.equals(leaf)) return true;
        if (base.equals("index") || base.equals("__init__") || base.equals("mod")) {
            String parent = path.contains("/") ? path.substring(0, path.lastIndexOf('/')) : "";
            return parent.endsWith("/" + leaf) || parent.equals(leaf);
        }
        return false;
    }

    static String classifyRole(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        String file = lower.substring(lower.lastIndexOf('/') + 1);
        String ext = file.contains(".") ? file.substring(file.lastIndexOf('.')) : "";
        if (LOCK_FILES.contains(file)) return "ignored";
        if (DOC_EXTS.contains(ext) || file.equals("license")) return "docs";
        if (CODE_EXTS.contains(ext)) {
            boolean test = lower.contains("/test/") || lower.contains("/tests/") || lower.startsWith("test/")
                    || lower.startsWith("tests/") || lower.contains("__tests__") || lower.contains("/spec/")
                    || file.contains(".test.") || file.contains(".spec.") || file.startsWith("test_")
                    || file.endsWith("_test.go") || file.matches(".*tests?\\.(java|kt|cs|scala)$");
            if (test) return "test";
            if (file.startsWith("setup.") || file.contains(".config.")) return "config";
            return "source";
        }
        if (CONFIG_NAMES.contains(file) || CONFIG_EXTS.contains(ext)) return "config";
        return "ignored";
    }

    private static boolean isCode(FileNode n) {
        return n.role().equals("source") || n.role().equals("test");
    }

    private int countMatches(Pattern p, String text) {
        int count = 0;
        Matcher m = p.matcher(text);
        while (m.find()) count++;
        return count;
    }

    private JsonNode fetchJson(String url, String userToken) throws Exception {
        return mapper.readTree(fetchText(url, userToken));
    }

    /** The user's token (private repos) wins; otherwise the server's GITHUB_TOKEN for API calls. */
    private String fetchText(String url, String userToken) throws Exception {
        return send(url, userToken).body();
    }

    private HttpResponse<String> send(String url, String userToken) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(url))
                .timeout(REQUEST_TIMEOUT)
                .header("User-Agent", "Sonyx");
        if (userToken != null && !userToken.isBlank()) {
            req.header("Authorization", "Bearer " + userToken);
        } else if (githubToken != null && !githubToken.isBlank() && url.contains("api.github.com")) {
            req.header("Authorization", "Bearer " + githubToken);
        }
        HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
        // Calls on the server's allowance: keep track of how much is left (see GitHubBudget).
        if ((userToken == null || userToken.isBlank()) && url.contains("api.github.com")) budget.record(res.headers());
        if (res.statusCode() >= 400) {
            throw new RuntimeException("GitHub HTTP " + res.statusCode() + " for " + url);
        }
        return res;
    }

    static String[] parseOwnerRepo(String input) {
        String cleaned = input.trim()
                .replaceAll("^https?://(www\\.)?github\\.com/", "")
                .replaceAll("\\.git$", "")
                .replaceAll("/+$", "");
        String[] segs = cleaned.split("/");
        if (segs.length < 2) throw new IllegalArgumentException("Use format https://github.com/owner/repo");
        return new String[]{segs[0], segs[1]};
    }

    private boolean isIgnored(String p) {
        return p.contains("node_modules/") || p.contains(".min.") || p.contains("dist/") || p.contains("build/")
                || p.contains("vendor/") || p.contains("third_party/") || p.startsWith(".github/");
    }
}
