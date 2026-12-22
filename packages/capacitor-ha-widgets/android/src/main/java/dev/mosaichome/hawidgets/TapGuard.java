package dev.mosaichome.hawidgets;

/**
 * Whether a tap may act. A switch's service is chosen from the state the widget showed ("turn off" because it showed
 * on), and the widget may be older than that: the phone asks Home Assistant for each entity's state first, and acts only
 * while it is still the one that was shown. Anything else (the state changed, the entity is offline, the answer could not
 * be read) acts on nothing: the widget redraws from Home Assistant instead, so the person sees what is true and taps
 * again knowingly. Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class TapGuard {

    private TapGuard() {}

    /** What to do with a tap. */
    enum Verdict {
        /** Every entity is as the widget showed it: make the call. */
        ACT,
        /** An entity has another state than the widget showed. */
        CHANGED,
        /** An entity is unavailable or unknown. */
        OFFLINE,
        /** An entity's state could not be read (no connection, or it no longer exists). */
        UNREADABLE
    }

    /** Home Assistant's words for an entity that cannot be reached. */
    static boolean offline(String state) {
        return "unavailable".equals(state) || "unknown".equals(state);
    }

    /**
     * @param expected the states the widget showed
     * @param live the same entities' states from Home Assistant now, null for one that could not be read
     */
    static Verdict check(String[] expected, String[] live) {
        if (expected.length != live.length) return Verdict.UNREADABLE;
        for (int i = 0; i < expected.length; i++) {
            if (live[i] == null) return Verdict.UNREADABLE;
            if (offline(live[i])) return Verdict.OFFLINE;
            if (!live[i].equals(expected[i])) return Verdict.CHANGED;
        }
        return Verdict.ACT;
    }
}
