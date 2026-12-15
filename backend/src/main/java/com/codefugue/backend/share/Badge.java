package com.codefugue.backend.share;

import java.util.List;
import java.util.Locale;

/** A shields.io-style README badge: "🎧 sonyx | score 74.2 · #12". Plain SVG, no external fonts. */
final class Badge {

    private Badge() {
    }

    /** Approximate text width in Verdana 11px (what shields.io uses), so the badge sizes itself. */
    static int textWidth(String s) {
        double w = 0;
        for (char c : s.toCharArray()) {
            if ("ilI.,:;|!'".indexOf(c) >= 0) w += 3.2;
            else if ("mwMW@".indexOf(c) >= 0) w += 9.5;
            else if (Character.isUpperCase(c) || Character.isDigit(c)) w += 7.4;
            else if (c == ' ') w += 3.6;
            else if (c > 0x2000) w += 11; // emoji / symbols
            else w += 6.4;
        }
        return (int) Math.ceil(w);
    }

    static String svg(String label, String value, String color) {
        int lw = textWidth(label) + 14;
        int vw = textWidth(value) + 14;
        int total = lw + vw;
        String l = RepoRef.escape(label);
        String v = RepoRef.escape(value);
        return String.format(Locale.ROOT, """
                <svg xmlns="http://www.w3.org/2000/svg" width="%1$d" height="20" role="img" aria-label="%2$s: %3$s">
                  <title>%2$s: %3$s</title>
                  <linearGradient id="s" x2="0" y2="100%%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
                  <clipPath id="r"><rect width="%1$d" height="20" rx="3" fill="#fff"/></clipPath>
                  <g clip-path="url(#r)">
                    <rect width="%4$d" height="20" fill="#0b1226"/>
                    <rect x="%4$d" width="%5$d" height="20" fill="%6$s"/>
                    <rect width="%1$d" height="20" fill="url(#s)"/>
                  </g>
                  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
                    <text x="%7$.1f" y="15" fill="#010101" fill-opacity=".3">%2$s</text>
                    <text x="%7$.1f" y="14">%2$s</text>
                    <text x="%8$.1f" y="15" fill="#010101" fill-opacity=".3">%3$s</text>
                    <text x="%8$.1f" y="14">%3$s</text>
                  </g>
                </svg>
                """, total, l, v, lw, vw, color, lw / 2.0, lw + vw / 2.0);
    }

    /**
     * The picture badge for READMEs: a small card with the repo's Code City and "Listen on Sonyx".
     * Plain SVG with system fonts (GitHub shows README images through its image proxy, which allows SVG).
     */
    static String city(String repo, List<CityPicture.Face> faces) {
        String name = RepoRef.escape(repo.length() > 28 ? repo.substring(0, 27) + "…" : repo);
        String picture = faces == null ? skyline() : CityPicture.svg(faces, 250, 10);
        return String.format(Locale.ROOT, """
                <svg xmlns="http://www.w3.org/2000/svg" width="440" height="140" viewBox="0 0 440 140" role="img" aria-label="Listen to %1$s on Sonyx">
                  <title>Listen to %1$s on Sonyx</title>
                  <rect width="440" height="140" rx="10" fill="#0c0d14"/>
                  %2$s
                  <g font-family="Verdana,Geneva,DejaVu Sans,sans-serif">
                    <text x="20" y="34" font-size="13" font-weight="bold" fill="#ffffff">Sonyx</text>
                    <text x="20" y="66" font-size="15" font-weight="bold" fill="#ffffff">%1$s</text>
                    <circle cx="36" cy="102" r="16" fill="#f5c518"/>
                    <path d="M31 94 L31 110 L44 102 Z" fill="#2b2a28"/>
                    <text x="60" y="98" font-size="13" font-weight="bold" fill="#f5c518">Listen to this repo</text>
                    <text x="60" y="115" font-size="10" fill="#94a3b8">as a 3D city with music</text>
                  </g>
                </svg>
                """, name, picture);
    }

    /** A generic little skyline while the repo's own city is being analysed. */
    private static String skyline() {
        StringBuilder sb = new StringBuilder();
        int[] hs = {38, 62, 46, 84, 54, 72, 40, 58};
        String[] cs = {"#2ec4b6", "#6d7cff", "#2ec4b6", "#ff5cb4", "#6d7cff", "#a46cff", "#2ec4b6", "#6d7cff"};
        for (int i = 0; i < hs.length; i++) {
            sb.append(String.format(Locale.ROOT, "<rect x=\"%d\" y=\"%d\" width=\"16\" height=\"%d\" rx=\"2\" fill=\"%s\"/>",
                    262 + i * 20, 120 - hs[i], hs[i], cs[i]));
        }
        return sb.toString();
    }
}
