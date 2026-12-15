package com.codefugue.backend.insight;

import com.codefugue.backend.account.AccountService;
import com.codefugue.backend.account.GitHubTokens;
import com.codefugue.backend.share.RepoRef;
import com.codefugue.backend.wrapped.GitHubApi;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;
import java.util.Map;

/**
 * GET  /api/insight/file?repo=owner/name&path=…  one file's code, main authors and last change
 * POST /api/insight/churn {repo, paths}          how often each file changed in the last year
 * GET  /api/insight/pulls?repo=owner/name        open pull requests
 * GET  /api/insight/pull?repo=owner/name&number= one pull request's changed files
 * Private repos (privateRepo=true) use the signed-in Pro user's own GitHub token, like the time-lapse.
 */
@RestController
public class InsightController {

    public record ChurnRequest(String repo, List<String> paths, Boolean privateRepo) {
    }

    private final InsightService insight;
    private final AccountService accounts;
    private final GitHubTokens tokens;
    private final com.codefugue.backend.github.GitHubBudget budget;

    public InsightController(InsightService insight, AccountService accounts, GitHubTokens tokens, com.codefugue.backend.github.GitHubBudget budget) {
        this.budget = budget;
        this.insight = insight;
        this.accounts = accounts;
        this.tokens = tokens;
    }

    private static RepoRef ref(String repo) {
        String[] parts = repo == null ? new String[0] : repo.split("/");
        return parts.length == 2 ? RepoRef.parse(parts[0], parts[1]) : null;
    }

    /** Private repos: the Pro user's private token. Public: the signed-in person's own token (their allowance), else null. */
    private String token(Boolean privateRepo, Principal principal, HttpServletRequest http) {
        if (Boolean.TRUE.equals(privateRepo) && accounts.canUsePro(principal)) return tokens.privateToken(principal, http).orElse(null);
        return principal == null ? null : tokens.userToken(principal, http).orElse(null);
    }

    /** Signed-out visitors wait (and are asked to sign in) while the server's GitHub allowance is low. */
    private ResponseEntity<?> busy(String token) {
        if (token != null || !budget.lowForAnonymous()) return null;
        return ResponseEntity.status(429).body(Map.of("error", "sign_in",
                "message", "Lots of people are using Sonyx right now. Sign in with GitHub (free) to see this straight away."));
    }

    private interface Call {
        Object run() throws Exception;
    }

    private static ResponseEntity<?> answer(Call call) {
        try {
            return ResponseEntity.ok(call.run());
        } catch (GitHubApi.GitHubException e) {
            int status = e.status() == 404 ? 404 : 503;
            return ResponseEntity.status(status).body(Map.of("error", "github", "message", e.status() == 404
                    ? "GitHub couldn't find that." : "GitHub is busy right now. Try again in a few minutes."));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "github", "message", "Couldn't reach GitHub. Try again."));
        }
    }

    private static ResponseEntity<?> bad(String message) {
        return ResponseEntity.badRequest().body(Map.of("error", "bad_request", "message", message));
    }

    @GetMapping("/api/insight/file")
    public ResponseEntity<?> file(@RequestParam String repo, @RequestParam String path, @RequestParam(required = false) Boolean privateRepo,
                                  Principal principal, HttpServletRequest http) {
        RepoRef r = ref(repo);
        if (r == null || path.isBlank() || path.length() > 300 || path.contains("..")) return bad("Need a repo and a file");
        String token = token(privateRepo, principal, http);
        if (busy(token) instanceof ResponseEntity<?> wait) return wait;
        return answer(() -> insight.file(r.owner(), r.name(), path, token));
    }

    @PostMapping("/api/insight/churn")
    public ResponseEntity<?> churn(@RequestBody ChurnRequest body, Principal principal, HttpServletRequest http) {
        RepoRef r = ref(body.repo());
        List<String> paths = body.paths() == null ? List.of() : body.paths().stream()
                .filter(p -> p != null && !p.isBlank() && p.length() <= 300).distinct().limit(InsightService.MAX_CHURN_PATHS).toList();
        if (r == null || paths.isEmpty()) return bad("Need a repo and its files");
        String token = token(body.privateRepo(), principal, http);
        if (busy(token) instanceof ResponseEntity<?> wait) return wait;
        return answer(() -> insight.churn(r.owner(), r.name(), paths, token));
    }

    @GetMapping("/api/insight/pulls")
    public ResponseEntity<?> pulls(@RequestParam String repo, @RequestParam(required = false) Boolean privateRepo,
                                   Principal principal, HttpServletRequest http) {
        RepoRef r = ref(repo);
        if (r == null) return bad("Need a repo");
        String token = token(privateRepo, principal, http);
        if (busy(token) instanceof ResponseEntity<?> wait) return wait;
        return answer(() -> insight.pulls(r.owner(), r.name(), token));
    }

    @GetMapping("/api/insight/pull")
    public ResponseEntity<?> pull(@RequestParam String repo, @RequestParam int number, @RequestParam(required = false) Boolean privateRepo,
                                  Principal principal, HttpServletRequest http) {
        RepoRef r = ref(repo);
        if (r == null || number < 1) return bad("Need a repo and a pull request number");
        String token = token(privateRepo, principal, http);
        if (busy(token) instanceof ResponseEntity<?> wait) return wait;
        return answer(() -> insight.pull(r.owner(), r.name(), number, token));
    }
}
