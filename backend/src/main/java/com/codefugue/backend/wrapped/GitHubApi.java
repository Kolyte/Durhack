package com.codefugue.backend.wrapped;

import tools.jackson.databind.JsonNode;

/** The GitHub REST calls Wrapped makes. An interface so tests run without the network. */
public interface GitHubApi {

    /** GET https://api.github.com{path}; throws {@link GitHubException} on HTTP errors. */
    JsonNode get(String path) throws Exception;

    /** A response body plus its Link header (pagination), optionally with a user's own token. */
    record Page(JsonNode body, String link) {
    }

    default Page page(String path, String userToken) throws Exception {
        return new Page(get(path), null);
    }

    /**
     * A GraphQL query (POST https://api.github.com/graphql) with the user's token, else the server's. GraphQL has
     * its own allowance and lets one request ask for many things at once.
     */
    default JsonNode graphql(String query, java.util.Map<String, Object> variables, String userToken) throws Exception {
        throw new GitHubException(501, "GraphQL not available");
    }

    class GitHubException extends RuntimeException {
        private final int status;

        public GitHubException(int status, String message) {
            super(message);
            this.status = status;
        }

        public int status() {
            return status;
        }
    }
}
