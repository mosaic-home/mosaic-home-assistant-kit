package dev.mosaichome.ha;

import java.net.MalformedURLException;
import java.net.URI;
import java.net.URL;
import java.util.Locale;

/**
 * Decides which URLs may receive the bearer token: only the person's own Home Assistant. Pure Java (no
 * Android classes), so it runs on a plain JVM. The TypeScript twin is {@code isWithinBase} in
 * {@code @mosaic-home/ha-client}; keep both and their cases in step.
 */
public final class TokenScope {

    private TokenScope() {}

    /**
     * Resolves a path or URL that Home Assistant handed out against {@code baseUrl}: a relative path lands
     * on the base, an absolute or scheme-relative URL keeps its own host. Null when it cannot be resolved
     * or is not http(s).
     */
    public static String resolve(String baseUrl, String pathOrUrl) {
        if (baseUrl == null || baseUrl.isEmpty() || pathOrUrl == null || pathOrUrl.isEmpty()) return null;
        try {
            URL resolved = new URL(new URL(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/"), pathOrUrl);
            String protocol = resolved.getProtocol().toLowerCase(Locale.ROOT);
            if (!protocol.equals("http") && !protocol.equals("https")) return null;
            return resolved.toExternalForm();
        } catch (MalformedURLException e) {
            return null;
        }
    }

    /**
     * True when {@code url} points into the Home Assistant at {@code baseUrl}: same scheme, same host (the
     * whole host, case-insensitively, never a prefix) and effective port, no user info, and a path under the
     * base path. Anything that does not parse cleanly is refused.
     */
    public static boolean isWithinBase(String baseUrl, String url) {
        if (baseUrl == null || url == null) return false;
        try {
            URI base = new URI(baseUrl).normalize();
            URI target = new URI(url).normalize();
            String scheme = base.getScheme();
            if (scheme == null || target.getScheme() == null) return false;
            scheme = scheme.toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return false;
            if (!scheme.equals(target.getScheme().toLowerCase(Locale.ROOT))) return false;
            if (target.getRawUserInfo() != null) return false;
            if (base.getHost() == null || target.getHost() == null) return false;
            if (!base.getHost().equalsIgnoreCase(target.getHost())) return false;
            if (effectivePort(base, scheme) != effectivePort(target, scheme)) return false;
            String rawPath = target.getRawPath() == null ? "" : target.getRawPath();
            for (String segment : rawPath.split("/")) {
                String lower = segment.toLowerCase(Locale.ROOT);
                if (lower.equals("..") || lower.equals(".") || lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c")) {
                    return false;
                }
            }
            String basePath = trimTrailingSlashes(base.getPath() == null ? "" : base.getPath());
            if (basePath.isEmpty()) return true;
            String path = target.getPath() == null ? "" : target.getPath();
            return path.equals(basePath) || path.startsWith(basePath + "/");
        } catch (java.net.URISyntaxException e) {
            return false;
        }
    }

    /**
     * Home Assistant's WebSocket API under {@code baseUrl}: ws:// for http, wss:// for https, at
     * {@code <base path>/api/websocket}. Null for anything but a plain http(s) base (user info, a query or a
     * fragment, another scheme), so the token sent on that socket only ever reaches the base itself.
     */
    public static String webSocketUrl(String baseUrl) {
        if (baseUrl == null) return null;
        try {
            URI base = new URI(baseUrl).normalize();
            String scheme = base.getScheme() == null ? "" : base.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return null;
            if (base.getHost() == null || base.getRawUserInfo() != null || base.getRawQuery() != null || base.getRawFragment() != null) return null;
            String path = trimTrailingSlashes(base.getRawPath() == null ? "" : base.getRawPath());
            String url = (scheme.equals("https") ? "wss" : "ws") + "://" + base.getRawAuthority() + path + "/api/websocket";
            // The same host, port and path as the base, checked as for any other URL that gets the token.
            String asHttp = scheme + url.substring(url.indexOf("://"));
            return isWithinBase(baseUrl, asHttp) ? url : null;
        } catch (java.net.URISyntaxException e) {
            return null;
        }
    }

    /**
     * The same addresses with every https one first, each group keeping its order. For a connection that stays open
     * and reconnects on every network change (live updates): an https address, when the account has one and it
     * answers, carries the token encrypted instead of in clear text over a local http address.
     */
    public static String[] secureFirst(String[] urls) {
        String[] out = new String[urls.length];
        int n = 0;
        for (String url : urls) if (isHttps(url)) out[n++] = url;
        for (String url : urls) if (!isHttps(url)) out[n++] = url;
        return out;
    }

    private static boolean isHttps(String url) {
        return url != null && url.regionMatches(true, 0, "https://", 0, 8);
    }

    private static int effectivePort(URI uri, String scheme) {
        if (uri.getPort() >= 0) return uri.getPort();
        return scheme.equals("https") ? 443 : 80;
    }

    private static String trimTrailingSlashes(String path) {
        int end = path.length();
        while (end > 0 && path.charAt(end - 1) == '/') end--;
        return path.substring(0, end);
    }
}
