package com.codefugue.backend.compose;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import com.codefugue.backend.github.GitHubBudget;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * Famous repositories, analysed ahead of time so a first visit opens on a city that is already there.
 * The list comes from FEATURED_REPOS (comma-separated owner/name); the first one is what the home page
 * opens on. They are re-analysed every six hours into the {@link AnalysisCache}.
 */
@RestController
public class FeaturedRepos {

    private static final Logger log = LoggerFactory.getLogger(FeaturedRepos.class);
    static final String DEFAULT = "facebook/react,vercel/next.js,microsoft/vscode,torvalds/linux,python/cpython,rust-lang/rust,denoland/deno,golang/go";
    private static final long FRESH_MS = 5 * 60 * 60 * 1000L;

    private final GitHubAnalyzerService analyzer;
    private final AnalysisCache cache;
    private final List<String> repos;

    private final boolean hasToken;

    private final GitHubBudget budget;

    public FeaturedRepos(GitHubAnalyzerService analyzer, AnalysisCache cache, GitHubBudget budget, @Value("${FEATURED_REPOS:}") String list,
                         @Value("${GITHUB_TOKEN:}") String githubToken) {
        this.budget = budget;
        this.analyzer = analyzer;
        this.cache = cache;
        this.repos = parse(list.isBlank() ? DEFAULT : list);
        this.hasToken = !githubToken.isBlank();
    }

    static List<String> parse(String list) {
        return Arrays.stream(list.split(",")).map(String::trim).filter(r -> r.matches("[\\w.-]+/[\\w.-]+")).distinct().toList();
    }

    /** GET /api/featured → the featured repos, and which are ready to open instantly. */
    @GetMapping("/api/featured")
    public List<Map<String, Object>> featured() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (String r : repos) {
            out.add(Map.of("repo", r, "ready", cache.lookup(r, GitHubAnalyzerService.MAX_CODE_FILES).isPresent()));
        }
        return out;
    }

    /**
     * Shortly after start-up, then every six hours: make sure each featured repo's saved city is current. A saved
     * city is checked with its ETag (free when unchanged); only a changed or missing one is analysed again.
     */
    @Scheduled(initialDelayString = "${FEATURED_WARM_DELAY_MS:5000}", fixedDelay = 6 * 60 * 60 * 1000L)
    public void warm() {
        // Without GITHUB_TOKEN GitHub allows only 60 API requests an hour for everyone on this server: warm just the
        // first repo (two requests), so visitors' own repos and battles aren't starved.
        List<String> toWarm = hasToken ? repos : repos.subList(0, Math.min(1, repos.size()));
        if (!hasToken) log.info("GITHUB_TOKEN not set: preparing only {} ahead of time", toWarm);
        int max = GitHubAnalyzerService.MAX_CODE_FILES;
        for (String r : toWarm) {
            if (budget.lowForAnonymous()) {
                log.info("Keeping the rest of the GitHub allowance for visitors; featured repos wait for the next run");
                break;
            }
            var saved = cache.lookup(r, max).orElse(null);
            if (saved != null && saved.etag() != null && saved.branch() != null) {
                try {
                    if (analyzer.unchanged(saved.repoName(), saved.branch(), saved.etag(), null)) {
                        cache.confirm(r, max);
                        continue;
                    }
                } catch (Exception e) {
                    continue; // GitHub busy: keep the saved city
                }
            }
            List<ComposeEvent> events = new ArrayList<>();
            GitHubAnalyzerService.Info info = new GitHubAnalyzerService.Info();
            analyzer.analyzeAndStream("https://github.com/" + r, max, 0, null, ev -> {
                synchronized (events) {
                    events.add(ev);
                }
            }, info);
            synchronized (events) {
                cache.put(events, max, info);
            }
            log.info("Featured repo {} {}", r, cache.get(r, max).isPresent() ? "ready" : "failed");
        }
    }
}
