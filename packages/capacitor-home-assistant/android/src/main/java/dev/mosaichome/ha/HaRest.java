package dev.mosaichome.ha;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * The slice of Home Assistant's REST API that native code needs without the app's WebView (widgets,
 * background services): pick a reachable address, keep the access token fresh, read states, call
 * services, read history and camera images, and ask the conversation agent.
 *
 * Tokens are read from {@link SecureStore} under "tokens.&lt;accountId&gt;" as JSON:
 * {"kind": "oauth" | "llat", "accessToken", "refreshToken", "expiresAt"} (epoch ms, null for long-lived
 * tokens), the format the app writes when someone signs in.
 */
public final class HaRest {

    /**
     * Guards the stored sign-ins: a refresh here and the app saving a new sign-in must not overwrite each other.
     */
    static final Object TOKENS = new Object();


    public static final class Failure extends Exception {
        public final boolean signedOut;

        public Failure(String message, boolean signedOut) {
            super(message);
            this.signedOut = signedOut;
        }
    }

    private HaRest() {}

    private static final class Response {
        final int status;
        final String body;
        final byte[] bytes;

        Response(int status, byte[] bytes) {
            this.status = status;
            this.bytes = bytes;
            this.body = new String(bytes, StandardCharsets.UTF_8);
        }
    }

    /**
     * A reachable address and a fresh token for one account: what every call below needs. A session made by
     * {@link #connect} can ask for a fresh token after a 401; one made from a bare token can't.
     */
    public static final class Session {
        public final String baseUrl;
        /** The access token now in use; replaced when a 401 makes the session fetch a fresh one. */
        public volatile String token;
        private final Context context;
        private final String accountId;
        private final String clientId;
        /** The fingerprint of the sign-in this session started with, marked if Home Assistant turns it down. */
        private final String mark;

        public Session(String baseUrl, String token) {
            this(baseUrl, token, null, null, null, null);
        }

        Session(String baseUrl, String token, Context context, String accountId, String clientId, String mark) {
            this.baseUrl = baseUrl;
            this.token = token;
            this.context = context;
            this.accountId = accountId;
            this.clientId = clientId;
            this.mark = mark;
        }

        /** The current token, or (after a 401) a freshly refreshed one; without a refresh token, the stored one again. */
        String token(boolean fresh) throws Exception {
            if (!fresh || context == null) return token;
            token = refreshedToken(context, accountId, baseUrl, clientId);
            return token;
        }
    }

    /** Finds a reachable address among the account's and gets a fresh access token for it. */
    public static Session connect(Context context, String accountId, JSONArray urls, String clientId) throws Failure {
        String base = reachableUrl(urls == null ? new JSONArray() : urls);
        String mark = markOf(storedTokens(context, accountId));
        return new Session(base, accessToken(context, accountId, base, clientId), context, accountId, clientId, mark);
    }

    /**
     * As {@link #connect}, trying the account's https addresses first, for a connection that stays open: the token
     * then travels encrypted whenever an https address answers.
     */
    public static Session connectSecureFirst(Context context, String accountId, JSONArray urls, String clientId) throws Failure {
        JSONArray list = urls == null ? new JSONArray() : urls;
        String[] plain = new String[list.length()];
        for (int i = 0; i < plain.length; i++) plain[i] = list.optString(i, "");
        return connect(context, accountId, new JSONArray(java.util.Arrays.asList(TokenScope.secureFirst(plain))), clientId);
    }

