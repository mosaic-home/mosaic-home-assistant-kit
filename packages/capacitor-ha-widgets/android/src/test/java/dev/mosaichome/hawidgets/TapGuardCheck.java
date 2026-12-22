package dev.mosaichome.hawidgets;

import java.util.ArrayList;
import java.util.List;

/**
 * Checks for {@link TapGuard}: a tap acts only while every entity still has the state the widget showed, and never on an
 * entity that is offline or whose state could not be read. Plain program, run by {@code npm run test:java}.
 */
public final class TapGuardCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    private static TapGuard.Verdict verdict(String[] expected, String... live) {
        return TapGuard.check(expected, live);
    }

    public static void main(String[] args) {
        check("a widget that showed off acts while the entity is off", verdict(new String[] {"off"}, "off") == TapGuard.Verdict.ACT);
        check("a widget that showed off does not act on an entity that is on now", verdict(new String[] {"off"}, "on") == TapGuard.Verdict.CHANGED);
        check("a widget that showed on does not act on an entity that is off now", verdict(new String[] {"on"}, "off") == TapGuard.Verdict.CHANGED);
        check("an entity that became unavailable is never acted on", verdict(new String[] {"off"}, "unavailable") == TapGuard.Verdict.OFFLINE);
        check("an entity that became unknown is never acted on", verdict(new String[] {"on"}, "unknown") == TapGuard.Verdict.OFFLINE);
        check("offline wins even when the widget showed the same word", verdict(new String[] {"unavailable"}, "unavailable") == TapGuard.Verdict.OFFLINE);
        check("a state that could not be read does not act", verdict(new String[] {"off"}, (String) null) == TapGuard.Verdict.UNREADABLE);

        check("a list switch acts when every entity is as shown", verdict(new String[] {"on", "off", "on"}, "on", "off", "on") == TapGuard.Verdict.ACT);
        check("a list switch does not act when one entity changed", verdict(new String[] {"on", "off", "on"}, "on", "on", "on") == TapGuard.Verdict.CHANGED);
        check("a list switch does not act when one entity is offline", verdict(new String[] {"on", "off"}, "on", "unavailable") == TapGuard.Verdict.OFFLINE);
        check("a list switch does not act when one state could not be read", verdict(new String[] {"on", "off"}, "on", null) == TapGuard.Verdict.UNREADABLE);
        check("mismatched lengths do not act", verdict(new String[] {"on", "off"}, "on") == TapGuard.Verdict.UNREADABLE);

        check("unavailable and unknown are offline", TapGuard.offline("unavailable") && TapGuard.offline("unknown"));
        check("other states are not offline", !TapGuard.offline("off") && !TapGuard.offline("on") && !TapGuard.offline("") && !TapGuard.offline(null));

        System.out.println("TapGuard: " + checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }
}
