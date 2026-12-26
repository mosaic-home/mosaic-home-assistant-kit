package dev.mosaichome.hawidgets;

/**
 * The question asked before a tap that changes something, when "ask before acting" is on. Every entity and widget is
 * treated alike. The words are those of `confirm.ts` in ha-widgets; both are checked against the same cases.
 */
final class Confirm {

    private Confirm() {}

    /** Whether an action of this kind changes something: a service call, or a question the assistant may act on. */
    static boolean needs(String kind) {
        return "service".equals(kind) || "assist".equals(kind);
    }

    /**
     * {question, button} for an action that {@link #needs} asking: `name` is what it acts on, `label` a button's own
     * word (empty for none), `text` what the assistant is asked.
     */
    static String[] question(String kind, String domain, String service, String text, String name, String label) {
        if ("assist".equals(kind)) return new String[] {"Ask Assist: \"" + text + "\"?", "Ask"};
        String verb = label.isEmpty() ? verb(domain, service) : label;
        return new String[] {name.isEmpty() ? verb + "?" : verb + " " + name + "?", verb};
    }

    private static String verb(String domain, String service) {
        switch (service) {
            case "turn_on":
                if ("scene".equals(domain)) return "Activate";
                return "script".equals(domain) ? "Run" : "Turn on";
            case "turn_off":
                return "Turn off";
            case "toggle":
                return "Switch";
            case "open_cover":
            case "open_valve":
            case "open":
                return "Open";
            case "close_cover":
            case "close_valve":
            case "close":
                return "Close";
            case "media_play":
                return "Play";
            case "media_pause":
                return "Pause";
            case "media_play_pause":
                return "Play or pause";
            case "press":
                return "Press";
            case "trigger":
                return "Run";
            default:
                String words = service.replace('_', ' ');
                return words.isEmpty() ? words : Character.toUpperCase(words.charAt(0)) + words.substring(1);
        }
    }
}
