package com.codefugue.backend.github;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GitHubBudgetTest {

    private static String inAnHour() {
        return Long.toString(System.currentTimeMillis() / 1000 + 3600);
    }

    @Test
    void unknownAllowanceDoesNotBlock() {
        assertFalse(new GitHubBudget(500).lowForAnonymous());
    }

    @Test
    void keepsAReserveOfTheServersToken() {
        GitHubBudget b = new GitHubBudget(500);
        b.record("2000", "5000", inAnHour());
        assertFalse(b.lowForAnonymous());
        b.record("499", "5000", inAnHour());
        assertTrue(b.lowForAnonymous());
    }

    @Test
    void scalesTheReserveWithoutAToken() {
        GitHubBudget b = new GitHubBudget(500);
        b.record("30", "60", inAnHour());
        assertFalse(b.lowForAnonymous()); // a fifth of 60 is 12
        b.record("5", "60", inAnHour());
        assertTrue(b.lowForAnonymous());
    }

    @Test
    void forgetsAfterGitHubResetsTheWindow() {
        GitHubBudget b = new GitHubBudget(500);
        b.record("0", "5000", Long.toString(System.currentTimeMillis() / 1000 - 1));
        assertFalse(b.lowForAnonymous());
    }
}
