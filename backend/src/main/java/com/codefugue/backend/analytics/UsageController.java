package com.codefugue.backend.analytics;

import com.codefugue.backend.account.AccountService;
import com.codefugue.backend.account.AppUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.security.Principal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * First-party usage numbers: where visitors drop off and which views they use. No cookies, no IP addresses,
 * no third parties: the browser sends a random id for the tab (sessionStorage) and the name of a step.
 * POST /api/events {session, name, detail?} (or a list of them) · GET /api/admin/stats?days=30 (ADMIN_LOGINS only).
 */
@RestController
public class UsageController {

    private static final Logger log = LoggerFactory.getLogger(UsageController.class);

    /** The steps people go through, in order; the stats page shows how many sessions reach each one. */
    static final List<String> FUNNEL = List.of("visit", "repo_open", "repo_ready", "play", "explore", "share", "pricing_view", "checkout_start");
    /** Everything else the app reports. Unknown names are ignored. */
    static final Set<String> OTHER = Set.of("view_city", "view_galaxy", "view_tree", "tour_start", "tour_end", "timelapse", "record",
            "inspect", "risk_on", "pr_open", "load_more", "badge_copy", "link_copy", "sign_in", "genre", "weekly_clip", "featured_open");
    private static final Pattern SESSION = Pattern.compile("^[A-Za-z0-9_-]{8,40}$");

    private final JdbcClient jdbc;
    private final AccountService accounts;
    private final Set<String> admins;
    private final JsonMapper mapper = JsonMapper.builder().build();
    private volatile boolean schemaReady;

    public UsageController(JdbcClient jdbc, AccountService accounts, @Value("${ADMIN_LOGINS:}") String admins) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.admins = Set.copyOf(Arrays.stream(admins.toLowerCase().split(",")).map(String::trim).filter(a -> !a.isEmpty()).toList());
    }

    private synchronized void ensureSchema() {
        if (schemaReady) return;
        jdbc.sql("""
                CREATE TABLE IF NOT EXISTS usage_events (
                    at      TIMESTAMPTZ NOT NULL DEFAULT now(),
                    session TEXT        NOT NULL,
                    name    TEXT        NOT NULL,
                    detail  TEXT
                )""").update();
        jdbc.sql("CREATE INDEX IF NOT EXISTS usage_events_at ON usage_events (at)").update();
        schemaReady = true;
    }

    static boolean known(String name) {
        return FUNNEL.contains(name) || OTHER.contains(name);
    }

    @PostMapping("/api/events")
    public ResponseEntity<?> record(@RequestBody String body) {
        try {
            JsonNode root = mapper.readTree(body.length() > 20_000 ? "[]" : body);
            List<JsonNode> events = new ArrayList<>();
            if (root.isArray()) root.forEach(events::add);
            else events.add(root);
            ensureSchema();
            int stored = 0;
            for (JsonNode e : events.subList(0, Math.min(events.size(), 30))) {
                String session = e.path("session").asString("");
                String name = e.path("name").asString("");
                if (!SESSION.matcher(session).matches() || !known(name)) continue;
                String detail = e.path("detail").asString(null);
                if (detail != null && detail.length() > 120) detail = detail.substring(0, 120);
                jdbc.sql("INSERT INTO usage_events (session, name, detail) VALUES (:s, :n, :d)")
                        .param("s", session).param("n", name).param("d", detail).update();
                stored++;
            }
            return ResponseEntity.accepted().body(Map.of("stored", stored));
        } catch (Exception e) {
            log.debug("Usage event dropped: {}", e.getMessage());
            return ResponseEntity.accepted().body(Map.of("stored", 0));
        }
    }

    @GetMapping("/api/admin/stats")
    public ResponseEntity<?> stats(Principal principal, @RequestParam(defaultValue = "30") int days) {
        AppUser user = accounts.current(principal).orElse(null);
        if (user == null || !admins.contains(user.login().toLowerCase())) {
            return ResponseEntity.status(403).body(Map.of("error", "forbidden", "message", "Only Sonyx admins can see this"));
        }
        ensureSchema();
        int d = Math.clamp(days, 1, 365);
        String since = "now() - make_interval(days => " + d + ")";
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> funnel = new ArrayList<>();
        for (String step : FUNNEL) {
            long n = jdbc.sql("SELECT count(DISTINCT session) FROM usage_events WHERE name = :n AND at > " + since)
                    .param("n", step).query(Long.class).single();
            funnel.add(Map.of("step", step, "sessions", n));
        }
        out.put("days", d);
        out.put("funnel", funnel);
        out.put("events", jdbc.sql("SELECT name, count(*) AS n, count(DISTINCT session) AS sessions FROM usage_events WHERE at > "
                + since + " GROUP BY name ORDER BY n DESC").query().listOfRows());
        out.put("daily", jdbc.sql("SELECT to_char(date_trunc('day', at), 'YYYY-MM-DD') AS day, count(DISTINCT session) AS sessions "
                + "FROM usage_events WHERE at > " + since + " GROUP BY 1 ORDER BY 1").query().listOfRows());
        out.put("repos", jdbc.sql("SELECT detail AS repo, count(DISTINCT session) AS sessions FROM usage_events WHERE name = 'repo_open' "
                + "AND detail IS NOT NULL AND at > " + since + " GROUP BY detail ORDER BY 2 DESC LIMIT 20").query().listOfRows());
        return ResponseEntity.ok(out);
    }
}
