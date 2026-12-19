package dev.mosaichome.hawidgets;

/**
 * How a widget uses the room it has, in dp: the size class, how large the big text is and how many
 * buttons and rows fit. The same rules as `sizing.ts` in `@mosaic-home/ha-widgets`, which the app's
 * previews draw with: change both together. Both are checked against `ha-widgets/test/sizing-cases.txt`
 * (`npm run test:java` runs this side). Plain Java, no Android classes, so the check runs on a JDK.
 */
final class Sizing {

    private Sizing() {}

    /**
     * SMALL: one cell, about square; TALL: one narrow column taller than wide (a tablet's cell, a 1×2);
     * WIDE: one line (a row in landscape); SHORT: one row, two lines (also a wide tablet row: the
     * buttons sit beside the state); MEDIUM: two rows; LARGE: wide and tall.
     */
    enum SizeClass { SMALL, TALL, WIDE, SHORT, MEDIUM, LARGE }

    /** Buttons and other tap targets: 48 dp at least. */
    static final double BUTTON = 48;
    /** The narrowest a button of a full row may get before one is left out (a tap target stays 48 dp). */
    static final double BUTTON_MIN = 48;
    static final double GAP = 6;
    /** The switch: a 52 × 32 track in a 48 dp tall target. */
    static final double TOGGLE = 52;
    /** The icon's container in a header. */
    static final double HEADER = 40;
    /** The height of a tap target (a header with the switch is this tall). */
    static final double TARGET = 48;
    /** The thin bar under a row of the state and its buttons: 4 dp and its 4 dp gap. */
    static final double BAR_THIN = 8;
    static final double ROW = 48;
    private static final double MORE = 20;
    private static final double TITLE_LINE = 19;
    private static final double TITLE_CHAR = 8.2;
    private static final double STACKED_CHAR = 8.8;

    /** A tall cell's parts, top to bottom: the icon, the name on two lines, the switch. */
    static final double TALL_ICON = 40;
    static final double TALL_NAME = 2 * 17;
    static final double TALL_TOGGLE = 32;

    /** The sizes the big text comes in, largest first: it takes the largest step that fits. */
    static final int[] VALUE_STEPS = {57, 45, 36, 28, 24, 20, 18, 16, 14, 13, 12, 11, 10, 9};

    static SizeClass classOf(double widthDp, double heightDp) {
        if (heightDp < 88) return widthDp < 110 ? SizeClass.SMALL : SizeClass.WIDE;
        if (widthDp < 110) return heightDp < 120 ? SizeClass.SMALL : SizeClass.TALL;
        if (heightDp < 130 || (heightDp < 200 && widthDp >= 250)) return SizeClass.SHORT;
        if (widthDp >= 250 || heightDp >= 300) return SizeClass.LARGE;
        return SizeClass.MEDIUM;
    }

    /** The padding inside the card. */
    static double padding(SizeClass size) {
        return size == SizeClass.SMALL ? 6 : size == SizeClass.TALL ? 10 : 12;
    }

    /** Width of the unit beside the big text (14 dp text and its gap). */
    static double unitWidth(String unit) {
        return unit.isEmpty() ? 0 : 4 + unit.length() * 8;
    }

    /** A text's width in em in the big text's face (light Roboto), estimated per character with room to spare. */
    static double textEm(String text) {
        double em = 0;
        for (int i = 0; i < text.length(); ) {
            int c = text.codePointAt(i);
            i += Character.charCount(c);
            if ("mwMW%@".indexOf(c) >= 0) em += 0.86;
            else if (" .,:;'!|il1Ijtf()".indexOf(c) >= 0) em += 0.32;
            else if (c >= 'A' && c <= 'Z') em += 0.68;
            else em += 0.57;
        }
        return Math.max(em, 0.57);
    }

