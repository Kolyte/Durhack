package com.codefugue.backend.review;

import com.codefugue.backend.account.AccountService;
import com.codefugue.backend.account.GitHubTokens;
import com.codefugue.backend.github.GitHubApi;
import com.codefugue.backend.share.RepoRef;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.Map;

/** GET /api/review?repo=owner/name&pr=123: the pull request and its changed files. */
@RestController
public class ReviewController {

    private final PullRequestService pulls;
    private final AccountService accounts;
    private final GitHubTokens tokens;

    public ReviewController(PullRequestService pulls, AccountService accounts, GitHubTokens tokens) {
        this.pulls = pulls;
        this.accounts = accounts;
        this.tokens = tokens;
    }

    @GetMapping("/api/review")
    public ResponseEntity<?> review(@RequestParam String repo, @RequestParam int pr, Principal principal,
                                    HttpServletRequest http) {
        String[] parts = repo.split("/");
        RepoRef ref = parts.length == 2 ? RepoRef.parse(parts[0], parts[1]) : null;
        if (ref == null || pr <= 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "bad_request",
                    "message", "Use a pull request link like https://github.com/owner/repo/pull/123"));
        }
        // Signed-in users who connected private repos read PRs with their own token.
        String token = principal != null && accounts.canUsePro(principal)
                ? tokens.privateToken(principal, http).orElse(null) : null;
        try {
            return ResponseEntity.ok(pulls.load(ref.owner(), ref.name(), pr, token));
        } catch (GitHubApi.GitHubException e) {
            String message = e.status() == 404
                    ? "Pull request not found. If the repository is private, connect your private repos."
                    : "GitHub is busy right now. Try again in a few minutes.";
            return ResponseEntity.status(e.status() == 404 ? 404 : 503).body(Map.of("error", "github", "message", message));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "github", "message", "Couldn't load the pull request. Try again."));
        }
    }
}
