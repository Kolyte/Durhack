package com.codefugue.backend.review;

import com.codefugue.backend.github.GitHubApi;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Reads a pull request and the files it changes, so the map can light up what a review touches.
 * Public results are cached briefly (a PR page is opened by several reviewers in a row).
 */
@Service
public class PullRequestService {

    /** GitHub lists at most 3,000 files per PR; three pages (300 files) is plenty for a review map. */
    static final int MAX_PAGES = 3;
    private static final Duration CACHE_TTL = Duration.ofMinutes(2);

    public record ChangedFile(String path, String status, int additions, int deletions, String previousPath) {
    }

    public record PullRequest(String repo, int number, String title, String author, String authorAvatar, String state,
                              boolean draft, boolean merged, String url, String baseRef, String headRef, String headSha,
                              int additions, int deletions, int changedFiles, List<ChangedFile> files,
                              String codeowners, String codeownersPath) {
    }

    /** Where GitHub looks for CODEOWNERS, in its order. */
    static final List<String> CODEOWNERS_PATHS = List.of(".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS");
    /** GitHub ignores CODEOWNERS files over 3 MB; we stop well before that. */
    static final int MAX_CODEOWNERS_BYTES = 256 * 1024;

    private record Cached(PullRequest pr, Instant at) {
    }

    private final GitHubApi github;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    public PullRequestService(GitHubApi github) {
        this.github = github;
    }

    /**
     * The repo's CODEOWNERS file on the PR's base branch, as {text, path}, or {null, null} when there is none.
     * Best effort: a missing or unreadable file never stops the review.
     */
    String[] codeowners(String owner, String repo, String baseRef, String userToken) {
        for (String path : CODEOWNERS_PATHS) {
            try {
                String query = baseRef.isEmpty() ? "" : "?ref=" + java.net.URLEncoder.encode(baseRef, java.nio.charset.StandardCharsets.UTF_8);
                JsonNode file = github.page("/repos/" + owner + "/" + repo + "/contents/" + path + query, userToken).body();
                if (!"file".equals(file.path("type").asString("")) || file.path("size").asInt(0) > MAX_CODEOWNERS_BYTES) continue;
                byte[] bytes = java.util.Base64.getMimeDecoder().decode(file.path("content").asString(""));
                return new String[]{new String(bytes, java.nio.charset.StandardCharsets.UTF_8), path};
            } catch (GitHubApi.GitHubException e) {
                if (e.status() != 404) break; // rate limit or outage: skip ownership rather than fail
            } catch (Exception e) {
                break;
            }
        }
        return new String[]{null, null};
    }

    public PullRequest load(String owner, String repo, int number, String userToken) throws Exception {
        String key = (owner + "/" + repo + "#" + number).toLowerCase();
        if (userToken == null) {
            Cached hit = cache.get(key);
            if (hit != null && hit.at().plus(CACHE_TTL).isAfter(Instant.now())) return hit.pr();
        }
        String base = "/repos/" + owner + "/" + repo + "/pulls/" + number;
        JsonNode pr = github.page(base, userToken).body();

        List<ChangedFile> files = new ArrayList<>();
        for (int page = 1; page <= MAX_PAGES; page++) {
            JsonNode batch = github.page(base + "/files?per_page=100&page=" + page, userToken).body();
            for (JsonNode f : batch) {
                String prev = f.path("previous_filename").asString("");
                files.add(new ChangedFile(f.path("filename").asString(), f.path("status").asString("modified"),
                        f.path("additions").asInt(0), f.path("deletions").asInt(0), prev.isEmpty() ? null : prev));
            }
            if (batch.size() < 100) break;
        }

        String baseRef = pr.path("base").path("ref").asString("");
        String[] owners = codeowners(owner, repo, baseRef, userToken);

        PullRequest result = new PullRequest(
                owner + "/" + repo,
                number,
                pr.path("title").asString(""),
                pr.path("user").path("login").asString(""),
                pr.path("user").path("avatar_url").asString(""),
                pr.path("state").asString("open"),
                pr.path("draft").asBoolean(false),
                pr.path("merged").asBoolean(false),
                pr.path("html_url").asString(""),
                pr.path("base").path("ref").asString(""),
                pr.path("head").path("ref").asString(""),
                pr.path("head").path("sha").asString(""),
                pr.path("additions").asInt(0),
                pr.path("deletions").asInt(0),
                pr.path("changed_files").asInt(files.size()),
                files,
                owners[0],
                owners[1]);
        if (userToken == null) cache.put(key, new Cached(result, Instant.now()));
        return result;
    }
}
