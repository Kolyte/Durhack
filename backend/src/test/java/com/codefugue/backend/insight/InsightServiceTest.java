package com.codefugue.backend.insight;

import com.codefugue.backend.wrapped.GitHubApi;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class InsightServiceTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** Answers by path prefix, like GitHub would. */
    static GitHubApi fake(Map<String, GitHubApi.Page> answers) {
        return new GitHubApi() {
            @Override
            public JsonNode get(String path) throws Exception {
                return page(path, null).body();
            }

            @Override
            public Page page(String path, String token) {
                // The longest matching prefix wins (so /pulls/7/files isn't answered by /pulls/7).
                String best = null;
                for (String k : answers.keySet()) if (path.startsWith(k) && (best == null || k.length() > best.length())) best = k;
                if (best == null) throw new GitHubException(404, "not found " + path);
                return answers.get(best);
            }
        };
    }

    static GitHubApi.Page page(String json, String link) {
        return new GitHubApi.Page(JSON.readTree(json), link);
    }

    @Test
    void fileShowsMainAuthorsLastChangeAndCode() throws Exception {
        String commits = """
                [{"html_url":"u1","author":{"login":"ada","avatar_url":"a"},"commit":{"author":{"name":"Ada","date":"2026-12-01T10:00:00Z"},"message":"Speed up parser\\n\\nlong text"}},
                 {"author":{"login":"bob"},"commit":{"author":{"name":"Bob","date":"2026-11-01T10:00:00Z"},"message":"x"}},
                 {"author":{"login":"ada"},"commit":{"author":{"name":"Ada","date":"2026-10-01T10:00:00Z"},"message":"y"}}]""";
        String content = Base64.getEncoder().encodeToString("line1\nline2\n".getBytes(StandardCharsets.UTF_8));
        InsightService s = new InsightService(fake(Map.of(
                "/repos/o/r/commits", page(commits, null),
                "/repos/o/r/contents/src/my%20file.ts", page("{\"content\":\"" + content + "\",\"html_url\":\"h\"}", null))));
        Map<String, Object> f = s.file("o", "r", "src/my file.ts", null);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> authors = (List<Map<String, Object>>) f.get("authors");
        assertEquals("ada", authors.getFirst().get("login"));
        assertEquals(2, authors.getFirst().get("commits"));
        @SuppressWarnings("unchecked")
        Map<String, Object> last = (Map<String, Object>) f.get("lastChange");
        assertEquals("Speed up parser", last.get("message"));
        @SuppressWarnings("unchecked")
        Map<String, Object> code = (Map<String, Object>) f.get("code");
        assertTrue(((String) code.get("text")).startsWith("line1"));
    }

    @Test
    void churnCountsCommitsFromPagination() throws Exception {
        InsightService s = new InsightService(fake(Map.of(
                "/repos/o/r/commits?per_page=1&since=", page("[{}]", "<https://api.github.com/x?per_page=1&page=17>; rel=\"last\""))));
        assertEquals(Map.of("a.ts", 17, "b.ts", 17), s.churn("o", "r", List.of("a.ts", "b.ts"), null));
        assertEquals(-1, InsightService.lastPage(null));
    }

    @Test
    void pullListsChangedFiles() throws Exception {
        InsightService s = new InsightService(fake(Map.of(
                "/repos/o/r/pulls/7/files", page("[{\"filename\":\"a.ts\",\"status\":\"added\",\"additions\":10,\"deletions\":0}]", null),
                "/repos/o/r/pulls/7", page("{\"title\":\"Add a\",\"state\":\"open\",\"user\":{\"login\":\"ada\"}}", null))));
        Map<String, Object> pr = s.pull("o", "r", 7, null);
        assertEquals("Add a", pr.get("title"));
        assertEquals(1, ((List<?>) pr.get("files")).size());
    }

    @Test
    void churnAsksGraphqlForFiftyFilesAtATime() throws Exception {
        java.util.List<String> queries = new java.util.ArrayList<>();
        GitHubApi api = new GitHubApi() {
            @Override
            public JsonNode get(String path) {
                throw new GitHubException(500, "REST should not be used");
            }

            @Override
            public JsonNode graphql(String query, Map<String, Object> variables, String token) {
                queries.add(query);
                StringBuilder target = new StringBuilder("{");
                int n = query.split("history\\(").length - 1;
                for (int i = 0; i < n; i++) target.append(i > 0 ? "," : "").append("\"f").append(i).append("\":{\"totalCount\":").append(i + 1).append("}");
                target.append("}");
                return JSON.readTree("{\"repository\":{\"defaultBranchRef\":{\"target\":" + target + "}}}");
            }
        };
        java.util.List<String> paths = new java.util.ArrayList<>();
        for (int i = 0; i < 120; i++) paths.add(String.format("src/f%03d.ts", i));
        Map<String, Integer> churn = new InsightService(api).churn("o", "r", paths, null);
        assertEquals(3, queries.size());
        assertEquals(120, churn.size());
        assertEquals(1, churn.get("src/f000.ts"));
        assertEquals(2, churn.get("src/f051.ts"));
        assertTrue(queries.getFirst().contains("history(path:\"src/f000.ts\""));
    }
}
