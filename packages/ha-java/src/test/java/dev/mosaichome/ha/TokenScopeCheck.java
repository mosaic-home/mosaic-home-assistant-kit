package dev.mosaichome.ha;

import com.sun.net.httpserver.HttpServer;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Checks for {@link TokenScope} and {@link ScopedGet}. The kit has no Gradle test setup, so this is a plain
 * program with no dependencies; run it with {@code npm run test:java} at the repository root (needs a JDK).
 * The cases mirror packages/ha-client/test/unit/urls.test.ts.
 */
public final class TokenScopeCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    private static void within(String base, String url, boolean expected) {
        check("isWithinBase(" + base + ", " + url + ") == " + expected, TokenScope.isWithinBase(base, url) == expected);
    }

    public static void main(String[] args) throws Exception {
        urlCases();
        resolveCases();
        redirectCases();
        System.out.println(checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }

    private static void urlCases() {
        String base = "https://ha.example.com";
        within(base, "https://ha.example.com/api/image/serve/1/512x512", true);
        within(base, "https://HA.Example.COM/x.png", true);
        within(base, "https://ha.example.com:443/x.png", true);
        within(base, "https://ha.example.com", true);
        within("http://homeassistant.local:8123", "http://homeassistant.local:8123/local/x.png", true);
        within("http://homeassistant.local", "http://homeassistant.local:80/x", true);

        // Look-alikes.
        within(base, "https://ha.example.com.evil.example/x.png", false);
        within(base, "https://ha.example.community/x.png", false);
        within(base, "https://ha.example.com@evil.example/x", false);
        within(base, "https://user:pw@ha.example.com/x", false);
        within(base, "https://ha.example.com:8443/x.png", false);
        within(base, "http://ha.example.com/x.png", false);
        within(base, "wss://ha.example.com/x", false);
        within(base, "file:///etc/passwd", false);
        within(base, "https://ha.example.com./x.png", false);
        within(base, "https://evil.ha.example.com/x.png", false);
        within(base, "https://ha.example.com\\@evil.example/x", false);
        within(base, "//evil.example/x.png", false);
        within(base, "not a url", false);
        within(base, "", false);
        within("http://homeassistant.local:8123", "http://homeassistant.local:81230/x", false);
        within("http://homeassistant.local:8123", "http://homeassistant.local/x", false);

        // A base with a path.
        String prefixed = "https://example.org/ha";
        within(prefixed, "https://example.org/ha/api/x", true);
        within(prefixed, "https://example.org/ha", true);
        within(prefixed, "https://example.org/ha2/x", false);
        within(prefixed, "https://example.org/other/x", false);
        within(prefixed, "https://example.org/ha/../other/x", false);
        within(prefixed, "https://example.org/ha/%2e%2e/other/x", false);
        within(prefixed + "/", "https://example.org/ha/x", true);

        within("", "https://ha.example.com/x", false);
        within("ftp://ha.example.com", "ftp://ha.example.com/x", false);
    }

    private static void resolveCases() {
        String base = "https://ha.example.com";
        check("relative path", "https://ha.example.com/api/image/serve/1/512x512".equals(TokenScope.resolve(base, "/api/image/serve/1/512x512")));
        check("relative without slash", "https://ha.example.com/local/x.png".equals(TokenScope.resolve(base, "local/x.png")));
        check("absolute kept", "https://cdn.example.net/x.png".equals(TokenScope.resolve(base, "https://cdn.example.net/x.png")));
        check("scheme-relative goes to its own host", "https://evil.example/x.png".equals(TokenScope.resolve(base, "//evil.example/x.png")));
        check("scheme-relative is outside the base", !TokenScope.isWithinBase(base, TokenScope.resolve(base, "//evil.example/x.png")));
        check("empty path", TokenScope.resolve(base, "") == null);
        check("null path", TokenScope.resolve(base, null) == null);
        check("file url refused", TokenScope.resolve(base, "file:///etc/passwd") == null);
        check("unknown scheme refused", TokenScope.resolve(base, "javascript:alert(1)") == null);
        check("path with a space still resolves", TokenScope.resolve(base, "/local/a b.png") != null);
    }

    /** Two real servers on loopback: the instance (port A) and a stranger (port B). */
    private static void redirectCases() throws Exception {
        List<String> seenByInstance = new CopyOnWriteArrayList<>();
        List<String> seenByStranger = new CopyOnWriteArrayList<>();
        HttpServer stranger = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        HttpServer instance = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        int strangerPort = stranger.getAddress().getPort();
        int instancePort = instance.getAddress().getPort();
        String base = "http://127.0.0.1:" + instancePort;
        String strangerBase = "http://127.0.0.1:" + strangerPort;

        stranger.createContext("/", exchange -> {
            seenByStranger.add(String.valueOf(exchange.getRequestHeaders().getFirst("Authorization")));
            reply(exchange, 200, "stranger");
        });
        instance.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            seenByInstance.add(path + " " + exchange.getRequestHeaders().getFirst("Authorization"));
            if (path.equals("/to-stranger")) {
                exchange.getResponseHeaders().add("Location", strangerBase + "/x.png");
                exchange.sendResponseHeaders(302, -1);
            } else if (path.equals("/to-self")) {
                exchange.getResponseHeaders().add("Location", "/final.png");
                exchange.sendResponseHeaders(302, -1);
            } else if (path.equals("/loop")) {
                exchange.getResponseHeaders().add("Location", "/loop");
                exchange.sendResponseHeaders(302, -1);
            } else {
                reply(exchange, 200, "instance");
            }
            exchange.close();
        });
        stranger.start();
        instance.start();
        try {
            ScopedGet.Result own = ScopedGet.get(base, "SECRET", base + "/api/x", 3000);
            check("own instance answers", own.status == 200 && "instance".equals(new String(own.bytes, StandardCharsets.UTF_8)));
            check("own instance gets the token", seenByInstance.contains("/api/x Bearer SECRET"));

            // Same host, other port: not the instance.
            ScopedGet.Result other = ScopedGet.get(base, "SECRET", strangerBase + "/x.png", 3000);
            check("other port answers", other.status == 200);
            check("other port gets no token", seenByStranger.size() == 1 && "null".equals(seenByStranger.get(0)));

            // User info naming the instance, host being the stranger.
            seenByStranger.clear();
            ScopedGet.get(base, "SECRET", "http://127.0.0.1:" + instancePort + "@127.0.0.1:" + strangerPort + "/x.png", 3000);
            check("user-info look-alike gets no token", seenByStranger.size() == 1 && "null".equals(seenByStranger.get(0)));

            // A redirect from the instance to a stranger drops the token.
            seenByStranger.clear();
            ScopedGet.Result redirected = ScopedGet.get(base, "SECRET", base + "/to-stranger", 3000);
            check("redirect to a stranger is followed", redirected.status == 200 && "stranger".equals(new String(redirected.bytes, StandardCharsets.UTF_8)));
            check("redirect to a stranger carries no token", seenByStranger.size() == 1 && "null".equals(seenByStranger.get(0)));
            check("the first hop carried the token", seenByInstance.contains("/to-stranger Bearer SECRET"));

            // A redirect inside the instance keeps it.
            ScopedGet.Result self = ScopedGet.get(base, "SECRET", base + "/to-self", 3000);
            check("redirect inside the instance answers", self.status == 200);
            check("redirect inside the instance keeps the token", seenByInstance.contains("/final.png Bearer SECRET"));

            // A loop ends.
            boolean ended = false;
            try {
                ScopedGet.get(base, "SECRET", base + "/loop", 3000);
            } catch (java.io.IOException expected) {
                ended = true;
            }
            check("a redirect loop ends in a failure", ended);
        } finally {
            instance.stop(0);
            stranger.stop(0);
        }
    }

    private static void reply(com.sun.net.httpserver.HttpExchange exchange, int status, String text) throws java.io.IOException {
        byte[] body = text.getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }
}
