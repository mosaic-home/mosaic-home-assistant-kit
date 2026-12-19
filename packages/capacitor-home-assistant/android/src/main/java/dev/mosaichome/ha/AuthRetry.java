package dev.mosaichome.ha;

/**
 * When a call to Home Assistant counts as "signed out": only when Home Assistant itself answered 401, a fresh
 * access token was then asked for, and the call was answered 401 again (or Home Assistant refused to give a fresh
 * token because the sign-in is gone, OAuth's `invalid_grant`). No network, a timeout, a 5xx or another server's
 * error page never sign anyone out; callers keep what they showed before. Pure Java (no Android classes), so it
 * runs on a plain JVM.
 */
public final class AuthRetry {

    private AuthRetry() {}

    /** Thrown by a {@link Call} when Home Assistant answered 401 Unauthorized. */
    public static final class Unauthorized extends Exception {
        private static final long serialVersionUID = 1L;

        public Unauthorized() {
            super("Home Assistant answered 401");
        }
    }

    /** The sign-in is gone: Home Assistant answered 401 twice with a fresh token between, or refused to refresh it. */
    public static final class SignedOut extends Exception {
        private static final long serialVersionUID = 1L;

        public SignedOut() {
            super("Signed out");
        }
    }

    /** One request with a token; throws {@link Unauthorized} on a 401 and anything else for other failures. */
    public interface Call<T> {
        T run(String token) throws Exception;
    }

    /**
     * The access token to use: the current one (`fresh` false), or one asked for again after a 401 (`fresh`
     * true). A fresh token that Home Assistant refuses outright is {@link SignedOut}; any other trouble getting
     * it is an ordinary failure.
     */
    public interface Tokens {
        String token(boolean fresh) throws Exception;
    }

    /**
     * Runs the call; on a 401, once more with a fresh token. A second 401 is {@link SignedOut}, and so is a first
     * 401 when no different token can be had (a long-lived token, or no refresh token): asking again with the
     * token Home Assistant just refused would only count as one more failed login there.
     */
    public static <T> T run(Tokens tokens, Call<T> call) throws Exception {
        String token = tokens.token(false);
        try {
            return call.run(token);
        } catch (Unauthorized first) {
            String fresh = tokens.token(true);
            if (fresh == null || fresh.equals(token)) throw new SignedOut();
            try {
                return call.run(fresh);
            } catch (Unauthorized second) {
                throw new SignedOut();
            }
        }
    }

    /**
     * Whether Home Assistant's answer to a refresh-token request says the sign-in is gone: a 400 or 401 whose JSON
     * body is OAuth's `invalid_grant` error (RFC 6749, section 5.2). Other answers (5xx, a proxy's page, a 403 from
     * something in between) say nothing about the sign-in.
     */
    public static boolean refreshRejected(int status, String body) {
        if (status != 400 && status != 401) return false;
        return body != null && body.matches("(?s)\\s*\\{.*\"error\"\\s*:\\s*\"invalid_grant\".*\\}\\s*");
    }

    /**
     * A fingerprint of the sign-in that Home Assistant turned down, kept so that nothing calls Home Assistant
     * with it again: the refresh token's (it outlives every access token refreshed from it), or for a long-lived
     * token or a sign-in without a refresh token, the access token's. A new sign-in has a different fingerprint,
     * so it clears the mark by itself. SHA-256 in hex; the token itself is never kept twice.
     */
    public static String signInMark(String kind, String accessToken, String refreshToken) {
        boolean refreshable = !"llat".equals(kind) && refreshToken != null && !refreshToken.isEmpty();
        String credential = refreshable ? "refresh:" + refreshToken : "access:" + (accessToken == null ? "" : accessToken);
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest(credential.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) hex.append(String.format("%02x", b & 0xff));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
