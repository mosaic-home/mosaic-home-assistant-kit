package dev.mosaichome.ha;

/**
 * What one WebSocket message means for a `render_template` subscription waiting for its first result: keep
 * waiting, the rendered text, the template's error, or a refused token. The caller reads the message's fields;
 * this class holds only the rules, so it runs on a plain JVM. Home Assistant sends `result` (success, or an error
 * with a code), then events: `{"result": …}` when rendered, `{"error": …, "level": "ERROR"}` when the template
 * fails, and `level` "WARNING" for something it renders anyway (an undefined name, say).
 */
public final class TemplateReply {

    /** What the message means. */
    public enum Kind {
        /** Not the answer yet (another id, the subscription's acknowledgement, a warning). */
        WAIT,
        /** {@link #text} is the rendered template. */
        TEXT,
        /** {@link #text} is Home Assistant's error for this template. */
        ERROR,
        /** {@link #text} is Home Assistant's error for the request itself, not for the template: worth trying again. */
        FAILED,
        /** Home Assistant refused the token. */
        UNAUTHORIZED,
    }

    public final Kind kind;
    public final String text;

    private TemplateReply(Kind kind, String text) {
        this.kind = kind;
        this.text = text;
    }

    private static final TemplateReply WAIT = new TemplateReply(Kind.WAIT, null);

    /**
     * One message's fields: its `id` against the subscription's, its `type`; for a `result`, `success` and the
     * error's `code` and `message`; for an `event`, the event's `error` and `level`, or its `result` as text (null
     * when absent). Rendered JSON or numbers arrive parsed; their text form is the same template output.
     */
    public static TemplateReply of(int id, int wanted, String type, boolean success, String errorCode, String errorMessage,
            String eventError, String eventLevel, String result) {
        if (id != wanted) return WAIT;
        if ("result".equals(type)) {
            if (success) return WAIT;
            if ("unauthorized".equals(errorCode)) return new TemplateReply(Kind.UNAUTHORIZED, null);
            String text = errorMessage == null || errorMessage.isEmpty() ? "Template error" : errorMessage;
            // Only "template_error" is about the template; any other code is Home Assistant failing the request.
            return new TemplateReply("template_error".equals(errorCode) ? Kind.ERROR : Kind.FAILED, text);
        }
        if (!"event".equals(type)) return WAIT;
        if (eventError != null) {
            if ("WARNING".equals(eventLevel)) return WAIT;
            return new TemplateReply(Kind.ERROR, eventError);
        }
        return new TemplateReply(Kind.TEXT, result == null ? "" : result);
    }
}
