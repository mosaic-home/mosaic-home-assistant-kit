package dev.mosaichome.hawidgets;

import java.util.ArrayList;
import java.util.List;

/**
 * Checks for {@link Staleness} (when content counts as out of date) and that a stale widget is labelled as a failed
 * refresh is: a muted "Updated hh:mm" ({@link FailureNotice}). Plain program, run by {@code npm run test:java}.
 */
public final class StalenessCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    private static final long MIN = 60_000L;

    public static void main(String[] args) {
        long at = 1_000_000_000L;

        check("the limit is the interval plus 10 minutes", Staleness.limitMs(15, false) == 25 * MIN && Staleness.limitMs(60, false) == 70 * MIN);
        check("Never has a limit of 30 minutes", Staleness.limitMs(0, false) == 30 * MIN);
        check("live mode has a limit of 30 minutes whatever the interval", Staleness.limitMs(15, true) == 30 * MIN && Staleness.limitMs(0, true) == 30 * MIN);

        check("newly drawn content is current", !Staleness.isStale(at, at, 15, false, false));
        check("content at exactly the limit is still current", !Staleness.isStale(at + 25 * MIN, at, 15, false, false));
        check("content one millisecond past the limit is stale", Staleness.isStale(at + 25 * MIN + 1, at, 15, false, false));
        check("a longer interval waits longer", !Staleness.isStale(at + 60 * MIN, at, 60, false, false) && Staleness.isStale(at + 71 * MIN, at, 60, false, false));
        check("Never: stale after 30 minutes", !Staleness.isStale(at + 30 * MIN, at, 0, false, false) && Staleness.isStale(at + 31 * MIN, at, 0, false, false));
        check("live mode switched on but not connected: stale after 30 minutes", Staleness.isStale(at + 31 * MIN, at, 15, true, false));
        check("while the live connection is up, old content is current", !Staleness.isStale(at + 600 * MIN, at, 15, true, true));
        check("nothing drawn yet is not stale", !Staleness.isStale(at + 600 * MIN, 0, 15, false, false));

        long when = Staleness.staleAt(at, 15, false);
        check("staleAt is the first moment it is stale", !Staleness.isStale(when - 1, at, 15, false, false) && Staleness.isStale(when, at, 15, false, false));
        long never = Staleness.staleAt(at, 0, false);
        check("staleAt follows the 30 minute limit for Never", !Staleness.isStale(never - 1, at, 0, false, false) && Staleness.isStale(never, at, 0, false, false));

        FailureNotice label = FailureNotice.of(false, true, "14:46", null);
        check("a stale widget says when it was last updated, muted", label.text.equals("Updated 14:46") && !label.warns);

        System.out.println("Staleness: " + checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }
}