    /** The big text's size: the largest step that fits `roomW` × `roomH`, up to `max`, never under `min`. */
    static int valueSize(String text, String unit, double roomW, double roomH, double max, double min) {
        double byWidth = (roomW - unitWidth(unit)) / textEm(text);
        double byHeight = roomH / 1.2;
        double cap = Math.min(max, Math.min(byWidth, byHeight));
        for (int step : VALUE_STEPS) {
            if (step <= cap) return step >= min ? step : (int) Math.floor(min);
        }
        return (int) Math.floor(min);
    }

    static int valueSize(String text, String unit, double roomW, double roomH, double max) {
        return valueSize(text, unit, roomW, roomH, max, 13);
    }

    /** Buttons shown from `count`: all that fit; never just one of a set (a lone "dimmer" reads as a mistake). */
    static int buttonsFit(int count, double room, double button) {
        int fit = Math.max(0, (int) Math.floor((room + GAP) / (button + GAP)));
        if (fit >= count) return count;
        return count >= 2 && fit < 2 ? 0 : fit;
    }

    static int buttonsFit(int count, double room) {
        return buttonsFit(count, room, BUTTON);
    }

    /** A card's header: beside the badge, or in narrow cards of two rows under it; long names get two lines in cards. */
    static final class Header {
        final boolean stacked;
        final int lines;
        final double height;

        Header(boolean stacked, int lines, double height) {
            this.stacked = stacked;
            this.lines = lines;
            this.height = height;
        }
    }

    static Header header(double widthDp, double heightDp, String title, boolean subtitle, boolean toggle) {
        return header(widthDp, heightDp, title, subtitle, toggle, 2);
    }

    static Header header(double widthDp, double heightDp, String title, boolean subtitle, boolean toggle, int maxLines) {
        SizeClass size = classOf(widthDp, heightDp);
        double innerW = widthDp - 2 * padding(size);
        if (size != SizeClass.MEDIUM && size != SizeClass.LARGE) return new Header(false, 1, HEADER);
        double top = toggle ? TARGET : HEADER;
        if (innerW < 180) {
            int lines = Math.min(maxLines, title.length() * STACKED_CHAR > innerW ? 2 : 1);
            return new Header(true, lines, top + GAP + lines * TITLE_LINE + (subtitle ? 16 : 0));
        }
        int lines = Math.min(maxLines, besideLines(widthDp, heightDp, title, toggle));
        return new Header(false, lines, Math.max(top, lines * TITLE_LINE + (subtitle ? 16 : 0)));
    }

    /** Lines a name beside the badge may take: two in cards of two rows when one would cut it, else one. */
    static int besideLines(double widthDp, double heightDp, String title, boolean toggle) {
        SizeClass size = classOf(widthDp, heightDp);
        if (size != SizeClass.MEDIUM && size != SizeClass.LARGE) return 1;
        double room = widthDp - 2 * padding(size) - HEADER - 10 - (toggle ? TOGGLE + 8 : 0);
        return title.length() * TITLE_CHAR > room ? 2 : 1;
    }

    static Header header(double widthDp, double heightDp, String title, boolean subtitle) {
        return header(widthDp, heightDp, title, subtitle, false);
    }

    /** What a card shows, for {@link #tile}. */
    static final class Parts {
        String title = "";
        boolean subtitle;
        String value = "";
        String unit = "";
        boolean detail;
        /** Lines under the detail line (a Template widget's second and third line). */
        int extra;
        boolean progress;
        int controls;
        boolean toggle;
    }

    /** The big text's size in dp, how many buttons show, how many lines the big text may take and whether the switch shows. */
    static final class Tile {
        final int value;
        final int controls;
        final int lines;
        final boolean toggle;
        /** The state and the buttons share one row (the buttons at its end) instead of the buttons under the state. */
        final boolean inline;
        /** Lines the name takes in a card's header. */
        final int head;
        /** A thin bar under a one-row cell's row. */
        final boolean bar;
        /** How many of the lines under the detail line show. */
        final int extra;

        Tile(int value, int controls, int lines, boolean toggle) {
            this(value, controls, lines, toggle, false, 1, false);
        }

