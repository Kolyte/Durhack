package com.codefugue.backend.compose;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ManifestParserTest {

    @Test
    void readsNpmDependenciesAndDevDependencies() {
        var m = ManifestParser.parse("frontend/package.json", """
                {"name":"x","dependencies":{"react":"^19","three":"^0.180"},"devDependencies":{"vite":"^7"}}
                """).orElseThrow();
        assertEquals("npm", m.ecosystem());
        assertEquals(List.of("react", "three"), m.dependencies());
        assertEquals(List.of("vite"), m.devDependencies());
    }

    @Test
    void readsMavenDependenciesButNotManagedVersionsOrPlugins() {
        var m = ManifestParser.parse("pom.xml", """
                <project>
                  <dependencyManagement><dependencies>
                    <dependency><groupId>a</groupId><artifactId>managed-only</artifactId></dependency>
                  </dependencies></dependencyManagement>
                  <dependencies>
                    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
                    <dependency><groupId>org.junit</groupId><artifactId>junit-jupiter</artifactId><scope>test</scope></dependency>
                  </dependencies>
                  <build><plugins><plugin><dependencies>
                    <dependency><groupId>p</groupId><artifactId>plugin-dep</artifactId></dependency>
                  </dependencies></plugin></plugins></build>
                </project>
                """).orElseThrow();
        assertEquals(List.of("spring-boot-starter-web"), m.dependencies());
        assertEquals(List.of("junit-jupiter"), m.devDependencies());
    }

    @Test
    void readsGradlePipGoAndCargo() {
        assertEquals(List.of("guava"), ManifestParser.parse("build.gradle.kts", """
                dependencies {
                    implementation("com.google.guava:guava:33.0")
                    testImplementation("org.junit.jupiter:junit-jupiter:5.10")
                }
                """).orElseThrow().dependencies());
        assertEquals(List.of("requests", "numpy"), ManifestParser.parse("requirements.txt", "# comment\nrequests>=2\nnumpy==1.26\n-r other.txt\n")
                .orElseThrow().dependencies());
        assertEquals(List.of("github.com/gorilla/mux"), ManifestParser.parse("go.mod", """
                module x
                require (
                    github.com/gorilla/mux v1.8.0
                    golang.org/x/sys v0.1.0 // indirect
                )
                """).orElseThrow().dependencies());
        var cargo = ManifestParser.parse("Cargo.toml", """
                [package]
                name = "x"
                [dependencies]
                serde = "1"
                tokio = { version = "1", features = ["full"] }
                [dev-dependencies]
                criterion = "0.5"
                """).orElseThrow();
        assertEquals(List.of("serde", "tokio"), cargo.dependencies());
        assertEquals(List.of("criterion"), cargo.devDependencies());
    }

    @Test
    void readsPyprojectAndIgnoresOtherFiles() {
        assertEquals(List.of("fastapi", "pydantic"), ManifestParser.parse("pyproject.toml", """
                [project]
                name = "x"
                dependencies = ["fastapi>=0.110", "pydantic"]
                """).orElseThrow().dependencies());
        assertTrue(ManifestParser.isManifest("a/b/package.json"));
        assertFalse(ManifestParser.isManifest("tsconfig.json"));
        assertTrue(ManifestParser.parse("package.json", "not json").isEmpty());
    }

    @Test
    void dependenciesEventHasTheShapeTheFrontendReads() {
        JsonMapper mapper = JsonMapper.builder().build();
        JsonNode json = mapper.readTree(mapper.writeValueAsString(
                new ComposeEvent.Dependencies("package.json", "npm", List.of("react"), List.of("vite"))));
        assertEquals("DEPENDENCIES", json.path("type").asString());
        assertEquals("package.json", json.path("fileId").asString());
        assertEquals("react", json.path("dependencies").get(0).asString());
        assertEquals("vite", json.path("devDependencies").get(0).asString());
    }
}
