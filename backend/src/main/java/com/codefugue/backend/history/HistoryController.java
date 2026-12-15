package com.codefugue.backend.history;

import com.codefugue.backend.account.AccountService;
import com.codefugue.backend.account.GitHubTokens;
import com.codefugue.backend.share.RepoRef;
import com.codefugue.backend.wrapped.GitHubApi;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;
import java.util.Map;

@RestController
public class HistoryController {

    /** What the browser asks for: the repo, the files currently drawn, and how many points in time. */
    public record HistoryRequest(String repo, List<String> paths, Integer points, Boolean privateRepo, Integer sinceDays) {
    }

    private final HistoryService history;
    private final AccountService accounts;
    private final GitHubTokens tokens;

    private final com.codefugue.backend.github.GitHubBudget budget;

    public HistoryController(HistoryService history, AccountService accounts, GitHubTokens tokens, com.codefugue.backend.github.GitHubBudget budget) {
        this.budget = budget;
        this.history = history;
        this.accounts = accounts;
        this.tokens = tokens;
    }

    @PostMapping("/api/history")
    public ResponseEntity<?> timeline(@RequestBody HistoryRequest body, Principal principal, HttpServletRequest http) {
        String[] parts = body.repo() == null ? new String[0] : body.repo().split("/");
        RepoRef ref = parts.length == 2 ? RepoRef.parse(parts[0], parts[1]) : null;
        List<String> paths = body.paths() == null ? List.of()
                : body.paths().stream().filter(p -> p != null && !p.isBlank() && p.length() <= 300).distinct().limit(HistoryService.MAX_PATHS).toList();
        if (ref == null || paths.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "bad_request", "message", "Need a repo and the files to track"));
        }
        int points = Math.clamp(body.points() == null ? 12 : body.points(), 2, 24);
        // The weekly clip ("what changed in the last 7 days") is a Pro feature.
        Integer sinceDays = body.sinceDays() == null ? null : Math.clamp(body.sinceDays(), 1, 90);
        if (sinceDays != null && !accounts.canUsePro(principal)) {
            return ResponseEntity.status(402).body(Map.of("error", "pro", "message", "The weekly clip is part of Sonyx Pro"));
        }
        // Private: the Pro user's private token. Public: the signed-in person's own GitHub allowance, if any.
        String token = Boolean.TRUE.equals(body.privateRepo()) && accounts.canUsePro(principal)
                ? tokens.privateToken(principal, http).orElse(null)
                : principal == null ? null : tokens.userToken(principal, http).orElse(null);
        if (token == null && budget.lowForAnonymous()) {
            return ResponseEntity.status(429).body(Map.of("error", "sign_in",
                    "message", "Lots of people are using Sonyx right now. Sign in with GitHub (free) to watch it grow straight away."));
        }
        try {
            return ResponseEntity.ok(history.timeline(ref.owner(), ref.name(), paths, points, token, sinceDays));
        } catch (GitHubApi.GitHubException e) {
            return ResponseEntity.status(e.status() == 404 ? 404 : 503).body(Map.of("error", "github",
                    "message", e.status() == 404 ? "Repository not found" : "GitHub is busy right now. Try again in a few minutes."));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "github", "message", "Couldn't load the history. Try again."));
        }
    }
}
