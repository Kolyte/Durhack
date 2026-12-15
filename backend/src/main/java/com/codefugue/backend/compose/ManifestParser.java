package com.codefugue.backend.compose;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads the libraries a project depends on from its package manifest (package.json, pom.xml,
 * build.gradle, requirements.txt, pyproject.toml, go.mod, Cargo.toml). Simple text parsing, no
 * build tool: good enough to show the libraries, not to resolve versions.
 */
public final class ManifestParser {

    /** At most this many libraries per manifest (the rest are summarised by the frontend). */
    static final int MAX_DEPS = 40;

    public record Manifest(String ecosystem, List<String> dependencies, List<String> devDependencies) { }

    private static final JsonMapper MAPPER = JsonMapper.builder().build();
    private static final Pattern POM_DEP = Pattern.compile(
            "<dependency>\\s*(?:<!--.*?-->\\s*)*<groupId>([^<]+)</groupId>\\s*<artifactId>([^<]+)</artifactId>(.*?)</dependency>", Pattern.DOTALL);
    private static final Pattern GRADLE_DEP = Pattern.compile(
            "(?m)^\\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|annotationProcessor|kapt)\\s*\\(?\\s*[\"']([^:\"']+):([^:\"']+)");
    private static final Pattern REQUIREMENT = Pattern.compile("^([A-Za-z0-9][A-Za-z0-9._-]*)");
    private static final Pattern GO_REQUIRE = Pattern.compile("(?m)^\\s*(?:require\\s+)?([a-zA-Z0-9.-]+\\.[a-z]{2,}/[^\\s]+)\\s+v[0-9]");
    private static final Pattern TOML_SECTION = Pattern.compile("(?m)^\\s*\\[([^\\]]+)\\]\\s*$");
    private static final Pattern TOML_KEY = Pattern.compile("(?m)^\\s*([A-Za-z0-9_.-]+)\\s*=");
    private static final Pattern QUOTED = Pattern.compile("[\"']([A-Za-z0-9][A-Za-z0-9._-]*)");

    private ManifestParser() { }

    /** True for the file names this parser understands. */
    public static boolean isManifest(String path) {
        String name = path.substring(path.lastIndexOf('/') + 1).toLowerCase(Locale.ROOT);
        return name.equals("package.json") || name.equals("pom.xml") || name.equals("build.gradle") || name.equals("build.gradle.kts")
                || name.equals("requirements.txt") || name.equals("pyproject.toml") || name.equals("go.mod") || name.equals("cargo.toml");
    }

    public static Optional<Manifest> parse(String path, String text) {
        String name = path.substring(path.lastIndexOf('/') + 1).toLowerCase(Locale.ROOT);
        try {
            return switch (name) {
                case "package.json" -> npm(text);
                case "pom.xml" -> maven(text);
                case "build.gradle", "build.gradle.kts" -> gradle(text);
                case "requirements.txt" -> requirements(text);
                case "pyproject.toml" -> pyproject(text);
                case "go.mod" -> gomod(text);
                case "cargo.toml" -> cargo(text);
                default -> Optional.empty();
            };
        } catch (Exception e) {
            return Optional.empty(); // a malformed manifest just shows no libraries
        }
    }

    private static Optional<Manifest> npm(String text) {
        JsonNode root = MAPPER.readTree(text);
        List<String> deps = keys(root.path("dependencies"));
        List<String> dev = keys(root.path("devDependencies"));
        return result("npm", deps, dev);
    }

    private static List<String> keys(JsonNode obj) {
        List<String> out = new ArrayList<>();
        if (obj.isObject()) obj.propertyNames().forEach(out::add);
        return out;
    }

    private static Optional<Manifest> maven(String text) {
        // Skip <dependencyManagement> (version pins, not real dependencies) and plugin dependencies.
        String body = text.replaceAll("(?s)<dependencyManagement>.*?</dependencyManagement>", "")
                .replaceAll("(?s)<plugins>.*?</plugins>", "");
        Set<String> deps = new LinkedHashSet<>(), dev = new LinkedHashSet<>();
        Matcher m = POM_DEP.matcher(body);
        while (m.find()) {
            String artifact = m.group(2).trim();
            boolean test = m.group(3).contains("<scope>test</scope>");
            (test ? dev : deps).add(artifact);
        }
        return result("maven", new ArrayList<>(deps), new ArrayList<>(dev));
    }