        Tile(int value, int controls, int lines, boolean toggle, boolean inline, int head, boolean bar) {
            this(value, controls, lines, toggle, inline, head, bar, 0);
        }

        Tile(int value, int controls, int lines, boolean toggle, boolean inline, int head, boolean bar, int extra) {
            this.value = value;
            this.controls = controls;
            this.lines = lines;
            this.toggle = toggle;
            this.inline = inline;
            this.head = head;
            this.bar = bar;
            this.extra = extra;
        }
    }

    private static String longest(String[] words) {
        String best = "";
        for (String word : words) if (textEm(word) > textEm(best)) best = word;
        return best;
    }

    /** Whether a tall cell of `innerH` has room for its switch under the name and still a readable state. */
    static boolean tallToggle(double innerH) {
        return innerH >= TALL_ICON + GAP + 18 + TALL_NAME + GAP + TALL_TOGGLE;
    }

    /**
     * A card with a header, the big text (with the switch beside it), a detail line, a bar and
     * buttons. SHORT: the header, then the big text with the switch and the buttons at its end.
     */
    static Tile tile(double widthDp, double heightDp, Parts parts) {
        SizeClass size = classOf(widthDp, heightDp);
        double pad = padding(size);
        double innerW = widthDp - 2 * pad;
        double innerH = heightDp - 2 * pad;
        double toggle = parts.toggle ? TOGGLE + GAP : 0;
        String[] words = parts.value.split(" ", -1);
        if (size == SizeClass.SMALL) {
            int lines = words.length > 1 && valueSize(parts.value, parts.unit, innerW, 24, 18, 9) < 13 ? 2 : 1;
            // Two lines of text leave the name one line.
            return new Tile(lines > 1 ? valueSize(longest(words), "", innerW, 16, 14, 9) : valueSize(parts.value, parts.unit, innerW, 24, 18, 9), 0, lines, false);
        }
        if (size == SizeClass.TALL) {
            boolean showToggle = parts.toggle && tallToggle(innerH);
            double roomH = innerH - TALL_ICON - GAP - TALL_NAME - (showToggle ? TALL_TOGGLE + GAP : 0);
            // The state and its unit share one line ("15.6 °C"), so they are measured together.
            int one = valueSize(parts.unit.isEmpty() ? parts.value : parts.value + " " + parts.unit, "", innerW, roomH, 28, 11);
            if (one < 16 && words.length > 1 && parts.unit.isEmpty()) {
                int two = valueSize(longest(words), "", innerW, roomH / 2, 20, 11);
                if (two > one) return new Tile(two, 0, 2, showToggle);
            }
            return new Tile(one, 0, 1, showToggle);
        }
        if (size == SizeClass.WIDE) return new Tile(16, buttonsFit(parts.controls, innerW - 40 - 64 - toggle), 1, parts.toggle);
        if (size == SizeClass.SHORT) {
            int fit = buttonsFit(parts.controls, innerW - toggle - 64);
            // The state comes first: buttons that would shrink it below 18 dp stay off (a tap still opens the app).
            int controls = fit > 0 && valueSize(parts.value, parts.unit, innerW - toggle - fit * (BUTTON + GAP), innerH - HEADER - 4, 28) < 18 ? 0 : fit;
            // The bar goes under the row when the cell has the height (the header is 34, the row 48).
            boolean bar = parts.progress && innerH - 34 - GAP - BUTTON - BAR_THIN >= 0;
            return new Tile(valueSize(parts.value, parts.unit, innerW - toggle - controls * (BUTTON + GAP), innerH - HEADER - 4, 28), controls, 1, parts.toggle, false, 1, bar);
        }
        int fit = Math.max(buttonsFit(parts.controls, innerW), buttonsFit(parts.controls, innerW, BUTTON_MIN));
        Header head = header(widthDp, heightDp, parts.title, parts.subtitle, parts.toggle);
        double max = size == SizeClass.LARGE ? 57 : 45;
        // Lines under the detail line (no buttons beside them): as many as leave the big text readable.
        if (parts.detail && parts.extra > 0 && fit == 0) {
            for (int extra = parts.extra; extra > 0; extra--) {
                Tile withLines = card(parts, words, innerW, innerH, head, max, 0, extra);
                if (withLines.value >= EXTRA_KEEPS) return withLines;
            }
        }
        Tile full = card(parts, words, innerW, innerH, head, max, fit);
        // The state comes first: buttons that would shrink it below 18 dp do not go under it.
        if (fit > 0 && full.value < 18) {
            Tile bare = card(parts, words, innerW, innerH, head, max, 0);
            if (bare.value > full.value) {
                Tile inline = inline(widthDp, heightDp, parts, innerW, innerH, head.lines);
                return inline != null ? inline : bare;
            }
        }
        return full;
    }

