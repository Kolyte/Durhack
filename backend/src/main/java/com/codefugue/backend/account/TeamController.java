package com.codefugue.backend.account;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The Team owner's page: who has a seat, and which GitHub organisation the pull request bot works for.
 * GET /api/team · POST /api/team/members {login} · DELETE /api/team/members/{login} · PUT /api/team/org {org}
 */
@RestController
public class TeamController {

    private static final Pattern LOGIN = Pattern.compile("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$");

    public record MemberRequest(String login) {
    }

    public record OrgRequest(String org) {
    }

    private final AccountService accounts;
    private final TeamRepository teams;

    public TeamController(AccountService accounts, TeamRepository teams) {
        this.accounts = accounts;
        this.teams = teams;
    }

    private interface Action {
        Object run(AppUser owner, TeamRepository.Team team);
    }

    private ResponseEntity<?> asOwner(Principal principal, Action action) {
        AppUser user = accounts.current(principal).orElse(null);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "sign_in", "message", "Please sign in first"));
        TeamRepository.Team team = user.pro() ? teams.find(user.id()).orElse(null) : null;
        if (team == null) return ResponseEntity.status(404).body(Map.of("error", "no_team", "message", "You don't have a Sonyx Team"));
        return ResponseEntity.ok(action.run(user, team));
    }

    private Map<String, Object> describe(AppUser owner, TeamRepository.Team team) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seats", team.seats());
        out.put("org", team.org());
        out.put("owner", owner.login());
        out.put("members", teams.members(owner.id()));
        return out;
    }

    @GetMapping("/api/team")
    public ResponseEntity<?> team(Principal principal) {
        return asOwner(principal, this::describe);
    }

    @PostMapping("/api/team/members")
    public ResponseEntity<?> add(Principal principal, @RequestBody MemberRequest body) {
        if (body.login() == null || !LOGIN.matcher(body.login().replaceFirst("^@", "")).matches()) {
            return ResponseEntity.badRequest().body(Map.of("error", "bad_login", "message", "That isn't a GitHub username"));
        }
        String login = body.login().replaceFirst("^@", "");
        return asOwner(principal, (owner, team) -> {
            if (teams.members(owner.id()).size() + 1 >= team.seats()) {
                return Map.of("error", "full", "message", "Every seat is taken. Add seats in Manage billing.");
            }
            if (!login.equalsIgnoreCase(owner.login())) teams.addMember(owner.id(), login);
            return describe(owner, team);
        });
    }

    @DeleteMapping("/api/team/members/{login}")
    public ResponseEntity<?> remove(Principal principal, @PathVariable String login) {
        return asOwner(principal, (owner, team) -> {
            teams.removeMember(owner.id(), login);
            return describe(owner, team);
        });
    }

    @PutMapping("/api/team/org")
    public ResponseEntity<?> org(Principal principal, @RequestBody OrgRequest body) {
        String org = body.org() == null ? "" : body.org().trim().replaceFirst("^@", "");
        if (!org.isEmpty() && !LOGIN.matcher(org).matches()) {
            return ResponseEntity.badRequest().body(Map.of("error", "bad_org", "message", "That isn't a GitHub organisation name"));
        }
        return asOwner(principal, (owner, team) -> {
            teams.setOrg(owner.id(), org.isEmpty() ? null : org);
            return describe(owner, teams.find(owner.id()).orElse(team));
        });
    }
}
