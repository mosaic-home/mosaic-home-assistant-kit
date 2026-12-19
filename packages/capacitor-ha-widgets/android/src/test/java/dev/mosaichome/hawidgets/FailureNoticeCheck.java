package dev.mosaichome.hawidgets;

import java.util.ArrayList;
import java.util.List;

/**
 * Checks for {@link FailureNotice}: after a failed refresh, only a real sign-out asks to sign in again; other
 * failures keep the content with a muted "Updated hh:mm". Plain program, run by {@code npm run test:java}.
 */
public final class FailureNoticeCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    public static void main(String[] args) {
        FailureNotice n = FailureNotice.of(true, true, "14:46", "Open the app to sign in again");
        check("a real sign-out asks to sign in again, as a warning", n.text.equals(FailureNotice.SIGN_IN_AGAIN) && n.warns);

        n = FailureNotice.of(false, true, "14:46", "Can't reach Home Assistant");
        check("unreachable with content: muted Updated time", n.text.equals("Updated 14:46") && !n.warns);

        n = FailureNotice.of(false, true, "2:46 PM", "Home Assistant answered 503");
        check("a 5xx with content: muted Updated time in the phone's clock format", n.text.equals("Updated 2:46 PM") && !n.warns);

        n = FailureNotice.of(false, true, "", "Home Assistant took too long");
        check("no time known: still muted, never a sign-in request", n.text.equals("Not updated") && !n.warns);

        n = FailureNotice.of(false, false, "", "Can't reach Home Assistant");
        check("nothing to keep: says what went wrong", n.text.equals("Can't reach Home Assistant") && n.warns);

        n = FailureNotice.of(false, false, "", null);
        check("nothing to keep, no message: a plain reason", n.text.equals("Can't reach Home Assistant"));

        for (String message : new String[] {"Can't reach Home Assistant", "Home Assistant took too long", "Home Assistant answered 500", "Couldn't update"}) {
            check("'" + message + "' never becomes sign in again", !FailureNotice.of(false, true, "09:00", message).text.contains("sign in"));
        }

        System.out.println("FailureNotice: " + checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }
}
