package dev.mosaichome.hawidgets;

/**
 * What a widget says after a refresh that failed. Only a real sign-out (Home Assistant answered 401 twice with a
 * fresh token between, see `AuthRetry`) asks to sign in again; anything else keeps the last content with a muted
 * "Updated 14:46", or says what went wrong when there is nothing to keep yet. Pure Java (no Android classes).
 */
final class FailureNotice {

    final String text;
    /** A problem to act on (warning colour), rather than how old the content is (muted). */
    final boolean warns;

    private FailureNotice(String text, boolean warns) {
        this.text = text;
        this.warns = warns;
    }

    static final String SIGN_IN_AGAIN = "Open the app to sign in again";

    /**
     * @param signedOut the failure was a real sign-out
     * @param hasView a view from an earlier refresh is kept
     * @param updatedAt that view's time as the phone shows clock times ("14:46"), or empty when unknown
     * @param message what went wrong, for a widget with nothing to keep
     */
    static FailureNotice of(boolean signedOut, boolean hasView, String updatedAt, String message) {
        if (signedOut) return new FailureNotice(SIGN_IN_AGAIN, true);
        if (hasView) return new FailureNotice(updatedAt == null || updatedAt.isEmpty() ? "Not updated" : "Updated " + updatedAt, false);
        return new FailureNotice(message == null || message.isEmpty() ? "Can't reach Home Assistant" : message, true);
    }
}
