package dev.mosaichome.ha;

/** Checks the rules for reading a `render_template` answer on the WebSocket. Run by tools/java-check.ts. */
public final class TemplateReplyCheck {

    private static int failed;
    private static int checks;

    private static void expect(String name, TemplateReply got, TemplateReply.Kind kind, String text) {
        checks++;
        boolean ok = got.kind == kind && (text == null ? got.text == null : text.equals(got.text));
        if (!ok) {
            failed++;
            System.out.println("FAIL " + name + ": got " + got.kind + " " + got.text + ", want " + kind + " " + text);
        }
    }

    public static void main(String[] args) {
        // The subscription's acknowledgement, then the rendered result.
        expect("ack", TemplateReply.of(1, 1, "result", true, null, null, null, null, null), TemplateReply.Kind.WAIT, null);
        expect("rendered JSON", TemplateReply.of(1, 1, "event", false, null, null, null, null, "{\"a\":2}"), TemplateReply.Kind.TEXT, "{\"a\":2}");
        expect("rendered nothing", TemplateReply.of(1, 1, "event", false, null, null, null, null, null), TemplateReply.Kind.TEXT, "");
        // Another id or another kind of message: not this answer.
        expect("other id", TemplateReply.of(2, 1, "event", false, null, null, null, null, "x"), TemplateReply.Kind.WAIT, null);
        expect("pong", TemplateReply.of(1, 1, "pong", false, null, null, null, null, null), TemplateReply.Kind.WAIT, null);
        // Errors: from the template, or the command refused.
        expect("template error", TemplateReply.of(1, 1, "event", false, null, null, "UndefinedError: 'x' is undefined", "ERROR", null),
                TemplateReply.Kind.ERROR, "UndefinedError: 'x' is undefined");
        expect("error without level", TemplateReply.of(1, 1, "event", false, null, null, "ZeroDivisionError", null, null),
                TemplateReply.Kind.ERROR, "ZeroDivisionError");
        expect("warning waits", TemplateReply.of(1, 1, "event", false, null, null, "'None' has no attribute 'state'", "WARNING", null),
                TemplateReply.Kind.WAIT, null);
        expect("command failed", TemplateReply.of(1, 1, "result", false, "template_error", "Bad template", null, null, null),
                TemplateReply.Kind.ERROR, "Bad template");
        expect("command failed, no message", TemplateReply.of(1, 1, "result", false, "template_error", "", null, null, null),
                TemplateReply.Kind.ERROR, "Template error");
        // Home Assistant failing the request itself, as a real server answered while degraded.
        expect("server failed", TemplateReply.of(1, 1, "result", false, "unknown_error", "Invalid JSON in response", null, null, null),
                TemplateReply.Kind.FAILED, "Invalid JSON in response");
        expect("server failed, no code", TemplateReply.of(1, 1, "result", false, null, "", null, null, null),
                TemplateReply.Kind.FAILED, "Template error");
        expect("refused", TemplateReply.of(1, 1, "result", false, "unauthorized", "Unauthorized", null, null, null),
                TemplateReply.Kind.UNAUTHORIZED, null);
        System.out.println("TemplateReply: " + checks + " checks, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
