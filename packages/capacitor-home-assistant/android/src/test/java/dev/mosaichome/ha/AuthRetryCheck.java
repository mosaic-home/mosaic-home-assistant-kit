package dev.mosaichome.ha;

import java.net.SocketTimeoutException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.List;

/**
 * Checks for {@link AuthRetry}: a widget is told to sign in again only when Home Assistant answered 401 twice
 * with a fresh token asked for in between (or refused the refresh token). Network failures, timeouts and 5xx
 * answers never count. Plain program, run by {@code npm run test:java}.
 */
public final class AuthRetryCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    /** What one simulated request answers: an HTTP status, or a thrown failure. */
    private static final int TIMEOUT = -1;
    private static final int UNREACHABLE = -2;

    /** A server answering the given outcomes in order, recording which token each request carried. */
    private static final class Server implements AuthRetry.Call<String> {
        final Deque<Integer> answers;
        final List<String> tokens = new ArrayList<>();

        Server(Integer... answers) {
            this.answers = new ArrayDeque<>(Arrays.asList(answers));
        }

        @Override
        public String run(String token) throws Exception {
            tokens.add(token);
            int answer = answers.isEmpty() ? 200 : answers.removeFirst();
            if (answer == TIMEOUT) throw new SocketTimeoutException("slow");
            if (answer == UNREACHABLE) throw new java.net.ConnectException("no route");
            if (answer == 401) throw new AuthRetry.Unauthorized();
            if (answer >= 400) throw new IllegalStateException("answered " + answer);
            return "ok:" + token;
        }
    }

    /** Tokens that refresh by counting up, or whose refresh fails as asked. */
    private static final class Tokens implements AuthRetry.Tokens {
        int refreshes = 0;
        /** 0: refresh works; 1: Home Assistant refuses it (invalid_grant); 2: refresh can't reach Home Assistant. */
        final int refresh;

        Tokens(int refresh) {
            this.refresh = refresh;
        }

        @Override
        public String token(boolean fresh) throws Exception {
            if (!fresh) return "t" + refreshes;
            if (refresh == 1) throw new AuthRetry.SignedOut();
            if (refresh == 2) throw new java.net.ConnectException("no route");
            refreshes++;
            return "t" + refreshes;
        }
    }

    /** "ok:…", "signed-out" or "failed" for a run. */
    private static String outcome(Tokens tokens, Server server) {
        try {
            return AuthRetry.run(tokens, server);
        } catch (AuthRetry.SignedOut e) {
            return "signed-out";
        } catch (Exception e) {
            return "failed";
        }
    }

    public static void main(String[] args) {
        Tokens tokens = new Tokens(0);
        Server server = new Server(200);
        check("a good answer passes through with the current token", outcome(tokens, server).equals("ok:t0") && tokens.refreshes == 0);

        tokens = new Tokens(0);
        server = new Server(401, 200);
        check("one 401 refreshes the token and retries with the fresh one", outcome(tokens, server).equals("ok:t1") && server.tokens.equals(Arrays.asList("t0", "t1")));

        tokens = new Tokens(0);
        server = new Server(401, 401);
        check("401, refresh, 401 is signed out", outcome(tokens, server).equals("signed-out") && tokens.refreshes == 1 && server.tokens.size() == 2);

        tokens = new Tokens(1);
        server = new Server(401);
        check("401 and a refused refresh is signed out", outcome(tokens, server).equals("signed-out"));

        tokens = new Tokens(2);
        server = new Server(401);
        check("401 and an unreachable refresh is a plain failure", outcome(tokens, server).equals("failed"));

        for (int answer : new int[] {500, 502, 503, 504, 403, 404}) {
            tokens = new Tokens(0);
            server = new Server(answer);
            check(answer + " is a plain failure, no refresh", outcome(tokens, server).equals("failed") && tokens.refreshes == 0);
        }

        tokens = new Tokens(0);
        server = new Server(TIMEOUT);
        check("a timeout is a plain failure", outcome(tokens, server).equals("failed") && tokens.refreshes == 0);

        tokens = new Tokens(0);
        server = new Server(UNREACHABLE);
        check("an unreachable server is a plain failure", outcome(tokens, server).equals("failed"));

        tokens = new Tokens(0);
        server = new Server(401, 503);
        check("401 then 503 after the refresh is a plain failure", outcome(tokens, server).equals("failed"));

        tokens = new Tokens(0);
        server = new Server(401, TIMEOUT);
        check("401 then a timeout after the refresh is a plain failure", outcome(tokens, server).equals("failed"));

        check("invalid_grant 400 is a refused refresh", AuthRetry.refreshRejected(400, "{\"error\":\"invalid_grant\",\"error_description\":\"Invalid refresh token\"}"));
        check("invalid_grant 401 with spaces is a refused refresh", AuthRetry.refreshRejected(401, " { \"error\" : \"invalid_grant\" } "));
        check("a 403 from something in between is not", !AuthRetry.refreshRejected(403, "{\"error\":\"invalid_grant\"}"));
        check("a 400 page without the OAuth error is not", !AuthRetry.refreshRejected(400, "<html>Bad Request</html>"));
        check("another OAuth error is not", !AuthRetry.refreshRejected(400, "{\"error\":\"invalid_request\"}"));
        check("a 502 is not", !AuthRetry.refreshRejected(502, "{\"error\":\"invalid_grant\"}"));
        check("an empty body is not", !AuthRetry.refreshRejected(400, null));

        System.out.println("AuthRetry: " + checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }
}
