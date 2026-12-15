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

    public InsightController(InsightService insight, AccountService accounts, GitHubTokens tokens) {
        this.insight = insight;
        this.accounts = accounts;
        this.tokens = tokens;
    }

    private static RepoRef ref(String repo) {
        String[] parts = repo == null ? new String[0] : repo.split("/");
        return parts.length == 2 ? RepoRef.parse(parts[0], parts[1]) : null;
    }

    private String token(Boolean privateRepo, Principal principal, HttpServletRequest http) {
        return Boolean.TRUE.equals(privateRepo) && accounts.canUsePro(principal) ? tokens.privateToken(principal, http).orElse(null) : null;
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
        return answer(() -> insight.file(r.owner(), r.name(), path, token));
    }

    @PostMapping("/api/insight/churn")
    public ResponseEntity<?> churn(@RequestBody ChurnRequest body, Principal principal, HttpServletRequest http) {
        RepoRef r = ref(body.repo());
        List<String> paths = body.paths() == null ? List.of() : body.paths().stream()
                .filter(p -> p != null && !p.isBlank() && p.length() <= 300).distinct().limit(InsightService.MAX_CHURN_PATHS).toList();
        if (r == null || paths.isEmpty()) return bad("Need a repo and its files");
        String token = token(body.privateRepo(), principal, http);
        return answer(() -> insight.churn(r.owner(), r.name(), paths, token));
    }

    @GetMapping("/api/insight/pulls")
    public ResponseEntity<?> pulls(@RequestParam String repo, @RequestParam(required = false) Boolean privateRepo,
                                   Principal principal, HttpServletRequest http) {
        RepoRef r = ref(repo);
        if (r == null) return bad("Need a repo");
        String token = token(privateRepo, principal, http);
        return answer(() -> insight.pulls(r.owner(), r.name(), token));
    }

    @GetMapping("/api/insight/pull")
    public ResponseEntity<?> pull(@RequestParam String repo, @RequestParam int number, @RequestParam(required = false) Boolean privateRepo,
                                  Principal principal, HttpServletRequest http) {
        RepoRef r = ref(repo);
        if (r == null || number < 1) return bad("Need a repo and a pull request number");
        String token = token(privateRepo, principal, http);
        return answer(() -> insight.pull(r.owner(), r.name(), number, token));
    }
}
