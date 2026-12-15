package com.codefugue.backend.share;

import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.compose.ComposeEvent;
import com.codefugue.backend.compose.GitHubAnalyzerService;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import com.codefugue.backend.ranking.RankingEntry;
import com.codefugue.backend.ranking.RankingRepository;
import com.codefugue.backend.wrapped.WrappedService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Sharing, for growth:
 *  - /badge/{owner}/{repo}.svg: a README badge with the repo's Code DNA score and leaderboard rank.
 *  - /r/{owner}/{repo} and /w/{login}: share links. Chat apps and social sites read their Open Graph tags
 *    (title, description, preview image) without running JavaScript; people are sent straight on to the app.
 *  - /og/...png: the preview images.
 */
@RestController
public class ShareController {

    private static final Logger log = LoggerFactory.getLogger(ShareController.class);
    private static final MediaType SVG = MediaType.valueOf("image/svg+xml");

    private final RankingRepository rankings;
    private final WrappedService wrapped;
    private final AnalysisCache cities;
    private final GitHubAnalyzerService analyzer;
    private final com.codefugue.backend.github.GitHubBudget budget;
    private final com.codefugue.backend.insight.InsightService insight;
    /** Pull request clips already drawn (repo#number#sha → GIF). */
    private final Map<String, byte[]> clips = java.util.Collections.synchronizedMap(new java.util.LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
            return size() > 60;
        }
    });
    /** Repos being analysed because someone asked for their picture (at most a few per hour). */
    private final Set<String> analysing = ConcurrentHashMap.newKeySet();
    private final Deque<Long> recentStarts = new ArrayDeque<>();
    static final int MAX_PICTURE_ANALYSES_PER_HOUR = 30;

    public ShareController(RankingRepository rankings, WrappedService wrapped, AnalysisCache cities, GitHubAnalyzerService analyzer,
                           com.codefugue.backend.insight.InsightService insight, com.codefugue.backend.github.GitHubBudget budget) {
        this.insight = insight;
        this.budget = budget;
        this.rankings = rankings;
        this.wrapped = wrapped;
        this.cities = cities;
        this.analyzer = analyzer;
    }

    /**
     * The README picture badge: a small card with the repo's Code City. A repo nobody has opened yet is
     * analysed in the background, so the next request (GitHub refreshes README images) shows its city.
     */
    @GetMapping("/badge/{owner}/{repo}/city.svg")
    public ResponseEntity<String> cityBadge(@PathVariable String owner, @PathVariable String repo) {
        RepoRef ref = RepoRef.parse(owner, repo);
        if (ref == null) return ResponseEntity.notFound().build();
        var faces = cityFaces(ref, 175, 120, 60);
        return ResponseEntity.ok()
                .contentType(SVG)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(faces == null ? 0 : 6)).cachePublic())
                .body(Badge.city(ref.full(), faces));
    }

    /**
     * The pull request bot's clip: an animated GIF of what a public pull request does to the repo's city.
     * Drawn once per head commit (the bot adds ?sha=… so GitHub's image proxy fetches a new one after a push).
     */
    @GetMapping("/og/pr/{owner}/{repo}/{number}.gif")
    public ResponseEntity<byte[]> pullRequestClip(@PathVariable String owner, @PathVariable String repo, @PathVariable int number,
                                                  @org.springframework.web.bind.annotation.RequestParam(required = false) String sha) throws Exception {
        RepoRef ref = RepoRef.parse(owner, repo);
        if (ref == null || number < 1) return ResponseEntity.notFound().build();
        var snap = cities.snapshot(ref.full());
        if (snap.isEmpty()) {
            analyseInBackground(ref.full());
            return ResponseEntity.status(503).header("Retry-After", "30").build();
        }
        String key = ref.key() + "#" + number + "#" + (sha == null ? "" : sha);
        byte[] gif = clips.get(key);
        if (gif == null) {
            Map<String, Object> pr;
            try {
                pr = insight.pull(ref.owner(), ref.name(), number, null);
            } catch (Exception e) {
                return ResponseEntity.notFound().build();
            }
            @SuppressWarnings("unchecked")
            java.util.List<Map<String, Object>> files = (java.util.List<Map<String, Object>>) pr.get("files");
            java.util.List<PrClip.Change> changes = files.stream().map(f -> new PrClip.Change((String) f.get("path"),
                    (String) f.get("status"), (int) f.get("additions"), (int) f.get("deletions"))).toList();
            gif = PrClip.gif(snap.get(), changes, "#" + number + " " + pr.get("title"));
            clips.put(key, gif);
        }
        return ResponseEntity.ok().contentType(MediaType.IMAGE_GIF)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(sha == null ? 1 : 24)).cachePublic()).body(gif);
    }

    /** The repo's city, fitted into width × height, or null while it hasn't been analysed (then it starts). */
    private java.util.List<CityPicture.Face> cityFaces(RepoRef ref, int width, int height, int maxFiles) {
        var snap = cities.snapshot(ref.full());
        if (snap.isPresent() && !snap.get().nodes().isEmpty()) return CityPicture.faces(snap.get(), width, height, maxFiles);
        analyseInBackground(ref.full());
        return null;
    }

    private void analyseInBackground(String repo) {
        synchronized (recentStarts) {
            long now = System.currentTimeMillis();
            while (!recentStarts.isEmpty() && now - recentStarts.peekFirst() > 3_600_000) recentStarts.pollFirst();
            if (recentStarts.size() >= MAX_PICTURE_ANALYSES_PER_HOUR || budget.lowForAnonymous()
                    || !analysing.add(repo.toLowerCase(Locale.ROOT))) return;
            recentStarts.addLast(now);
        }
        Thread.startVirtualThread(() -> {
            try {
                java.util.List<ComposeEvent> events = new java.util.ArrayList<>();
                GitHubAnalyzerService.Info info = new GitHubAnalyzerService.Info();
                analyzer.analyzeAndStream("https://github.com/" + repo, GitHubAnalyzerService.MAX_CODE_FILES, 0, null, ev -> {
                    synchronized (events) {
                        events.add(ev);
                    }
                }, info);
                synchronized (events) {
                    cities.put(events, GitHubAnalyzerService.MAX_CODE_FILES, info);
                }
            } finally {
                analysing.remove(repo.toLowerCase(Locale.ROOT));
            }
        });
    }

    @GetMapping("/badge/{owner}/{repo}.svg")
    public ResponseEntity<String> badge(@PathVariable String owner, @PathVariable String repo) {
        RepoRef ref = RepoRef.parse(owner, repo);
        String value;
        String color;
        if (ref == null) {
            value = "invalid repo";
            color = "#9f1239";
        } else {
            Optional<RankingEntry> entry = lookup(ref);
            if (entry.isPresent()) {
                double score = entry.get().score();
                int rank = rank(score);
                value = String.format(Locale.ROOT, "score %.1f", score) + (rank > 0 ? " · #" + rank : "");
                color = score >= 70 ? "#db2777" : score >= 40 ? "#7c3aed" : "#0d9488";
            } else {
                value = "▶ listen";
                color = "#0d9488";
            }
        }
        return ResponseEntity.ok()
                .contentType(SVG)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .body(Badge.svg("🎧 sonyx", value, color));
    }

    @GetMapping(value = "/r/{owner}/{repo}", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> repoPage(@PathVariable String owner, @PathVariable String repo) {
        RepoRef ref = RepoRef.parse(owner, repo);
        if (ref == null) return ResponseEntity.status(302).header("Location", "/").build();
        Optional<RankingEntry> entry = lookup(ref);
        String title = "Hear " + ref.full() + " as music · Sonyx";
        String description = entry
                .map(e -> String.format(Locale.ROOT, "Code DNA score %.1f. Explore %s as a 3D city, galaxy and tree, with music generated from its structure.", e.score(), ref.full()))
                .orElse("Explore " + ref.full() + " as a 3D city, galaxy and tree, with ambient music generated from its structure.");
        String target = "/?repo=" + ref.full();
        String image = origin() + "/og/r/" + ref.full() + ".png";
        return html(page(title, description, image, origin() + "/r/" + ref.full(), target));
    }

    /** Short address printed on Wrapped share images. */
    @GetMapping({"/wrapped", "/wrapped/"})
    public ResponseEntity<Void> wrappedHome() {
        return ResponseEntity.status(302).header("Location", "/wrapped.html").build();
    }

    @GetMapping(value = "/w/{login}", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> wrappedPage(@PathVariable String login) {
        if (!WrappedService.validLogin(login)) return ResponseEntity.status(302).header("Location", "/wrapped.html").build();
        String title = "@" + login + "'s Sonyx Wrapped: their GitHub year as music";
        String description = "Top languages become genres, the biggest repo becomes the hit single. Get yours.";
        return html(page(title, description, origin() + "/og/w/" + login + ".png", origin() + "/w/" + login,
                "/wrapped.html?u=" + login));
    }

    @GetMapping("/og/r/{owner}/{repo}.png")
    public ResponseEntity<byte[]> repoImage(@PathVariable String owner, @PathVariable String repo) throws Exception {
        RepoRef ref = RepoRef.parse(owner, repo);
        if (ref == null) return ResponseEntity.notFound().build();
        RankingEntry entry = lookup(ref).orElse(null);
        var city = cityFaces(ref, 680, 500, 160);
        return png(OgImages.repoCard(ref.full(), entry, entry == null ? 0 : rank(entry.score()), city));
    }

    @GetMapping("/og/w/{login}.png")
    public ResponseEntity<byte[]> wrappedImage(@PathVariable String login) throws Exception {
        if (!WrappedService.validLogin(login)) return ResponseEntity.notFound().build();
        try {
            Map<String, Object> w = wrapped.wrap(login);
            @SuppressWarnings("unchecked")
            Map<String, String> persona = (Map<String, String>) w.get("persona");
            return png(OgImages.wrappedCard((String) w.get("login"), (String) w.get("name"), (String) w.get("genre"),
                    persona.get("title"), (int) w.get("score"), (long) w.get("stars"), (int) w.get("repos")));
        } catch (Exception e) {
            // GitHub unavailable: a generic Wrapped card still makes a nice preview.
            return png(OgImages.wrappedCard(login, "@" + login, null, null, 0, 0, 0));
        }
    }

    private Optional<RankingEntry> lookup(RepoRef ref) {
        try {
            return rankings.latest(ref.key());
        } catch (Exception e) {
            log.debug("Leaderboard unavailable for {}: {}", ref.full(), e.getMessage());
            return Optional.empty();
        }
    }

    private int rank(double score) {
        try {
            return rankings.rankOf(score);
        } catch (Exception e) {
            return 0;
        }
    }

    private static ResponseEntity<String> html(String body) {
        return ResponseEntity.ok().contentType(MediaType.TEXT_HTML)
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePublic()).body(body);
    }

    private static ResponseEntity<byte[]> png(byte[] bytes) {
        return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(6)).cachePublic()).body(bytes);
    }

    private static String origin() {
        return ServletUriComponentsBuilder.fromCurrentContextPath().build().toUriString();
    }

    /** A tiny page: Open Graph / Twitter tags for link previews, then straight on to the app. */
    static String page(String title, String description, String image, String url, String target) {
        String t = RepoRef.escape(title);
        String d = RepoRef.escape(description);
        String i = RepoRef.escape(image);
        String u = RepoRef.escape(url);
        String go = RepoRef.escape(target);
        return """
                <!doctype html>
                <html lang="en"><head>
                <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
                <title>%1$s</title>
                <meta name="description" content="%2$s">
                <meta property="og:type" content="website">
                <meta property="og:site_name" content="Sonyx">
                <meta property="og:title" content="%1$s">
                <meta property="og:description" content="%2$s">
                <meta property="og:image" content="%3$s">
                <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
                <meta property="og:url" content="%4$s">
                <meta name="twitter:card" content="summary_large_image">
                <meta name="twitter:title" content="%1$s">
                <meta name="twitter:description" content="%2$s">
                <meta name="twitter:image" content="%3$s">
                <meta http-equiv="refresh" content="0; url=%5$s">
                <link rel="canonical" href="%4$s">
                <style>body{margin:0;display:grid;place-items:center;height:100vh;background:#060914;color:#e2e8f0;font:16px system-ui,sans-serif}a{color:#2dd4bf}</style>
                </head><body><p>Opening <a href="%5$s">Sonyx</a>…</p>
                <script>location.replace(%6$s)</script></body></html>
                """.formatted(t, d, i, u, go, jsString(target));
    }

    /** A JavaScript string literal that cannot break out of the script tag. */
    static String jsString(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (Character.isLetterOrDigit(c) || "/?=._-&".indexOf(c) >= 0) b.append(c);
            else b.append(String.format("\\u%04x", (int) c));
        }
        return b.append('"').toString();
    }
}