    /**
     * The state and its buttons on one row under the header, for cards too low for buttons under the state. The
     * name keeps its two lines when the height allows, else one; null when no buttons would fit.
     */
    private static Tile inline(double widthDp, double heightDp, Parts parts, double innerW, double innerH, int lines) {
        for (int n = lines; n >= 1; n--) {
            Header head = header(widthDp, heightDp, parts.title, parts.subtitle, parts.toggle, n);
            double rowH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - (parts.progress ? BAR_THIN : 0);
            if (rowH < BUTTON) continue;
            // The state keeps 40 dp at least.
            int controls = buttonsFit(parts.controls, innerW - 40);
            if (controls == 0) return null;
            double roomW = innerW - controls * (BUTTON + GAP);
            String[] words = parts.value.split(" ", -1);
            int one = valueSize(parts.value, parts.unit, roomW, BUTTON, 28);
            // A state of several words that would come out small takes the row's two lines.
            int two = one < 18 && words.length > 1 && parts.unit.isEmpty() ? valueSize(longest(words), "", roomW, BUTTON / 2, 20) : 0;
            int value = two > one ? two : one;
            // Under 14 dp the state is no longer the point: the card goes without buttons instead.
            if (value < 14) return null;
            return new Tile(value, controls, two > one ? 2 : 1, parts.toggle, true, n, false);
        }
        return null;
    }

    private static Tile card(Parts parts, String[] words, double innerW, double innerH, Header head, double max, int controls) {
        return card(parts, words, innerW, innerH, head, max, controls, 0);
    }

    /** Lines under the detail line show only while the big text keeps at least this size. */
    private static final int EXTRA_KEEPS = 28;

    private static Tile card(Parts parts, String[] words, double innerW, double innerH, Header head, double max, int controls, int extra) {
        double roomH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - extra * 18 - (parts.progress ? 14 : 0) - (controls > 0 ? BUTTON + GAP + 4 : 0);
        int one = valueSize(parts.value, parts.unit, innerW, roomH, max);
        // Words that would come out small on one line take two, each as large as the longest word allows.
        if (one < 24 && words.length > 1 && parts.unit.isEmpty()) {
            int two = valueSize(longest(words), "", innerW, roomH / 2, Math.min(max, 28));
            if (two > one) return new Tile(two, controls, 2, parts.toggle, false, head.lines, false, extra);
        }
        return new Tile(one, controls, 1, parts.toggle, false, head.lines, false, extra);
    }

    /** Rows of a list that fit under the header (and above its buttons), and how many a "+n more" line stands for. */
    static int[] list(double heightDp, int rows, boolean hasControls) {
        double room = heightDp - 24 - HEADER - GAP - (hasControls ? BUTTON + GAP + 4 : 0);
        int fit = Math.max(0, (int) Math.floor(room / ROW));
        if (rows <= fit) return new int[] {rows, 0};
        int shown = Math.max(0, (int) Math.floor((room - MORE) / ROW));
        return new int[] {shown, rows - shown};
    }
}
