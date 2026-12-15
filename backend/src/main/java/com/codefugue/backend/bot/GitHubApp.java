package com.codefugue.backend.bot;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigInteger;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;

/**
 * Sonyx acting as a GitHub App (for the pull request bot): verifies webhook signatures, signs the app's JWT
 * with its private key, swaps it for an installation token and makes the few REST calls the bot needs.
 * Configured with GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY (the PEM GitHub gives you; "\n" escapes are fine)
 * and GITHUB_WEBHOOK_SECRET.
 */
@Component
public class GitHubApp {

    private final String appId;
    private final String privateKeyPem;
    private final String webhookSecret;
    private final HttpClient http = HttpClient.newBuilder().proxy(ProxySelector.getDefault())
            .connectTimeout(Duration.ofSeconds(10)).build();
    private final JsonMapper mapper = JsonMapper.builder().build();

    public GitHubApp(@Value("${GITHUB_APP_ID:}") String appId, @Value("${GITHUB_APP_PRIVATE_KEY:}") String privateKeyPem,
                     @Value("${GITHUB_WEBHOOK_SECRET:}") String webhookSecret) {
        this.appId = appId.trim();
        this.privateKeyPem = privateKeyPem.replace("\\n", "\n").trim();
        this.webhookSecret = webhookSecret.trim();
    }

    public boolean configured() {
        return !appId.isEmpty() && !privateKeyPem.isEmpty() && !webhookSecret.isEmpty();
    }

    /** Checks GitHub's X-Hub-Signature-256 header (HMAC-SHA256 of the raw body with the webhook secret). */
    public boolean validSignature(String body, String header) {
        if (webhookSecret.isEmpty() || header == null || !header.startsWith("sha256=")) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String expected = "sha256=" + HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), header.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    /** The app's own JWT (valid for nine minutes), signed RS256 with its private key. */
    String jwt() throws Exception {
        long now = System.currentTimeMillis() / 1000;
        String header = b64("{\"alg\":\"RS256\",\"typ\":\"JWT\"}");
        String payload = b64("{\"iat\":" + (now - 60) + ",\"exp\":" + (now + 540) + ",\"iss\":\"" + appId + "\"}");
        Signature sig = Signature.getInstance("SHA256withRSA");
        sig.initSign(privateKey(privateKeyPem));
        sig.update((header + "." + payload).getBytes(StandardCharsets.UTF_8));
        return header + "." + payload + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(sig.sign());
    }

    private static String b64(String json) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    /** Reads a PKCS#8 ("BEGIN PRIVATE KEY") or PKCS#1 ("BEGIN RSA PRIVATE KEY", what GitHub gives you) key. */
    static PrivateKey privateKey(String pem) throws Exception {
        boolean pkcs1 = pem.contains("BEGIN RSA PRIVATE KEY");
        byte[] der = Base64.getMimeDecoder().decode(pem.replaceAll("-----[A-Z ]+-----", "").replaceAll("\\s", ""));
        if (pkcs1) der = wrapPkcs1(der);
        return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
    }

    /** PKCS#1 RSAPrivateKey → PKCS#8 PrivateKeyInfo (adds the rsaEncryption algorithm header). */
    private static byte[] wrapPkcs1(byte[] pkcs1) {
        byte[] algorithm = {0x30, 0x0d, 0x06, 0x09, 0x2a, (byte) 0x86, 0x48, (byte) 0x86, (byte) 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00};
        byte[] version = {0x02, 0x01, 0x00};
        byte[] octet = der(0x04, pkcs1);
        byte[] body = new byte[version.length + algorithm.length + octet.length];
        System.arraycopy(version, 0, body, 0, version.length);
        System.arraycopy(algorithm, 0, body, version.length, algorithm.length);
        System.arraycopy(octet, 0, body, version.length + algorithm.length, octet.length);
        return der(0x30, body);
    }

    private static byte[] der(int tag, byte[] content) {
        byte[] len;
        if (content.length < 128) len = new byte[]{(byte) content.length};
        else {
            byte[] n = BigInteger.valueOf(content.length).toByteArray();
            int start = n[0] == 0 ? 1 : 0;
            len = new byte[n.length - start + 1];
            len[0] = (byte) (0x80 | (n.length - start));
            System.arraycopy(n, start, len, 1, n.length - start);
        }
        byte[] out = new byte[1 + len.length + content.length];
        out[0] = (byte) tag;
        System.arraycopy(len, 0, out, 1, len.length);
        System.arraycopy(content, 0, out, 1 + len.length, content.length);
        return out;
    }

    /** A short-lived token for one installation (the repos someone installed the app on). */
    public String installationToken(long installationId) throws Exception {
        JsonNode res = call("POST", "/app/installations/" + installationId + "/access_tokens", "Bearer " + jwt(), "{}");
        return res.path("token").asString();
    }

    public JsonNode call(String method, String path, String token, String body) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create("https://api.github.com" + path))
                .timeout(Duration.ofSeconds(20))
                .header("User-Agent", "Sonyx")
                .header("Accept", "application/vnd.github+json")
                .header("Authorization", token.startsWith("Bearer ") ? token : "Bearer " + token);
        if (body == null) req.method(method, HttpRequest.BodyPublishers.noBody());
        else req.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(body));
        HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() >= 400) throw new IllegalStateException("GitHub HTTP " + res.statusCode() + " for " + method + " " + path);
        return res.body().isBlank() ? mapper.createObjectNode() : mapper.readTree(res.body());
    }

    public String json(Object value) {
        return mapper.writeValueAsString(value);
    }
}
