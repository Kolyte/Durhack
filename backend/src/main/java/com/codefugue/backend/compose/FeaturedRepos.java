package com.codefugue.backend.compose;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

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

    public FeaturedRepos(GitHubAnalyzerService analyzer, AnalysisCache cache, @Value("${FEATURED_REPOS:}") String list) {
        this.analyzer = analyzer;
        this.cache = cache;
        this.repos = parse(list.isBlank() ? DEFAULT : list);
    }

    static List<String> parse(String list) {
        return Arrays.stream(list.split(",")).map(String::trim).filter(r -> r.matches("[\\w.-]+/[\\w.-]+")).distinct().toList();
    }

    /** GET /api/featured → the featured repos, and which are ready to open instantly. */
    @GetMapping("/api/featured")
    public List<Map<String, Object>> featured() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (String r : repos) {
            out.add(Map.of("repo", r, "ready", cache.get(r, GitHubAnalyzerService.MAX_CODE_FILES).isPresent()));
        }
        return out;
    }

    /** Shortly after start-up, then every six hours: analyse each featured repo that isn't freshly cached. */
    @Scheduled(initialDelayString = "${FEATURED_WARM_DELAY_MS:5000}", fixedDelay = 6 * 60 * 60 * 1000L)
    public void warm() {
        for (String r : repos) {
            if (cache.isFresh(r, GitHubAnalyzerService.MAX_CODE_FILES, FRESH_MS)) continue;
            List<ComposeEvent> events = new ArrayList<>();
            analyzer.analyzeAndStream("https://github.com/" + r, GitHubAnalyzerService.MAX_CODE_FILES, null,
                    ev -> {
                        synchronized (events) {
                            events.add(ev);
                        }
                    });
            synchronized (events) {
                cache.put(events, GitHubAnalyzerService.MAX_CODE_FILES);
            }
            boolean ok = cache.get(r, GitHubAnalyzerService.MAX_CODE_FILES).isPresent();
            log.info("Featured repo {} {}", r, ok ? "ready" : "failed");
            if (!ok && events.stream().anyMatch(e -> e instanceof ComposeEvent.ErrorEvent err && err.message().contains("rate limit"))) {
                break; // Out of GitHub requests: try again at the next run.
            }
        }
    }
}