    private static Response request(String method, String url, String contentType, String body, String bearer, int timeoutMs)
            throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            // A redirect must never carry the token (or a refresh token in the body) to another address.
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(method);
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(Math.max(timeoutMs, 60_000));
            if (bearer != null) connection.setRequestProperty("Authorization", "Bearer " + bearer);
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", contentType);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (in != null) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) > 0) bytes.write(buffer, 0, read);
                in.close();
            }
            return new Response(status, bytes.toByteArray());
        } finally {
            connection.disconnect();
        }
    }

    /** The first address, in the app's order of preference, where Home Assistant answers. */
    public static String reachableUrl(JSONArray urls) throws Failure {
        for (int i = 0; i < urls.length(); i++) {
            String url = urls.optString(i, "");
            if (url.isEmpty()) continue;
            try {
                // A public endpoint: an unauthenticated /api/ call would count as a failed login in HA.
                Response response = request("GET", url + "/auth/providers", null, null, null, i == 0 ? 2_500 : 6_000);
                if (response.status == 200 && response.body.contains("providers")) return url;
            } catch (Exception ignored) {
                // Try the next address.
            }
        }
        throw new Failure("Can't reach Home Assistant", false);
    }

    /**
     * A valid access token for the account, refreshed and stored when it is about to expire. Home Assistant
     * refusing the refresh (`invalid_grant`) is final: the account is marked signed out at once and no call is
     * made with the expired token.
     */
    public static String accessToken(Context context, String accountId, String baseUrl, String clientId) throws Failure {
        JSONObject tokens = storedTokens(context, accountId);
        String access = tokens.optString("accessToken", "");
        if (tokens.isNull("expiresAt") || "llat".equals(tokens.optString("kind"))) return access;
        long expiresAt = tokens.optLong("expiresAt", 0);
        if (expiresAt - System.currentTimeMillis() > 60_000) return access;
        try {
            return refreshedToken(context, accountId, baseUrl, clientId);
        } catch (AuthRetry.SignedOut refused) {
            markSignedOut(context, accountId, markOf(tokens));
            throw new Failure(SIGN_IN_AGAIN, true);
        }
    }

    private static final String SIGN_IN_AGAIN = "Open the app to sign in again";

    /**
     * The account's stored tokens. A sign-in Home Assistant already turned down is refused here, before any
     * request: every later refresh, tap or live connection would otherwise count as another failed login on the
     * server (which can ban the phone's address). Signing in again in the app stores new tokens and lifts it.
     */
    private static JSONObject storedTokens(Context context, String accountId) throws Failure {
        String raw = SecureStore.get(context, "tokens." + accountId);
        if (raw == null) throw new Failure("Open the app to sign in", true);
        JSONObject tokens;
        try {
            tokens = new JSONObject(raw);
        } catch (Exception e) {
            throw new Failure("Open the app to sign in", true);
        }
        String mark = SecureStore.get(context, "signedout." + accountId);
        if (mark != null && mark.equals(markOf(tokens))) throw new Failure(SIGN_IN_AGAIN, true);
        return tokens;
    }

    private static String markOf(JSONObject tokens) {
        return AuthRetry.signInMark(tokens.optString("kind"), tokens.optString("accessToken", ""), tokens.optString("refreshToken", ""));
    }

    /**
     * Remembers that Home Assistant turned down the sign-in with this fingerprint (see {@link #storedTokens}). The
     * fingerprint comes from the tokens the refused call used, never from a fresh read, so a sign-in saved in the
     * meantime is not caught by it.
     */
    static void markSignedOut(Context context, String accountId, String mark) {
        if (context == null || accountId == null || mark == null) return;
        try {
            SecureStore.set(context, "signedout." + accountId, mark);
        } catch (Exception ignored) {
            // Without the mark the next cycle meets the same refusal and tries to mark it again.
        }
    }

    /**
     * A new access token from the stored refresh token, stored for next time. Long-lived tokens (and sign-ins
     * without a refresh token) can't be refreshed: the stored token comes back. {@link AuthRetry.SignedOut} when
     * Home Assistant refuses the refresh token (`invalid_grant`); any other trouble is an ordinary failure.
     */
    static String refreshedToken(Context context, String accountId, String baseUrl, String clientId) throws Failure, AuthRetry.SignedOut {
        JSONObject tokens = storedTokens(context, accountId);
        String access = tokens.optString("accessToken", "");
        String refresh = tokens.optString("refreshToken", "");
        if ("llat".equals(tokens.optString("kind")) || refresh.isEmpty()) return access;
        Response response;
        try {
            String form = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refresh, "UTF-8")
                    + "&client_id=" + URLEncoder.encode(clientId == null ? "" : clientId, "UTF-8");
            response = request("POST", baseUrl + "/auth/token", "application/x-www-form-urlencoded", form, null, 8_000);
        } catch (java.net.SocketTimeoutException e) {
            throw new Failure("Home Assistant took too long", false);
        } catch (Exception e) {
            throw new Failure("Can't reach Home Assistant", false);
        }
        if (AuthRetry.refreshRejected(response.status, response.body)) throw new AuthRetry.SignedOut();
        if (response.status != 200) throw new Failure("Home Assistant answered " + response.status, false);
        try {
            JSONObject fresh = new JSONObject(response.body);
            tokens.put("accessToken", fresh.getString("access_token"));
            tokens.put("expiresAt", System.currentTimeMillis() + fresh.optLong("expires_in", 1800) * 1000);
            synchronized (TOKENS) {
                // Stored only if it is still the same sign-in: the app may have saved a new one meanwhile, and that
                // one wins (writing the old refresh token back would undo it).
                String now = SecureStore.get(context, "tokens." + accountId);
                if (now != null && refresh.equals(new JSONObject(now).optString("refreshToken", ""))) {
                    SecureStore.set(context, "tokens." + accountId, tokens.toString());
                }
            }
            return fresh.getString("access_token");
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }

    /**
     * Runs a request with the session's token; after a 401, once more with a fresh token. Only a second 401 (or a
     * refused refresh) is "sign in again"; timeouts and unreachable servers are ordinary failures.
     */
    private static <T> T authorized(Session session, AuthRetry.Call<T> call) throws Failure {
        try {
            return AuthRetry.run(session::token, call);
        } catch (AuthRetry.SignedOut signedOut) {
            markSignedOut(session.context, session.accountId, session.mark);
            throw new Failure(SIGN_IN_AGAIN, true);
        } catch (Failure failure) {
            throw failure;
        } catch (java.net.SocketTimeoutException e) {
            throw new Failure("Home Assistant took too long", false);
        } catch (Exception e) {
            throw new Failure("Can't reach Home Assistant", false);
        }
    }

    private static Response call(Session session, String method, String path, Object json) throws Failure {
        return authorized(session, (token) -> {
            Response response = request(method, session.baseUrl + path, json == null ? null : "application/json",
                    json == null ? null : json.toString(), token, 8_000);
            if (response.status == 401) throw new AuthRetry.Unauthorized();
            if (response.status >= 400) throw new Failure("Home Assistant answered " + response.status, false);
            return response;
        });
    }

    /**
     * The session's WebSocket API address (ws:// or wss:// at /api/websocket on the same base), for a
     * {@link WebSocketClient}; null when the base can't carry one. Send the token only on that socket.
     */
    public static String webSocketUrl(Session session) {
        return TokenScope.webSocketUrl(session.baseUrl);
    }

    /** GET /api/states: every entity's state. */
    public static JSONArray states(Session session) throws Failure {
        try {
            return new JSONArray(call(session, "GET", "/api/states", null).body);
        } catch (Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }

    /** GET /api/states/&lt;entity_id&gt;: one entity's state, or null when it doesn't exist. */
    public static JSONObject state(Session session, String entityId) throws Failure {
        try {
            return new JSONObject(call(session, "GET", "/api/states/" + URLEncoder.encode(entityId, "UTF-8"), null).body);
        } catch (Failure failure) {
            if (failure.getMessage() != null && failure.getMessage().endsWith(" 404")) return null;
            throw failure;
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }

    /**
     * A rendered template: the text, or Home Assistant's error message, with {@link #failed} when the error is
     * Home Assistant failing the request rather than the template being wrong.
     */
    public static final class Rendered {
        public final String text;
        public final String error;
        public final boolean failed;

        Rendered(String text, String error, boolean failed) {
            this.text = text;
            this.error = error;
            this.failed = failed;
        }
    }

    /**
     * A Jinja template rendered by Home Assistant, sent unchanged, over the WebSocket API (`render_template`, the
     * first result only; {@link TemplateReply} reads the answer). Home Assistant renders templates over REST
     * (POST /api/template) for administrators only, over the WebSocket for every user.
     */
    public static Rendered renderTemplate(Session session, String template) throws Failure {
        String url = webSocketUrl(session);
        if (url == null) throw new Failure("Can't reach Home Assistant", false);
        return authorized(session, (token) -> {
            try (WebSocketClient client = WebSocketClient.open(url, 8_000, 10_000)) {
                JSONObject hello = new JSONObject(text(client.receive()));
                if (!"auth_required".equals(hello.optString("type"))) throw new Failure("Home Assistant sent something unexpected", false);
                // The token goes only to this socket, at the base it was issued for (webSocketUrl).
                client.send(new JSONObject().put("type", "auth").put("access_token", token).toString());
                JSONObject auth = new JSONObject(text(client.receive()));
                if ("auth_invalid".equals(auth.optString("type"))) throw new AuthRetry.Unauthorized();
                if (!"auth_ok".equals(auth.optString("type"))) throw new Failure("Home Assistant sent something unexpected", false);
                client.send(new JSONObject().put("id", 1).put("type", "render_template").put("template", template)
                        .put("report_errors", true).toString());
                // A whole answer within 20 s, however many other messages arrive in between.
                long deadline = System.currentTimeMillis() + 20_000;
                while (true) {
                    if (System.currentTimeMillis() > deadline) throw new Failure("Home Assistant took too long", false);
                    JSONObject message = new JSONObject(text(client.receive()));
                    JSONObject error = message.optJSONObject("error");
                    JSONObject event = message.optJSONObject("event");
                    Object result = event == null ? null : event.opt("result");
                    TemplateReply reply = TemplateReply.of(message.optInt("id"), 1, message.optString("type"), message.optBoolean("success"),
                            error == null ? null : error.optString("code"), error == null ? null : error.optString("message"),
                            event == null || !event.has("error") ? null : event.optString("error"),
                            event == null ? null : event.optString("level", null),
                            result == null || result == JSONObject.NULL ? null : result.toString());
                    switch (reply.kind) {
                        case TEXT:
                            return new Rendered(reply.text, null, false);
                        case ERROR:
                            return new Rendered(null, reply.text, false);
                        case FAILED:
                            return new Rendered(null, reply.text, true);
                        case UNAUTHORIZED:
                            throw new AuthRetry.Unauthorized();
                        default:
                            break;
                    }
                }
            }
        });
    }

    private static String text(String message) throws Failure {
        if (message == null) throw new Failure("Can't reach Home Assistant", false);
        return message;
    }

    /** POST /api/services/&lt;domain&gt;/&lt;service&gt;. */
    public static void callService(Session session, String domain, String service, JSONObject data) throws Failure {
        call(session, "POST", "/api/services/" + domain + "/" + service, data == null ? new JSONObject() : data);
    }

    /** POST /api/services/&lt;domain&gt;/&lt;service&gt;?return_response: a service that answers (weather forecasts). */
    public static JSONObject callServiceForResponse(Session session, String domain, String service, JSONObject data) throws Failure {
        try {
            String body = call(session, "POST", "/api/services/" + domain + "/" + service + "?return_response",
                    data == null ? new JSONObject() : data).body;
            JSONObject parsed = new JSONObject(body);
            JSONObject response = parsed.optJSONObject("service_response");
            return response == null ? parsed : response;
        } catch (Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }

    /**
     * GET /api/history/period: one entity's states since a moment, oldest first, as pairs of
     * [epoch ms, state].
     */
    public static JSONArray history(Session session, String entityId, long sinceMs) throws Failure {
        try {
            java.text.SimpleDateFormat iso = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.ROOT);
            iso.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            String path = "/api/history/period/" + iso.format(new java.util.Date(sinceMs))
                    + "?filter_entity_id=" + URLEncoder.encode(entityId, "UTF-8") + "&minimal_response&no_attributes";
            JSONArray outer = new JSONArray(call(session, "GET", path, null).body);
            JSONArray rows = outer.optJSONArray(0);
            JSONArray out = new JSONArray();
            if (rows == null) return out;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                String changed = row.optString("last_changed", row.optString("last_updated", ""));
                long at = parseTime(changed);
                if (at == 0) continue;
                out.put(new JSONArray().put(at).put(row.optString("state", "")));
            }
            return out;
        } catch (Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }

    /** "2026-10-25T08:30:00.123456+00:00" as epoch ms (0 when unreadable). */
    public static long parseTime(String value) {
        if (value == null || value.isEmpty()) return 0;
        try {
            return java.time.OffsetDateTime.parse(value).toInstant().toEpochMilli();
        } catch (Exception e) {
            return 0;
        }
    }

    /** GET /api/camera_proxy/&lt;entity_id&gt;: the camera's current picture. */
    public static byte[] cameraImage(Session session, String entityId) throws Failure {
        return call(session, "GET", "/api/camera_proxy/" + entityId, null).bytes;
    }

    /** GET of a picture path Home Assistant hands out (entity_picture, media artwork), relative or absolute. */
    public static byte[] picture(Session session, String path) throws Failure {
        if (path == null || path.isEmpty()) throw new Failure("No picture", false);
        try {
            String url = TokenScope.resolve(session.baseUrl, path);
            if (url == null) throw new Failure("Can't load the picture", false);
            // The token goes only to the person's own Home Assistant, on every redirect hop too.
            return authorized(session, (token) -> {
                ScopedGet.Result response = ScopedGet.get(session.baseUrl, token, url, 8_000);
                // A 401 says something about the sign-in only when the token was sent to that host.
                if (response.status == 401 && response.tokenSent) throw new AuthRetry.Unauthorized();
                if (response.status >= 400) throw new Failure("Picture answered " + response.status, false);
                return response.bytes;
            });
        } catch (Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new Failure("Can't load the picture", false);
        }
    }

    /** POST /api/conversation/process: one turn with the conversation agent. */
    public static JSONObject converse(String baseUrl, String token, String text, String agentId, String language, String conversationId)
            throws Failure {
        return converse(new Session(baseUrl, token), text, agentId, language, conversationId);
    }

    /** As above, on a session: a 401 is retried once with a fresh token before it counts as signed out. */
    public static JSONObject converse(Session session, String text, String agentId, String language, String conversationId) throws Failure {
        try {
            JSONObject body = new JSONObject();
            body.put("text", text);
            if (agentId != null && !agentId.isEmpty()) body.put("agent_id", agentId);
            if (language != null && !language.isEmpty()) body.put("language", language);
            if (conversationId != null && !conversationId.isEmpty()) body.put("conversation_id", conversationId);
            Response response = authorized(session, (token) -> {
                Response answer = request("POST", session.baseUrl + "/api/conversation/process", "application/json", body.toString(), token, 8_000);
                if (answer.status == 401) throw new AuthRetry.Unauthorized();
                return answer;
            });
            if (response.status != 200) throw new Failure("Home Assistant answered " + response.status, false);
            return new JSONObject(response.body);
        } catch (Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new Failure("Home Assistant sent something unexpected", false);
        }
    }
}
