package dev.mosaichome.hawidgets;

/**
 * The "live while the screen is on" mode's rule: when its service runs and when it holds a connection to
 * Home Assistant. Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class LiveMode {

    private LiveMode() {}

    enum State {
        /** No service: the mode is off, nobody is signed in, or no placed widget listens to anything. */
        OFF,
        /**
         * The service stays, without a connection or any work, only so it hears the screen come back on: an app
         * in the background may not start a foreground service again by itself on Android 12 and later.
         */
        IDLE,
        /** The service holds one WebSocket to Home Assistant and redraws widgets as their entities change. */
        LIVE,
    }

    static State decide(boolean enabled, boolean signedIn, int listeningWidgets, boolean screenOn) {
        if (!enabled || !signedIn || listeningWidgets <= 0) return State.OFF;
        return screenOn ? State.LIVE : State.IDLE;
    }
}
