package dev.mosaichome.ha;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * A GET for a URL that Home Assistant or an entity attribute supplied (a picture, album art). The bearer
 * token goes only to the person's own Home Assistant ({@link TokenScope#isWithinBase}); redirects are
 * followed by hand, so the token is decided again for every hop and never reaches another host.
 * Pure Java (no Android classes), so it runs on a plain JVM.
 */
public final class ScopedGet {

    static final int MAX_HOPS = 4;

    public static final class Result {
        public final int status;
        public final byte[] bytes;
        /** Whether the answering hop got the token (only the person's own Home Assistant does). */
        public final boolean tokenSent;

        Result(int status, byte[] bytes, boolean tokenSent) {
            this.status = status;
            this.bytes = bytes;
            this.tokenSent = tokenSent;
        }
    }

    private ScopedGet() {}

    public static Result get(String baseUrl, String token, String url, int timeoutMs) throws IOException {
        String current = url;
        for (int hop = 0; hop <= MAX_HOPS; hop++) {
            HttpURLConnection connection = (HttpURLConnection) new URL(current).openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(timeoutMs);
                connection.setReadTimeout(Math.max(timeoutMs, 60_000));
                boolean sendToken = token != null && TokenScope.isWithinBase(baseUrl, current);
                if (sendToken) {
                    connection.setRequestProperty("Authorization", "Bearer " + token);
                }
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String next = TokenScope.resolve(current, connection.getHeaderField("Location"));
                    if (next == null) throw new IOException("Bad redirect");
                    current = next;
                    continue;
                }
                InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) > 0) bytes.write(buffer, 0, read);
                    in.close();
                }
                return new Result(status, bytes.toByteArray(), sendToken);
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many redirects");
    }
}
