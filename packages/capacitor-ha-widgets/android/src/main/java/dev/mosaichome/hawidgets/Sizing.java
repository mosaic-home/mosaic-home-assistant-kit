package dev.mosaichome.hawidgets;

/**
 * How a widget uses the room it has, in dp: the size class, how large the big text is and how many
 * buttons and rows fit. The same rules as `sizing.ts` in `@mosaic-home/ha-widgets`, which the app's
 * previews draw with: change both together.
 */
final class Sizing {

    private Sizing() {}

    /**
     * SMALL: one narrow column; WIDE: one line (a row in landscape); SHORT: one row in portrait, two
     * lines; MEDIUM: two rows; LARGE: wide and tall.
     */
    enum SizeClass { SMALL, WIDE, SHORT, MEDIUM, LARGE }

    static final double BUTTON = 34;
    /** The narrowest a button of a full row may get before one is left out. */
    static final double BUTTON_MIN = 30;
    static final double GAP = 6;
    static final double TOGGLE = 44;
    static final double HEADER = 38;
    static final double ROW = 34;
    private static final double MORE = 20;

    static SizeClass classOf(double widthDp, double heightDp) {
        if (heightDp < 88) return widthDp < 100 ? SizeClass.SMALL : SizeClass.WIDE;
        if (widthDp < 100) return SizeClass.SMALL;
        if (heightDp < 160) return SizeClass.SHORT;
        if (widthDp >= 250 || heightDp >= 300) return SizeClass.LARGE;
        return SizeClass.MEDIUM;
    }

    /** The padding inside the card. */
    static double padding(SizeClass size) {
        return size == SizeClass.SMALL ? 5 : 12;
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

    /** The big text's size: as large as fits `roomW` × `roomH`, up to `max`. */
    static int valueSize(String text, String unit, double roomW, double roomH, double max, double min) {
        double byWidth = (roomW - unitWidth(unit)) / textEm(text);
        double byHeight = roomH / 1.2;
        return (int) Math.floor(Math.max(min, Math.min(max, Math.min(byWidth, byHeight))));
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

    /** A card's header: beside the badge, or in narrow cards of two rows under it, the name on up to two lines. */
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

    static Header header(double widthDp, double heightDp, String title, boolean subtitle) {
        SizeClass size = classOf(widthDp, heightDp);
        double innerW = widthDp - 2 * padding(size);
        if ((size == SizeClass.MEDIUM || size == SizeClass.LARGE) && innerW < 180) {
            int lines = title.length() * 8 > innerW ? 2 : 1;
            return new Header(true, lines, HEADER + GAP + lines * 19 + (subtitle ? 16 : 0));
        }
        return new Header(false, 1, HEADER);
    }

    /** What a card shows, for {@link #tile}. */
    static final class Parts {
        String title = "";
        boolean subtitle;
        String value = "";
        String unit = "";
        boolean detail;
        boolean progress;
        int controls;
        boolean toggle;
    }

    /** The big text's size in dp, how many buttons show and how many lines the big text may take. */
    static final class Tile {
        final int value;
        final int controls;
        final int lines;

        Tile(int value, int controls, int lines) {
            this.value = value;
            this.controls = controls;
            this.lines = lines;
        }
    }

    private static String longest(String[] words) {
        String best = "";
        for (String word : words) if (textEm(word) > textEm(best)) best = word;
        return best;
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
            return new Tile(lines > 1 ? valueSize(longest(words), "", innerW, 16, 14, 9) : valueSize(parts.value, parts.unit, innerW, 24, 18, 9), 0, lines);
        }
        if (size == SizeClass.WIDE) return new Tile(16, buttonsFit(parts.controls, innerW - 40 - 64 - toggle), 1);
        if (size == SizeClass.SHORT) {
            int fit = buttonsFit(parts.controls, innerW - toggle - 64);
            // The state comes first: buttons that would shrink it below 18 dp stay off (a tap still opens the app).
            int controls = fit > 0 && valueSize(parts.value, parts.unit, innerW - toggle - fit * (BUTTON + GAP), innerH - HEADER - 4, 30) < 18 ? 0 : fit;
            return new Tile(valueSize(parts.value, parts.unit, innerW - toggle - controls * (BUTTON + GAP), innerH - HEADER - 4, 30), controls, 1);
        }
        int controls = Math.max(buttonsFit(parts.controls, innerW), buttonsFit(parts.controls, innerW, BUTTON_MIN));
        Header head = header(widthDp, heightDp, parts.title, parts.subtitle);
        double roomH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - (parts.progress ? 14 : 0) - (controls > 0 ? BUTTON + GAP + 4 : 0);
        double max = size == SizeClass.LARGE ? 64 : 48;
        int one = valueSize(parts.value, parts.unit, innerW, roomH, max);
        // Words that would come out small on one line take two, each as large as the longest word allows.
        if (one < 24 && words.length > 1 && parts.unit.isEmpty()) {
            int two = valueSize(longest(words), "", innerW, roomH / 2, Math.min(max, 32));
            if (two > one) return new Tile(two, controls, 2);
        }
        return new Tile(one, controls, 1);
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
