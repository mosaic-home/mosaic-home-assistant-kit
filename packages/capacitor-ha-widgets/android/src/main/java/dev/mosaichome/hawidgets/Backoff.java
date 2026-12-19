package dev.mosaichome.hawidgets;

/**
 * How long to wait before reconnecting to Home Assistant: 1 s, doubling each failure up to a minute,
 * spread by ±20 % so several phones don't retry in step. A connection that got through resets it.
 * Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class Backoff {

    static final long BASE_MS = 1_000;
    static final long MAX_MS = 60_000;

    private int failures;

    /** The wait before the next attempt, for a random number in [0, 1); counts one more failure. */
    synchronized long next(double random) {
        long plain = failures >= 6 ? MAX_MS : Math.min(MAX_MS, BASE_MS << failures);
        failures++;
        double spread = 0.8 + 0.4 * Math.max(0, Math.min(random, 1));
        return Math.round(plain * spread);
    }

    synchronized int failures() {
        return failures;
    }

    synchronized void reset() {
        failures = 0;
    }
}
