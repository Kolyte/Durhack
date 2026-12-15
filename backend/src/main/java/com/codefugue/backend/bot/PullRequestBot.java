package com.codefugue.backend.bot;

import com.codefugue.backend.account.AccountService;
import com.codefugue.backend.account.TeamRepository;
import com.codefugue.backend.billing.BillingSettings;
import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.compose.ComposeEvent;
import com.codefugue.backend.compose.GitHubAnalyzerService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The pull request bot (Pro / Team): when a pull request is opened or updated in a repo where the Sonyx GitHub
 * App is installed, it comments with a short clip of how the change reshapes the Code City and a link to hear
 * it. The comment is edited on later pushes rather than repeated. Private repos get the summary and link only
 * (their pictures are never served publicly).
 */
@RestController
public class PullRequestBot {

    private static final Logger log = LoggerFactory.getLogger(PullRequestBot.class);
    static final String MARKER = "<!-- sonyx-pr-bot -->";
    private static final Set<String> ACTIONS = Set.of("opened", "reopened", "synchronize", "ready_for_review");

    private final GitHubApp app;
    private final TeamRepository teams;
    private final AccountService accounts;
    private final BillingSettings billing;
    private final AnalysisCache cities;
    private final GitHubAnalyzerService analyzer;
    private final JsonMapper mapper = JsonMapper.builder().build();

    public PullRequestBot(GitHubApp app, TeamRepository teams, AccountService accounts, BillingSettings billing,
                          AnalysisCache cities, GitHubAnalyzerService analyzer) {
        this.app = app;
        this.teams = teams;
        this.accounts = accounts;
        this.billing = billing;
        this.cities = cities;
        this.analyzer = analyzer;
    }

    /** GitHub → us (CSRF is off for this path; the HMAC signature authenticates it). */
    @PostMapping("/api/github/webhook")
    public ResponseEntity<?> webhook(@RequestBody String body,
                                     @RequestHeader(name = "X-GitHub-Event", required = false) String event,
                                     @RequestHeader(name = "X-Hub-Signature-256", required = false) String signature) {
        if (!app.configured()) return ResponseEntity.status(503).body(Map.of("error", "bot_disabled"));
        if (!app.validSignature(body, signature)) return ResponseEntity.status(401).body(Map.of("error", "bad_signature"));
        if (!"pull_request".equals(event)) return ResponseEntity.accepted().body(Map.of("ignored", event == null ? "" : event));
        JsonNode p = mapper.readTree(body);
        if (!ACTIONS.contains(p.path("action").asString()) || p.path("pull_request").path("draft").asBoolean(false)) {
            return ResponseEntity.accepted().body(Map.of("ignored", p.path("action").asString()));
        }
        String owner = p.path("repository").path("owner").path("login").asString();
        // Only for Pro or Team accounts (everyone, while billing isn't set up).
        if (billing.enabled() && !entitled(owner)) return ResponseEntity.accepted().body(Map.of("ignored", "not_pro"));
        String base = origin();
        Thread.startVirtualThread(() -> {
            try {
                comment(p, base);
            } catch (Exception e) {
                log.warn("Pull request bot failed for {}#{}: {}", p.path("repository").path("full_name").asString(),
                        p.path("number").asInt(), e.getMessage());
            }
        });
        return ResponseEntity.accepted().body(Map.of("queued", true));
    }

    private boolean entitled(String account) {
        try {
            return teams.activeForAccount(account) || accounts.teamSeat(account);
        } catch (Exception e) {
            return false;
        }
    }

