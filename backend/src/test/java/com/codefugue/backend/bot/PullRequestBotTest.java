package com.codefugue.backend.bot;

import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.share.PrClip;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PullRequestBotTest {

    @Test
    void commentSummarisesTheChange() {
        String md = PullRequestBot.body("o/r", 5, List.of(
                Map.of("path", "src/a.ts", "status", "modified", "additions", 40, "deletions", 2),
                Map.of("path", "src/new.ts", "status", "added", "additions", 90, "deletions", 0),
                Map.of("path", "old.ts", "status", "removed", "additions", 0, "deletions", 30)), "https://s/og.gif", "https://s");
        assertTrue(md.startsWith(PullRequestBot.MARKER));
        assertTrue(md.contains("3 files changed (+130 −32), 1 new, 1 removed"));
        assertTrue(md.contains("| `src/new.ts` | new building (+90 −0) |"));
        assertTrue(md.contains("https://s/?repo=o/r&pr=5"));
        assertTrue(md.contains("![What this pull request does"));
    }

    @Test
    void checksWebhookSignatures() throws Exception {
        GitHubApp app = new GitHubApp("1", "key", "s3cret");
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec("s3cret".getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String sig = "sha256=" + HexFormat.of().formatHex(mac.doFinal("{}".getBytes(StandardCharsets.UTF_8)));
        assertTrue(app.validSignature("{}", sig));
        assertFalse(app.validSignature("{ }", sig));
        assertFalse(app.validSignature("{}", null));
    }

    @Test
    void signsItsJwtWithAPkcs1Key() throws Exception {
        var pair = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        // GitHub hands out PKCS#1 keys: the private key inside Java's PKCS#8 encoding (after a 26-byte header).
        byte[] pkcs8 = pair.getPrivate().getEncoded();
        byte[] pkcs1 = java.util.Arrays.copyOfRange(pkcs8, 26, pkcs8.length);
        String pem = "-----BEGIN RSA PRIVATE KEY-----\\n" + Base64.getMimeEncoder().encodeToString(pkcs1).replace("\r\n", "\\n")
                + "\\n-----END RSA PRIVATE KEY-----";
        String jwt = new GitHubApp("42", pem, "s").jwt();
        String[] parts = jwt.split("\\.");
        Signature v = Signature.getInstance("SHA256withRSA");
        v.initVerify(pair.getPublic());
        v.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
        assertTrue(v.verify(Base64.getUrlDecoder().decode(parts[2])));
        assertTrue(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8).contains("\"iss\":\"42\""));
    }

    @Test
    void drawsAnAnimatedClip() throws Exception {
        AnalysisCache cache = new AnalysisCache();
        cache.put(com.codefugue.backend.share.CityPictureFixtures.sampleRepo(), 48);
        byte[] gif = PrClip.gif(cache.snapshot("acme/rocket").orElseThrow(), List.of(
                new PrClip.Change("src/app/file0.ts", "modified", 300, 10),
                new PrClip.Change("src/app/brand-new.ts", "added", 120, 0),
                new PrClip.Change("server/file2.ts", "removed", 0, 200)), "#5 Make it faster");
        var reader = ImageIO.getImageReadersByFormatName("gif").next();
        reader.setInput(ImageIO.createImageInputStream(new ByteArrayInputStream(gif)));
        assertEquals(24, reader.getNumImages(true));
        java.nio.file.Files.write(java.nio.file.Path.of("target", "pr-clip.gif"), gif);
    }
}
