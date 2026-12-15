package com.codefugue.backend.account;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Sonyx Team: one person pays for several seats (Stripe quantity) and gives Pro to teammates by GitHub login.
 * The paying user is the team's owner (their own subscription row in app_users stays the source of truth for
 * whether it is active); {@code teams} holds the seat count and the GitHub organisation for the pull request bot.
 */
@Repository
public class TeamRepository {

    /** A team: its owner, seats (including the owner) and GitHub organisation (may be null). */
    public record Team(long ownerId, int seats, String org) {
    }

    private final JdbcClient jdbc;
    private volatile boolean schemaReady;

    public TeamRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    synchronized void ensureSchema() {
        if (schemaReady) return;
        jdbc.sql("""
                CREATE TABLE IF NOT EXISTS teams (
                    owner_id   BIGINT      PRIMARY KEY,
                    seats      INTEGER     NOT NULL,
                    org        TEXT,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )""").update();
        jdbc.sql("""
                CREATE TABLE IF NOT EXISTS team_members (
                    owner_id BIGINT      NOT NULL,
                    login    TEXT        NOT NULL,
                    added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (owner_id, login)
                )""").update();
        schemaReady = true;
    }

    /** Sets a team's seats from its Stripe subscription (the customer must be a known user). */
    public boolean setSeats(String stripeCustomerId, int seats) {
        ensureSchema();
        return jdbc.sql("""
                        INSERT INTO teams (owner_id, seats)
                        SELECT id, :seats FROM app_users WHERE stripe_customer_id = :customer
                        ON CONFLICT (owner_id) DO UPDATE SET seats = EXCLUDED.seats, updated_at = now()""")
                .param("seats", seats).param("customer", stripeCustomerId).update() > 0;
    }

    public Optional<Team> find(long ownerId) {
        ensureSchema();
        return jdbc.sql("SELECT owner_id, seats, org FROM teams WHERE owner_id = :id").param("id", ownerId)
                .query((rs, i) -> new Team(rs.getLong(1), rs.getInt(2), rs.getString(3))).optional();
    }

    public void setOrg(long ownerId, String org) {
        ensureSchema();
        jdbc.sql("UPDATE teams SET org = :org, updated_at = now() WHERE owner_id = :id").param("org", org).param("id", ownerId).update();
    }

    public List<String> members(long ownerId) {
        ensureSchema();
        return jdbc.sql("SELECT login FROM team_members WHERE owner_id = :id ORDER BY added_at").param("id", ownerId)
                .query(String.class).list();
    }

    public void addMember(long ownerId, String login) {
        ensureSchema();
        jdbc.sql("INSERT INTO team_members (owner_id, login) VALUES (:id, :login) ON CONFLICT DO NOTHING")
                .param("id", ownerId).param("login", login.toLowerCase()).update();
    }

    public void removeMember(long ownerId, String login) {
        ensureSchema();
        jdbc.sql("DELETE FROM team_members WHERE owner_id = :id AND login = :login")
                .param("id", ownerId).param("login", login.toLowerCase()).update();
    }

    /**
     * True if this GitHub login has a seat on a team whose owner's subscription is active. Seats are given in the
     * order members were added; the owner takes one.
     */
    public boolean hasSeat(String login) {
        ensureSchema();
        return jdbc.sql("""
                        SELECT count(*) FROM (
                            SELECT m.login, t.seats,
                                   row_number() OVER (PARTITION BY m.owner_id ORDER BY m.added_at) AS n
                            FROM team_members m
                            JOIN teams t ON t.owner_id = m.owner_id
                            JOIN app_users u ON u.id = m.owner_id
                            WHERE u.subscription_status IN ('active', 'trialing', 'past_due')
                        ) s WHERE s.login = :login AND s.n < s.seats""")
                .param("login", login.toLowerCase()).query(Long.class).single() > 0;
    }

    /** The owner of an active team linked to this GitHub organisation or user (for the pull request bot). */
    public boolean activeForAccount(String githubLogin) {
        ensureSchema();
        return jdbc.sql("""
                        SELECT count(*) FROM app_users u LEFT JOIN teams t ON t.owner_id = u.id
                        WHERE u.subscription_status IN ('active', 'trialing', 'past_due')
                          AND (lower(u.login) = :login OR lower(t.org) = :login)""")
                .param("login", githubLogin.toLowerCase()).query(Long.class).single() > 0;
    }
}
