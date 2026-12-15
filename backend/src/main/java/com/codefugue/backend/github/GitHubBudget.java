package com.codefugue.backend.github;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.http.HttpHeaders;

/**
 * How much of the server's own GitHub allowance (GITHUB_TOKEN, 5,000 REST requests an hour) is left, read from
 * GitHub's X-RateLimit-* headers on every response made with it.
 *
 * <p>Sonyx spends the server's allowance only on work nobody else can pay for: public repos nobody has opened
 * yet, for visitors who aren't signed in. Signed-in people use their own GitHub allowance, and repos already
 * analysed come from the cache. When the server's allowance runs low, signed-out visitors are asked to sign in
 * (free) instead of seeing an error, and a reserve is kept for the cache's change checks and featured repos.
 */
@Component
public class GitHubBudget {

    private final int reserve;
    private volatile int remaining = -1;
    private volatile int limit = -1;
    private volatile long resetAtMs;

    public GitHubBudget() {
        this(500);
    }

    public GitHubBudget(@Value("${GITHUB_RESERVE:500}") int reserve) {
        this.reserve = reserve;
    }

    /** Records the allowance GitHub reports on a response made with the server's token. */
    public void record(HttpHeaders headers) {
        record(headers.firstValue("x-ratelimit-remaining").orElse(null), headers.firstValue("x-ratelimit-limit").orElse(null),
                headers.firstValue("x-ratelimit-reset").orElse(null));
    }

    void record(String remainingHeader, String limitHeader, String resetHeader) {
        try {
            if (remainingHeader != null) remaining = Integer.parseInt(remainingHeader.trim());
            if (limitHeader != null) limit = Integer.parseInt(limitHeader.trim());
            if (resetHeader != null) resetAtMs = Long.parseLong(resetHeader.trim()) * 1000;
        } catch (NumberFormatException ignored) {
            // A malformed header changes nothing.
        }
    }

    /** True when work for signed-out visitors should wait: little allowance left until GitHub resets it. */
    public boolean lowForAnonymous() {
        if (remaining < 0) return false; // unknown yet: allow
        if (System.currentTimeMillis() >= resetAtMs) return false; // the window has reset
        // 500 of 5,000 with a token; a fifth of the 60 an hour GitHub allows without one (local development).
        return remaining < (limit > 0 ? Math.min(reserve, Math.max(1, limit / 5)) : reserve);
    }

    /** Seconds until GitHub resets the allowance (0 if unknown or already reset). */
    public long secondsToReset() {
        return Math.max(0, (resetAtMs - System.currentTimeMillis()) / 1000);
    }

    public int remaining() {
        return remaining;
    }
}
