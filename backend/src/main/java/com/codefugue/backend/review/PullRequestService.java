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
                              int additions, int deletions, int changedFiles, List<ChangedFile> files) {
    }

    private record Cached(PullRequest pr, Instant at) {
    }

    private final GitHubApi github;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    public PullRequestService(GitHubApi github) {
        this.github = github;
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
                files);
        if (userToken == null) cache.put(key, new Cached(result, Instant.now()));
        return result;
    }
}
