package com.codefugue.backend.review;

import com.codefugue.backend.github.GitHubApi;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class PullRequestServiceTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private static GitHubApi fake(int totalFiles, AtomicInteger calls) {
        return new GitHubApi() {
            @Override
            public JsonNode get(String path) {
                throw new UnsupportedOperationException();
            }

            @Override
            public Page page(String path, String token) throws Exception {
                calls.incrementAndGet();
                if (path.equals("/repos/o/r/pulls/7")) {
                    return new Page(JSON.readTree("""
                            {"title":"Add review map","state":"open","draft":false,"merged":false,
                             "html_url":"https://github.com/o/r/pull/7","user":{"login":"ana","avatar_url":"a.png"},
                             "base":{"ref":"main"},"head":{"ref":"feature","sha":"abc123"},
                             "additions":40,"deletions":3,"changed_files":%d}""".formatted(totalFiles)), null);
                }
                int page = Integer.parseInt(path.replaceAll(".*page=", ""));
                List<String> rows = new ArrayList<>();
                for (int i = (page - 1) * 100; i < Math.min(totalFiles, page * 100); i++) {
                    rows.add(i == 0
                            ? "{\"filename\":\"src/new.ts\",\"status\":\"renamed\",\"additions\":5,\"deletions\":1,\"previous_filename\":\"src/old.ts\"}"
                            : "{\"filename\":\"src/f" + i + ".ts\",\"status\":\"modified\",\"additions\":1,\"deletions\":0}");
                }
                return new Page(JSON.readTree("[" + String.join(",", rows) + "]"), null);
            }
        };
    }

    @Test
    void readsThePullRequestAndItsChangedFiles() throws Exception {
        var pr = new PullRequestService(fake(3, new AtomicInteger())).load("o", "r", 7, null);
        assertEquals("o/r", pr.repo());
        assertEquals("Add review map", pr.title());
        assertEquals("ana", pr.author());
        assertEquals("abc123", pr.headSha());
        assertEquals(3, pr.files().size());
        assertEquals("renamed", pr.files().get(0).status());
        assertEquals("src/old.ts", pr.files().get(0).previousPath());
        assertNull(pr.files().get(1).previousPath());
    }

    @Test
    void pagesThroughLargePullRequestsUpToTheLimit() throws Exception {
        assertEquals(250, new PullRequestService(fake(250, new AtomicInteger())).load("o", "r", 7, null).files().size());
        assertEquals(PullRequestService.MAX_PAGES * 100,
                new PullRequestService(fake(1000, new AtomicInteger())).load("o", "r", 7, null).files().size());
    }

    @Test
    void cachesPublicResultsButNotPrivateOnes() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        PullRequestService service = new PullRequestService(fake(3, calls));
        service.load("o", "r", 7, null);
        service.load("o", "r", 7, null);
        assertEquals(2, calls.get()); // one PR call + one files page, once
        service.load("o", "r", 7, "user-token");
        service.load("o", "r", 7, "user-token");
        assertEquals(6, calls.get());
    }
}
