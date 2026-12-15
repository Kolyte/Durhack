package com.codefugue.backend.compose;

import com.codefugue.backend.account.GitHubTokens;
import com.codefugue.backend.github.GitHubBudget;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import java.security.Principal;
import java.util.Map;

import com.codefugue.backend.ranking.RecentAnalyses;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.json.JsonMapper;
import com.codefugue.backend.account.AccountService;
import org.springframework.beans.factory.annotation.Value;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import java.util.concurrent.atomic.AtomicReference;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    private final GitHubAnalyzerService analyzer;
    private final AnalysisCache cache;
    private final RecentAnalyses recentAnalyses;
    private static final String PRIVATE_TOKEN = "sonyx.githubToken";
    private static final String USER_TOKEN = "sonyx.githubUserToken";
    private final GitHubBudget budget;
    private final AccountService accounts;
    private final GitHubTokens tokens;
    private final String[] allowedOrigins;
    private final JsonMapper mapper = JsonMapper.builder().build();

    public WebSocketConfig(GitHubAnalyzerService analyzer, AnalysisCache cache, GitHubBudget budget, RecentAnalyses recentAnalyses, AccountService accounts,
                           GitHubTokens tokens, @Value("${ALLOWED_ORIGINS:}") String allowedOrigins) {
        this.tokens = tokens;
        this.analyzer = analyzer;
        this.cache = cache;
        this.budget = budget;
        this.recentAnalyses = recentAnalyses;
        this.accounts = accounts;
        this.allowedOrigins = Arrays.stream(allowedOrigins.split(",")).map(String::trim).filter(o -> !o.isEmpty())
                .toArray(String[]::new);
    }

    /** owner/name from a GitHub URL or owner/name, or null. */
    static String repoName(String repoUrl) {
        try {
            String[] parts = GitHubAnalyzerService.parseOwnerRepo(repoUrl);
            return parts[0] + "/" + parts[1];
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Sends a saved city if there is one that is still current. A city confirmed in the last few minutes is sent
     * straight away; an older one is checked with GitHub first (free when unchanged). If GitHub can't be asked
     * right now, the saved city is still better than nothing. Returns false when the repo must be analysed.
     */
    private boolean replayCached(WebSocketSession session, String name, int maxFiles, String token) {
        var hit = cache.lookup(name, maxFiles).orElse(null);
        if (hit == null) return false;
        if (cache.needsCheck(hit) && hit.etag() != null && hit.branch() != null) {
            try {
                if (!analyzer.unchanged(name, hit.branch(), hit.etag(), token)) return false;
                cache.confirm(name, maxFiles);
            } catch (Exception e) {
                // GitHub busy or unreachable: the saved city it is.
            }
        } else if (cache.needsCheck(hit) && (token != null || !budget.lowForAnonymous())) {
            return false; // saved without an ETag: analyse again while there's allowance
        }
        for (ComposeEvent event : hit.events()) send(session, event);
        return true;
    }

    /** "Load more" on a big repo: the next stage of its largest source files, up to the account's limit. */
    private void loadMore(WebSocketSession session, String repoUrl, int offset, boolean pro, String userToken) {
        int cap = pro ? GitHubAnalyzerService.PRO_MAX_TOTAL_FILES : GitHubAnalyzerService.MAX_TOTAL_FILES;
        int stage = pro ? GitHubAnalyzerService.PRO_MAX_CODE_FILES : GitHubAnalyzerService.STAGE_FILES;
        if (userToken == null && budget.lowForAnonymous()) {
            send(session, ComposeEvent.ErrorEvent.signIn());
            return;
        }
        if (offset >= cap) {
            send(session, new ComposeEvent.ErrorEvent(pro
                    ? "That's as much of this repo as Sonyx can show."
                    : "Sonyx Pro shows bigger repos: up to " + GitHubAnalyzerService.PRO_MAX_TOTAL_FILES + " source files."));
            return;
        }
        analyzer.analyzeAndStream(repoUrl, Math.min(stage, cap - offset), offset, userToken, event -> send(session, event));
    }

    private void send(WebSocketSession session, ComposeEvent event) {
        try {
            // WebSocketSession is not thread-safe; analysis threads emit concurrently.
            synchronized (session) {
                if (session.isOpen()) session.sendMessage(new TextMessage(mapper.writeValueAsString(event)));
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        var registration = registry.addHandler(new TextWebSocketHandler() {
            @Override
            protected void handleTextMessage(WebSocketSession session, TextMessage message) {
                var request = mapper.readTree(message.getPayload());
                String repoUrl = request.path("repoUrl").asString();
                int offset = Math.max(0, request.path("offset").asInt(0));
                // Pro subscribers (signed in via the session cookie on the handshake) get bigger repos analysed.
                boolean pro = accounts.isProSubscriber(session.getPrincipal());
                int maxFiles = pro ? GitHubAnalyzerService.PRO_MAX_CODE_FILES : GitHubAnalyzerService.MAX_CODE_FILES;
                // Private repos: the user's own token, captured at the handshake (Pro, opted in). Anyone signed in:
                // their own GitHub allowance, so the server's is left for signed-out visitors (see GitHubBudget).
                String privateToken = (String) session.getAttributes().get(PRIVATE_TOKEN);
                String token = privateToken != null ? privateToken : (String) session.getAttributes().get(USER_TOKEN);
                Thread.startVirtualThread(() -> {
                    if (offset > 0) {
                        loadMore(session, repoUrl, offset, pro, token);
                        return;
                    }
                    String name = repoName(repoUrl);
                    if (name != null && replayCached(session, name, maxFiles, token)) return;
                    if (token == null && budget.lowForAnonymous()) {
                        send(session, ComposeEvent.ErrorEvent.signIn());
                        return;
                    }
                    AtomicReference<ComposeEvent.RepoTree> tree = new AtomicReference<>();
                    List<ComposeEvent> events = new ArrayList<>();
                    GitHubAnalyzerService.Info info = new GitHubAnalyzerService.Info();
                    analyzer.analyzeAndStream(repoUrl, maxFiles, 0, token, event -> {
                        // Remember finished public analyses so the browser may submit their scores to the ranking.
                        // Private repos are never ranked (their names must not leak).
                        if (event instanceof ComposeEvent.RepoTree t) tree.set(t);
                        if (event instanceof ComposeEvent.CompositionReady && tree.get() != null && !tree.get().privateRepo()) {
                            recentAnalyses.markFinished(tree.get().repoName(), tree.get().stars(), tree.get().totalCodeFiles());
                        }
                        synchronized (events) {
                            events.add(event);
                        }
                        send(session, event);
                    }, info);
                    synchronized (events) {
                        cache.put(events, maxFiles, info);
                    }
                });
            }
        }, "/ws/compose").addInterceptors(new HandshakeInterceptor() {
            @Override
            public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler h,
                                           Map<String, Object> attributes) {
                if (request instanceof ServletServerHttpRequest servlet) {
                    HttpServletRequest req = servlet.getServletRequest();
                    Principal user = req.getUserPrincipal();
                    if (user != null && accounts.canUsePro(user)) {
                        tokens.privateToken(user, req).ifPresent(t -> attributes.put(PRIVATE_TOKEN, t));
                    }
                    if (user != null) tokens.userToken(user, req).ifPresent(t -> attributes.put(USER_TOKEN, t));
                }
                return true;
            }

            @Override
            public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler h, Exception e) {
            }
        });
        // Same-origin only by default: the socket carries the session cookie, so other sites mustn't open it.
        // Set ALLOWED_ORIGINS (comma-separated) if the frontend is served from a different origin.
        if (allowedOrigins.length > 0) registration.setAllowedOrigins(allowedOrigins);
    }
}