    private static Optional<Manifest> gradle(String text) {
        Set<String> deps = new LinkedHashSet<>(), dev = new LinkedHashSet<>();
        Matcher m = GRADLE_DEP.matcher(text);
        while (m.find()) (m.group(1).startsWith("test") ? dev : deps).add(m.group(3));
        return result("gradle", new ArrayList<>(deps), new ArrayList<>(dev));
    }

    private static Optional<Manifest> requirements(String text) {
        Set<String> deps = new LinkedHashSet<>();
        for (String line : text.lines().toList()) {
            String l = line.strip();
            if (l.isEmpty() || l.startsWith("#") || l.startsWith("-")) continue;
            Matcher m = REQUIREMENT.matcher(l);
            if (m.find()) deps.add(m.group(1));
        }
        return result("pip", new ArrayList<>(deps), List.of());
    }

    private static Optional<Manifest> pyproject(String text) {
        Set<String> deps = new LinkedHashSet<>(), dev = new LinkedHashSet<>();
        // PEP 621: dependencies = ["requests>=2", ...]
        Matcher arr = Pattern.compile("(?s)\\n\\s*dependencies\\s*=\\s*\\[(.*?)\\]").matcher(text);
        if (arr.find()) {
            Matcher q = QUOTED.matcher(arr.group(1));
            while (q.find()) deps.add(q.group(1));
        }
        // Poetry: [tool.poetry.dependencies] / [tool.poetry.group.dev.dependencies] tables.
        for (Table t : tables(text)) {
            if (t.name.equals("tool.poetry.dependencies")) t.keys.stream().filter(k -> !k.equals("python")).forEach(deps::add);
            else if (t.name.startsWith("tool.poetry.") && t.name.endsWith("dependencies")) dev.addAll(t.keys);
        }
        return result("pip", new ArrayList<>(deps), new ArrayList<>(dev));
    }

    private static Optional<Manifest> gomod(String text) {
        Set<String> deps = new LinkedHashSet<>();
        for (String line : text.lines().toList()) {
            if (line.contains("// indirect")) continue; // pulled in by other libraries, not chosen by the project
            Matcher m = GO_REQUIRE.matcher(line);
            if (m.find()) deps.add(m.group(1));
        }
        return result("go", new ArrayList<>(deps), List.of());
    }

    private static Optional<Manifest> cargo(String text) {
        Set<String> deps = new LinkedHashSet<>(), dev = new LinkedHashSet<>();
        for (Table t : tables(text)) {
            if (t.name.equals("dependencies")) deps.addAll(t.keys);
            else if (t.name.equals("dev-dependencies") || t.name.equals("build-dependencies")) dev.addAll(t.keys);
        }
        return result("cargo", new ArrayList<>(deps), new ArrayList<>(dev));
    }

    private record Table(String name, List<String> keys) { }

    /** TOML tables and their top-level keys (enough for dependency tables). */
    private static List<Table> tables(String text) {
        List<Table> out = new ArrayList<>();
        Matcher sec = TOML_SECTION.matcher(text);
        List<int[]> spans = new ArrayList<>();
        List<String> names = new ArrayList<>();
        while (sec.find()) {
            names.add(sec.group(1).trim());
            spans.add(new int[] {sec.end(), 0});
        }
        for (int i = 0; i < spans.size(); i++) {
            int end = i + 1 < spans.size() ? text.lastIndexOf('[', spans.get(i + 1)[0] - 1) : text.length();
            String body = text.substring(spans.get(i)[0], Math.max(spans.get(i)[0], end));
            List<String> keys = new ArrayList<>();
            Matcher k = TOML_KEY.matcher(body);
            while (k.find()) keys.add(k.group(1));
            out.add(new Table(names.get(i), keys));
        }
        return out;
    }

    private static Optional<Manifest> result(String ecosystem, List<String> deps, List<String> dev) {
        if (deps.isEmpty() && dev.isEmpty()) return Optional.empty();
        return Optional.of(new Manifest(ecosystem,
                deps.stream().distinct().limit(MAX_DEPS).toList(),
                dev.stream().distinct().limit(MAX_DEPS).toList()));
    }
}