    void comment(JsonNode p, String base) throws Exception {
        String repo = p.path("repository").path("full_name").asString();
        boolean privateRepo = p.path("repository").path("private").asBoolean(true);
        int number = p.path("number").asInt();
        String sha = p.path("pull_request").path("head").path("sha").asString("");
        String token = app.installationToken(p.path("installation").path("id").asLong());

        List<Map<String, Object>> files = new ArrayList<>();
        for (int page = 1; page <= 3; page++) {
            JsonNode batch = app.call("GET", "/repos/" + repo + "/pulls/" + number + "/files?per_page=100&page=" + page, token, null);
            for (JsonNode f : batch) {
                files.add(Map.of("path", f.path("filename").asString(), "status", f.path("status").asString("modified"),
                        "additions", f.path("additions").asInt(), "deletions", f.path("deletions").asInt()));
            }
            if (batch.size() < 100) break;
        }
        // Public repos: make sure the city is analysed, so the clip in the comment can be drawn.
        // The installation token is used, so this comes out of the app's own allowance, not the shared one.
        if (!privateRepo && cities.snapshot(repo).isEmpty()) {
            List<ComposeEvent> events = new ArrayList<>();
            GitHubAnalyzerService.Info info = new GitHubAnalyzerService.Info();
            analyzer.analyzeAndStream("https://github.com/" + repo, GitHubAnalyzerService.MAX_CODE_FILES, 0, token, ev -> {
                synchronized (events) {
                    events.add(ev);
                }
            }, info);
            synchronized (events) {
                cities.put(events, GitHubAnalyzerService.MAX_CODE_FILES, info);
            }
        }
        String text = body(repo, number, files, privateRepo || cities.snapshot(repo).isEmpty() ? null
                : base + "/og/pr/" + repo + "/" + number + ".gif?sha=" + sha.substring(0, Math.min(12, sha.length())), base);

        JsonNode comments = app.call("GET", "/repos/" + repo + "/issues/" + number + "/comments?per_page=100", token, null);
        for (JsonNode c : comments) {
            if (c.path("body").asString("").contains(MARKER)) {
                app.call("PATCH", "/repos/" + repo + "/issues/comments/" + c.path("id").asLong(), token, app.json(Map.of("body", text)));
                return;
            }
        }
        app.call("POST", "/repos/" + repo + "/issues/" + number + "/comments", token, app.json(Map.of("body", text)));
    }

    /** The comment's Markdown. */
    static String body(String repo, int number, List<Map<String, Object>> files, String clipUrl, String base) {
        int adds = 0, dels = 0, added = 0, removed = 0;
        for (Map<String, Object> f : files) {
            adds += (int) f.get("additions");
            dels += (int) f.get("deletions");
            if ("added".equals(f.get("status"))) added++;
            if ("removed".equals(f.get("status"))) removed++;
        }
        StringBuilder sb = new StringBuilder(MARKER).append("\n### How this pull request changes the city\n\n");
        if (clipUrl != null) sb.append("![What this pull request does to ").append(repo).append("'s Code City](").append(clipUrl).append(")\n\n");
        sb.append(files.size()).append(files.size() == 1 ? " file" : " files").append(" changed (+").append(adds).append(" −").append(dels).append(")");
        if (added > 0) sb.append(", ").append(added).append(" new");
        if (removed > 0) sb.append(", ").append(removed).append(" removed");
        sb.append(".\n\n");
        List<Map<String, Object>> top = new ArrayList<>(files);
        top.sort(Comparator.comparingInt((Map<String, Object> f) -> (int) f.get("additions") + (int) f.get("deletions")).reversed());
        sb.append("| File | Change |\n|---|---|\n");
        for (Map<String, Object> f : top.subList(0, Math.min(6, top.size()))) {
            String status = (String) f.get("status");
            String what = switch (status) {
                case "added" -> "new building";
                case "removed" -> "demolished";
                default -> (int) f.get("additions") >= (int) f.get("deletions") ? "grows" : "shrinks";
            };
            sb.append("| `").append(((String) f.get("path")).replace("|", "\\|")).append("` | ").append(what)
                    .append(" (+").append(f.get("additions")).append(" −").append(f.get("deletions")).append(") |\n");
        }
        sb.append("\n[Open it in Sonyx and hear the difference](").append(base).append("/?repo=").append(repo)
                .append("&pr=").append(number).append(")\n");
        return sb.toString();
    }

    private String origin() {
        if (!billing.appBaseUrl().isEmpty()) return billing.appBaseUrl();
        return ServletUriComponentsBuilder.fromCurrentContextPath().build().toUriString();
    }
}
