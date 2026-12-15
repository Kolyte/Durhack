package com.codefugue.backend.compose;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AnalysisCacheTest {

    private static List<ComposeEvent> finished(boolean privateRepo) {
        FileNode n = new FileNode("a.ts", "a.ts", "", 0, 10, 1, 0, 0, "source", false);
        List<ComposeEvent> events = new ArrayList<>();
        events.add(new ComposeEvent.RepoTree("REPO_TREE", "acme/rocket", "main", 80, 5, 1, 1, false, privateRepo, List.of(n)));
        events.add(new ComposeEvent.NodeMetrics(new FileNode("a.ts", "a.ts", "", 0, 42, 7, 0, 0, "source", true)));
        events.add(new ComposeEvent.CompositionReady(1));
        return events;
    }

    @Test
    void replaysFinishedPublicAnalyses() {
        AnalysisCache cache = new AnalysisCache();
        cache.put(finished(false), 48);
        assertEquals(3, cache.get("Acme/Rocket", 48).orElseThrow().size());
        assertTrue(cache.get("acme/rocket", 120).isEmpty());
        // The snapshot has the scanned metrics, not the first guess.
        assertEquals(42, cache.snapshot("acme/rocket").orElseThrow().nodes().getFirst().loc());
    }

    @Test
    void neverStoresPrivateUnfinishedOrFailedAnalyses() {
        AnalysisCache cache = new AnalysisCache();
        cache.put(finished(true), 48);
        List<ComposeEvent> unfinished = finished(false);
        unfinished.removeLast();
        cache.put(unfinished, 48);
        List<ComposeEvent> failed = finished(false);
        failed.add(failed.size() - 1, new ComposeEvent.ErrorEvent("boom"));
        cache.put(failed, 48);
        assertTrue(cache.get("acme/rocket", 48).isEmpty());
    }

    @Test
    void expires() throws Exception {
        AnalysisCache cache = new AnalysisCache(1);
        cache.put(finished(false), 48);
        Thread.sleep(5);
        assertTrue(cache.get("acme/rocket", 48).isEmpty());
    }

    @Test
    void featuredListIgnoresJunk() {
        assertEquals(List.of("a/b", "c/d.js"), FeaturedRepos.parse(" a/b, nope, c/d.js ,a/b"));
    }

    @Test
    void savedCitiesSurviveTheTripThroughTheDatabaseFormat() {
        AnalysisCache cache = new AnalysisCache();
        List<ComposeEvent> events = finished(false);
        List<ComposeEvent> back = cache.parse(cache.serialise(events));
        assertEquals(events, back);
    }

    @Test
    void oldCitiesAreCheckedWithGitHubAndConfirmed() throws Exception {
        AnalysisCache cache = new AnalysisCache(1);
        GitHubAnalyzerService.Info info = new GitHubAnalyzerService.Info();
        info.branch = "main";
        info.treeEtag = "W/\"abc\"";
        cache.put(finished(false), 48, info);
        Thread.sleep(5);
        var entry = cache.lookup("acme/rocket", 48).orElseThrow();
        assertTrue(cache.needsCheck(entry));
        assertEquals("W/\"abc\"", entry.etag());
        assertTrue(cache.get("acme/rocket", 48).isEmpty());
        cache.confirm("acme/rocket", 48);
        assertTrue(cache.get("acme/rocket", 48).isPresent());
    }

    @Test
    void signInErrorsSayWhy() {
        assertEquals("sign_in", ComposeEvent.ErrorEvent.signIn().reason());
        assertEquals(null, new ComposeEvent.ErrorEvent("boom").reason());
    }
}
