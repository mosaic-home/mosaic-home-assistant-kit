package dev.mosaichome.hawidgets;

/**
 * When to refresh after a tap on a widget: at once, then 2 s and 10 s later for devices that report
 * their new state late. A new tap starts a new burst and the earlier one's remaining refreshes are
 * dropped (the new burst covers them). The first two run while the tap's broadcast is held open; the late
 * one is background work, because Android gives a tap's broadcast 10 s before it reports the app as not
 * responding. Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class TapBurst {

    static final long[] DELAYS_MS = {0, 2_000};

    /** The late refresh, after the tap. */
    static final long LATE_MS = 10_000;

    /** The longest a tap's broadcast is held, whatever its work (a slow server, an assistant's answer) still does. */
    static final long HOLD_MS = 8_000;

    private int generation;

    /** A planned refresh: when, and which burst it belongs to. */
    static final class Step {
        final long at;
        final int generation;

        Step(long at, int generation) {
            this.at = at;
            this.generation = generation;
        }
    }

    /** Starts a burst for a tap at `now` (epoch ms): its refreshes, in order. */
    synchronized Step[] tap(long now) {
        generation++;
        Step[] steps = new Step[DELAYS_MS.length];
        for (int i = 0; i < steps.length; i++) steps[i] = new Step(now + DELAYS_MS[i], generation);
        return steps;
    }

    /** Whether a planned refresh should still run: only the latest burst's do. */
    synchronized boolean isCurrent(Step step) {
        return step.generation == generation;
    }

    /** Whether this is the burst's last refresh (its work can finish after it). */
    static boolean isLast(Step[] steps, Step step) {
        return steps.length > 0 && steps[steps.length - 1] == step;
    }
}
