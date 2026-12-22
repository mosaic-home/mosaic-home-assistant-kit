package dev.mosaichome.hawidgets;

/**
 * When a widget's content counts as out of date: older than its refresh schedule allows. Background refreshes may
 * run late (Android defers them), so a widget drawn from an old view says when it was last updated instead of
 * showing it as current. Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class Staleness {

    private Staleness() {}

    /** How far past its interval a refresh may be before the content counts as old. */
    static final long GRACE_MS = 10L * 60_000;

    /** With no schedule ("Never") or live updates, the content counts as old after this. */
    static final long UNSCHEDULED_MS = 30L * 60_000;

    /**
     * How old content may be: the chosen interval plus 10 minutes, or 30 minutes when background refreshes are off
     * (interval 0, "Never") or the widgets are kept up to date live.
     */
    static long limitMs(int intervalMinutes, boolean liveOn) {
        if (intervalMinutes <= 0 || liveOn) return UNSCHEDULED_MS;
        return intervalMinutes * 60_000L + GRACE_MS;
    }

    /**
     * Whether a view drawn at `viewTime` (epoch ms, 0 for none) is out of date at `now`. While the live connection is up
     * every change is delivered, so what was drawn is current however long ago it was.
     */
    static boolean isStale(long now, long viewTime, int intervalMinutes, boolean liveOn, boolean liveConnected) {
        if (viewTime <= 0 || liveConnected) return false;
        return now - viewTime > limitMs(intervalMinutes, liveOn);
    }

    /** When a view drawn at `viewTime` becomes stale (epoch ms): the first moment `isStale` is true. */
    static long staleAt(long viewTime, int intervalMinutes, boolean liveOn) {
        return viewTime + limitMs(intervalMinutes, liveOn) + 1;
    }
}
