package com.codefugue.backend.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.Principal;
import java.time.Duration;
import java.util.Arrays;
import java.util.Optional;
import java.util.function.Function;

/**
 * The signed-in user's GitHub access token, used only to read their private repositories (a Pro feature they
 * opt into). Tokens live in the HTTP session and are never written to the database; signing out or a server
 * restart forgets them.
 *
 * <p>Two ways to grant access to private repositories:
 * <ul>
 *   <li><b>GitHub App</b> (recommended; when {@code GITHUB_APP_SLUG} is set and the sign-in client is the App's):
 *   the person installs the App on the repositories they choose, with read-only Contents permission. Their
 *   sign-in token then reads exactly those repositories, nothing else, and nothing can be written.</li>
 *   <li><b>OAuth app</b> (fallback): "Connect private repos" asks for the {@code repo} scope, which GitHub only
 *   offers as read <i>and</i> write on every repository.</li>
 * </ul>
 */
@Component
public class GitHubTokens {

    public static final String REGISTRATION = "github";
    private static final String INSTALLS_KEY = "sonyx.gh.installations";
    private static final Duration INSTALLS_TTL = Duration.ofSeconds(60);

    private final ObjectProvider<OAuth2AuthorizedClientRepository> clients;
    private final String appSlug;
    private final Function<String, Integer> installationCounter;

    @Autowired
    public GitHubTokens(ObjectProvider<OAuth2AuthorizedClientRepository> clients, @Value("${GITHUB_APP_SLUG:}") String appSlug) {
        this(clients, appSlug, GitHubTokens::fetchInstallationCount);
    }

    GitHubTokens(ObjectProvider<OAuth2AuthorizedClientRepository> clients, String appSlug, Function<String, Integer> installationCounter) {
        this.clients = clients;
        this.appSlug = appSlug == null ? "" : appSlug.trim();
        this.installationCounter = installationCounter;
    }

    /** True when private repositories are granted through the GitHub App (per repository, read-only). */
    public boolean appMode() {
        return !appSlug.isEmpty();
    }

    /** Where "Connect private repos" sends the person. */
    public String connectUrl() {
        return appMode() ? "https://github.com/apps/" + appSlug + "/installations/new" : "/oauth2/authorization/github?private=1";
    }

    /** Where they change which repositories Sonyx may read, or remove its access, on GitHub. */
    public String manageUrl() {
        return appMode() ? "https://github.com/apps/" + appSlug + "/installations/new" : "https://github.com/settings/applications";
    }

    private Optional<OAuth2AuthorizedClient> client(Principal principal, HttpServletRequest request) {
        OAuth2AuthorizedClientRepository repo = clients.getIfAvailable();
        if (repo == null || !(principal instanceof Authentication auth) || request == null) return Optional.empty();
        return Optional.ofNullable(repo.loadAuthorizedClient(REGISTRATION, auth, request));
    }

    /** True when the token includes GitHub's "repo" scope (private repositories). */
    static boolean hasRepoScope(OAuth2AuthorizedClient c) {
        // GitHub reports granted scopes comma-separated ("read:user,repo"); Spring splits on spaces only.
        return c.getAccessToken().getScopes().stream()
                .flatMap(s -> Arrays.stream(s.split("[,\\s]+")))
                .anyMatch("repo"::equals);
    }

    /** GitHub App: whether the person has installed the App anywhere (cached in the session for a minute). */
    private boolean hasInstallation(OAuth2AuthorizedClient c, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null && session.getAttribute(INSTALLS_KEY) instanceof Cached cached && cached.fresh()) return cached.count > 0;
        int count = installationCounter.apply(c.getAccessToken().getTokenValue());
        if (session != null) session.setAttribute(INSTALLS_KEY, new Cached(count, System.currentTimeMillis()));
        return count > 0;
    }

    private record Cached(int count, long at) implements java.io.Serializable {
        boolean fresh() {
            return System.currentTimeMillis() - at < INSTALLS_TTL.toMillis();
        }
    }

    private boolean grantsPrivate(OAuth2AuthorizedClient c, HttpServletRequest request) {
        return appMode() ? hasInstallation(c, request) : hasRepoScope(c);
    }

    public boolean privateConnected(Principal principal, HttpServletRequest request) {
        return client(principal, request).map(c -> grantsPrivate(c, request)).orElse(false);
    }

    /** The token for private repositories, if connected. Callers must also check the user may use Pro. */
    public Optional<String> privateToken(Principal principal, HttpServletRequest request) {
        return client(principal, request).filter(c -> grantsPrivate(c, request)).map(c -> c.getAccessToken().getTokenValue());
    }

    /**
     * The signed-in person's own GitHub token (any sign-in, public scope). Reading public repos with it uses their
     * own GitHub allowance instead of the server's, which is what lets Sonyx grow with its users.
     */
    public Optional<String> userToken(Principal principal, HttpServletRequest request) {
        return client(principal, request).map(c -> c.getAccessToken().getTokenValue());
    }

    /** Forgets the token for this session (access can also be removed on GitHub, see {@link #manageUrl()}). */
    public void disconnect(Principal principal, HttpServletRequest request, HttpServletResponse response) {
        OAuth2AuthorizedClientRepository repo = clients.getIfAvailable();
        if (repo != null && principal instanceof Authentication auth) {
            repo.removeAuthorizedClient(REGISTRATION, auth, request, response);
        }
        HttpSession session = request.getSession(false);
        if (session != null) session.removeAttribute(INSTALLS_KEY);
    }

    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** How many installations of the App this user can see (0 on any error). */
    static int fetchInstallationCount(String token) {
        try {
            HttpResponse<String> res = HTTP.send(HttpRequest.newBuilder(URI.create("https://api.github.com/user/installations?per_page=1"))
                    .header("Authorization", "Bearer " + token)
                    .header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .timeout(Duration.ofSeconds(8))
                    .GET().build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) return 0;
            return JSON.readTree(res.body()).path("total_count").asInt(0);
        } catch (Exception e) {
            return 0;
        }
    }
}
