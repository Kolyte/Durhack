package com.codefugue.backend.compose;

import java.util.List;

/** Events streamed to the frontend over /ws/compose. The {@code type} field drives the client's switch. */
public sealed interface ComposeEvent {

    /**
     * Sent first, before any file is fetched.
     *
     * @param totalCodeFiles   source files in the whole repo (after ignoring vendored/build output)
     * @param sampledCodeFiles source files actually included in {@code nodes} (largest first)
     * @param treeTruncated    true if GitHub truncated the recursive tree (very large repos)
     */
    /** @param privateRepo a private repository (analysed with the user's own token; never ranked or shared). */
    record RepoTree(String type, String repoName, String branch, int bpm, int stars, int totalCodeFiles,
                    int sampledCodeFiles, boolean treeTruncated, boolean privateRepo, List<FileNode> nodes) implements ComposeEvent {
        public RepoTree(String repoName, String branch, int bpm, int stars, int totalCodeFiles, int sampledCodeFiles,
                        boolean treeTruncated, List<FileNode> nodes) {
            this("REPO_TREE", repoName, branch, bpm, stars, totalCodeFiles, sampledCodeFiles, treeTruncated, false, nodes);
        }

        public RepoTree(String repoName, String branch, int bpm, int stars, int totalCodeFiles, int sampledCodeFiles,
                        boolean treeTruncated, boolean privateRepo, List<FileNode> nodes) {
            this("REPO_TREE", repoName, branch, bpm, stars, totalCodeFiles, sampledCodeFiles, treeTruncated, privateRepo, nodes);
        }
    }

    /**
     * A later stage of a big repo ("load more"): more source files, fetched and scanned like the first ones.
     *
     * @param sampledCodeFiles source files shown in total after this stage
     */
    record MoreFiles(String type, List<FileNode> nodes, int sampledCodeFiles) implements ComposeEvent {
        public MoreFiles(List<FileNode> nodes, int sampledCodeFiles) {
            this("MORE_FILES", nodes, sampledCodeFiles);
        }
    }

    record NodeMetrics(String type, FileNode node) implements ComposeEvent {
        public NodeMetrics(FileNode node) {
            this("NODE_METRICS", node);
        }
    }

    record EdgeFound(String type, String sourceId, String targetId) implements ComposeEvent {
        public EdgeFound(String sourceId, String targetId) {
            this("EDGE_FOUND", sourceId, targetId);
        }
    }

    /**
     * The libraries a manifest file (package.json, pom.xml…) declares, shown as moons in the galaxy.
     *
     * @param fileId the manifest's node id
     */
    record Dependencies(String type, String fileId, String ecosystem, List<String> dependencies, List<String> devDependencies)
            implements ComposeEvent {
        public Dependencies(String fileId, String ecosystem, List<String> dependencies, List<String> devDependencies) {
            this("DEPENDENCIES", fileId, ecosystem, dependencies, devDependencies);
        }
    }

    record CompositionReady(String type, int totalAnalyzed) implements ComposeEvent {
        public CompositionReady(int totalAnalyzed) {
            this("COMPOSITION_READY", totalAnalyzed);
        }
    }

    /** @param reason "sign_in" when signing in with GitHub would let it go ahead (busy times), else null */
    record ErrorEvent(String type, String message, String reason) implements ComposeEvent {
        public ErrorEvent(String message) {
            this("ERROR", message, null);
        }

        public ErrorEvent(String message, String reason) {
            this("ERROR", message, reason);
        }

        /** Signed-out visitors when the server's GitHub allowance is used up: signing in uses their own instead. */
        public static ErrorEvent signIn() {
            return new ErrorEvent("Lots of people are opening new repos right now. Sign in with GitHub (free) to open this one straight away.", "sign_in");
        }
    }
}
