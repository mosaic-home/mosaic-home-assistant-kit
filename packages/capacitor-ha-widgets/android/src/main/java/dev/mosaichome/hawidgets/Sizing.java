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
        /** The badge is shown (false: the name has the card's full width). */
        final boolean badge;

        Header(boolean stacked, int lines, double height, boolean badge) {
            this.stacked = stacked;
            this.lines = lines;
            this.height = height;
            this.badge = badge;
        }
    }

    static Header header(double widthDp, double heightDp, String title, boolean subtitle, boolean toggle) {
        return header(widthDp, heightDp, title, subtitle, toggle, 2);
    }

    static Header header(double widthDp, double heightDp, String title, boolean subtitle, boolean toggle, int maxLines) {
        SizeClass size = classOf(widthDp, heightDp);
        double innerW = widthDp - 2 * padding(size);
        if (size != SizeClass.MEDIUM && size != SizeClass.LARGE) {
            double room = besideRoom(widthDp, heightDp, toggle, HEADER);
            if (nameFit(title, room, 1, 14, 12).fits) return new Header(false, 1, HEADER, true);
            if (subtitle) return new Header(false, 1, HEADER, false);
            return new Header(false, 2, HEADER, nameFit(title, room, 2, 14, 12).fits);
        }
        double top = toggle ? TARGET : HEADER;
        if (innerW < 180) {
            int lines = Math.min(maxLines, title.length() * STACKED_CHAR > innerW ? 2 : 1);
            return new Header(true, lines, top + GAP + lines * TITLE_LINE + (subtitle ? 16 : 0), true);
        }
        int lines = Math.min(maxLines, besideLines(widthDp, heightDp, title, toggle));
        return new Header(false, lines, Math.max(top, lines * TITLE_LINE + (subtitle ? 16 : 0)), true);
    }

    /** A name set for a header the plan chose: under the badge at the card's width, or beside it (or, badge dropped, alone). */
    static NameFit headName(double widthDp, double heightDp, String title, boolean toggle, Header plan) {
        double innerW = widthDp - 2 * padding(classOf(widthDp, heightDp));
        if (plan.stacked) return nameFit(title, innerW, plan.lines, 15, 12);
        double room = plan.badge ? besideRoom(widthDp, heightDp, toggle, HEADER) : innerW - (toggle ? TOGGLE + 8 : 0);
        return nameFit(title, room, plan.lines, 14, 12);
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
            // Buttons that leave under 16 dp for the state do not fit at all: never drawn past the card's foot.
            boolean cramped = head.height + GAP + (parts.detail ? 18 : 0) + (parts.progress ? 14 : 0) + BUTTON + GAP + 4 + 16 > innerH;
            if (bare.value > full.value || cramped) {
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

    /** The sizes a name (a header's title) comes in, largest first. */
    private static final int[] NAME_STEPS = {16, 15, 14, 13, 12, 11, 10, 9};

    /** A name's width in em: the big text's estimate widened for the semibold face. */
    private static double nameEm(String text) {
        return textEm(text) * 1.1;
    }

    /** Whether `title` wraps into at most `lines` lines of `roomW` dp at `size` dp, every word whole. */
    private static boolean nameFits(String title, double roomW, int size, int lines) {
        double space = 0.32 * size;
        double used = 0;
        int count = 1;
        for (String word : title.split("\\s+")) {
            if (word.isEmpty()) continue;
            double width = nameEm(word) * size;
            if (width > roomW) return false;
            if (used == 0) used = width;
            else if (used + space + width <= roomW) used += space + width;
            else {
                count++;
                used = width;
            }
        }
        return count <= lines;
    }

    /** How a name is set: its size in dp, its lines, and whether every word fit whole (else the end is cut). */
    static final class NameFit {
        final int size;
        final int lines;
        final boolean fits;
        /** The width in dp the name was set for. */
        final double room;

        NameFit(int size, int lines, boolean fits, double room) {
            this.size = size;
            this.lines = lines;
            this.fits = fits;
            this.room = room;
        }
    }

    /** The width of a text as it will be drawn. */
    interface Measure {
        double width(String text);
    }

    /**
     * A name for a text view that breaks a word too wide for its line in the middle: from the first such word on, the
     * text is cut with an ellipsis inside that word, so the words before it wrap whole ("Outside / Tempera…").
     */
    static String wholeWords(String title, double room, Measure measure) {
        StringBuilder kept = new StringBuilder();
        for (String word : title.trim().split("\\s+")) {
            if (kept.length() > 0) kept.append(' ');
            if (measure.width(word) <= room) {
                kept.append(word);
                continue;
            }
            int end = word.length();
            while (end > 0 && measure.width(word.substring(0, end) + "…") > room) end = word.offsetByCodePoints(end, -1);
            return kept.append(word, 0, end).append('…').toString();
        }
        return kept.toString();
    }

    /**
     * How a name is set in `roomW` dp: wrapped between words, never inside one. The largest size from `max` down to
     * `min` at which every word fits whole on at most `maxLines` lines (one line before two at the same size).
     */
    static NameFit nameFit(String title, double roomW, int maxLines, int max, int min) {
        for (int size : NAME_STEPS) {
            if (size > max || size < min) continue;
            for (int lines = 1; lines <= maxLines; lines++) if (nameFits(title, roomW, size, lines)) return new NameFit(size, lines, true, roomW);
        }
        return new NameFit(Math.min(max, min), maxLines, false, roomW);
    }

    static NameFit nameFit(String title, double roomW, int maxLines) {
        return nameFit(title, roomW, maxLines, 14, 10);
    }

    /** A name beside a badge in a one-row card: one line at 12 dp or more, else (when `two`) two lines at 13 dp or less; never under 12 dp. */
    static NameFit rowName(String title, double roomW, boolean two, int max) {
        NameFit one = nameFit(title, roomW, 1, max, 12);
        if (one.fits || !two) return one;
        return nameFit(title, roomW, 2, Math.min(max, 13), 12);
    }

    /** A header of a card with a body of its own (see sideHeader in sizing.ts). */
    static final class SideHeader {
        final boolean stacked;
        final boolean badge;
        final int lines;
        final int size;
        final double height;

        SideHeader(boolean stacked, boolean badge, int lines, int size, double height) {
            this.stacked = stacked;
            this.badge = badge;
            this.lines = lines;
            this.size = size;
            this.height = height;
        }
    }

    static SideHeader sideHeader(double widthDp, double heightDp, String title, boolean subtitle, boolean toggle, double minBody) {
        double pad = padding(classOf(widthDp, heightDp));
        double sub = subtitle ? 16 : 0;
        double top = toggle ? TARGET : HEADER;
        NameFit beside = nameFit(title, besideRoom(widthDp, heightDp, toggle, HEADER), 2, 14, 12);
        if (beside.fits) return new SideHeader(false, true, beside.lines, beside.size, Math.max(top, beside.lines * TITLE_LINE + sub));
        NameFit under = nameFit(title, widthDp - 2 * pad, 2, 15, 12);
        double stackedHeight = top + GAP + under.lines * TITLE_LINE + sub;
        if (heightDp - 2 * pad - stackedHeight - GAP >= minBody) return new SideHeader(true, true, under.lines, under.size, stackedHeight);
        NameFit alone = nameFit(title, widthDp - 2 * pad - (toggle ? TOGGLE + 8 : 0), 2, 14, 12);
        return new SideHeader(false, false, alone.lines, alone.size, Math.max(top, alone.lines * TITLE_LINE + sub));
    }

    /** The room beside the badge in a card's header (`lead` is the badge's width). */
    static double besideRoom(double widthDp, double heightDp, boolean toggle, double lead) {
        return widthDp - 2 * padding(classOf(widthDp, heightDp)) - lead - 10 - (toggle ? TOGGLE + 8 : 0);
    }

    /** The icon in a one-cell widget (a button's is larger), its smaller size, and a line of its name. */
    static final double SMALL_BADGE = 32;
    static final double SMALL_BUTTON = 40;
    static final double SMALL_COMPACT = 24;
    static final double SMALL_NAME = 12;
    static final double SMALL_AGE = 12;

    /** What one cell shows: the state's size and lines, the lines of the name under it and the icon's size. */
    static final class Small {
        final int value;
        final int lines;
        final int name;
        final int badge;
        /** Whether the line for when the content was last updated fits (never when it was not asked for). */
        final boolean age;

        Small(int value, int lines, int name, int badge, boolean age) {
            this.value = value;
            this.lines = lines;
            this.name = name;
            this.badge = badge;
            this.age = age;
        }
    }

    /**
     * One cell (about square, as short as 60 dp on some launchers): the icon, the state and the name must fit its
     * height. Rather than clip, the name takes one line, then the icon shrinks to 24 dp, then the name goes.
     */
    static Small small(double widthDp, double heightDp, String value, String unit, String title, boolean button) {
        return small(widthDp, heightDp, value, unit, title, button, false);
    }

    /** As above; with `age`, a line for when the content was last updated sits under the state, before the name's second line. */
    static Small small(double widthDp, double heightDp, String value, String unit, String title, boolean button, boolean age) {
        double innerW = widthDp - 2 * padding(SizeClass.SMALL);
        double innerH = heightDp - 2 * padding(SizeClass.SMALL);
        String[] words = value.split(" ", -1);
        boolean hasValue = !button && !value.isEmpty();
        boolean two = hasValue && words.length > 1 && valueSize(value, unit, innerW, 24, 18, 9) < 13;
        int lines = two ? 2 : 1;
        int size = hasValue ? (two ? valueSize(longest(words), "", innerW, 16, 14, 9) : valueSize(value, unit, innerW, 24, 18, 9)) : 0;
        double ageH = age ? GAP - 2 + SMALL_AGE : 0;
        double valueH = (hasValue ? GAP - 2 + lines * Math.ceil(size * 1.2) : 0) + ageH;
        int wanted = title.isEmpty() ? 0 : button ? 2 : two ? 1 : 2;
        double badge = button ? SMALL_BUTTON : SMALL_BADGE;
        double[] badges = badge > SMALL_BADGE ? new double[] {badge, SMALL_BADGE, SMALL_COMPACT} : new double[] {badge, SMALL_COMPACT};
        java.util.List<double[]> steps = new java.util.ArrayList<>();
        for (double b : badges) {
            if (wanted == 0) {
                steps.add(new double[] {b, 0});
                continue;
            }
            for (int name = wanted; name >= 1; name--) {
                if (name == wanted || b == SMALL_COMPACT || nameFit(title, innerW, name, 10, 9).fits) steps.add(new double[] {b, name});
            }
        }
        if (wanted > 0) steps.add(new double[] {SMALL_COMPACT, 0});
        for (double[] step : steps) {
            int name = (int) step[1];
            if (step[0] + valueH + (name > 0 ? GAP - 2 + name * SMALL_NAME : 0) <= innerH) return new Small(size, lines, name, (int) step[0], age);
        }
        // No room even for the icon, the state and the age: the age goes, as the name did.
        if (age) return small(widthDp, heightDp, value, unit, title, button, false);
        // Even the icon and the state alone are too tall: the state takes what is left under the small icon.
        double room = Math.max(0, innerH - SMALL_COMPACT - (GAP - 2));
        return new Small(hasValue ? valueSize(value, unit, innerW, room, 18, 9) : 0, 1, 0, (int) SMALL_COMPACT, false);
    }

    /** How strongly a dial's arc up to the value is drawn: in full, over its faint track. */
    static final int DIAL_FILL = 1;

    /** How far round a dial's 270 degrees a value sits, to a tenth of a degree. */
    static double dialSweep(double value, double min, double max) {
        double span = max - min <= 0 ? 1 : max - min;
        return Math.round(2700 * Math.max(0, Math.min(1, (value - min) / span))) / 10.0;
    }

    /** A gauge card (a dial with the state in it) needs a dial at least this wide to read. */
    static final double GAUGE_MIN = 60;

    /** The dial's size in a card from the room under the header and above the buttons: 0 under GAUGE_MIN (a plain tile then). */
    static int gaugeSide(double widthDp, double heightDp, String title, boolean subtitle, int controls) {
        double pad = padding(classOf(widthDp, heightDp));
        double innerW = widthDp - 2 * pad;
        double innerH = heightDp - 2 * pad;
        double side = Math.min(innerW, innerH - sideHeader(widthDp, heightDp, title, subtitle, false, GAUGE_MIN + (controls > 0 ? BUTTON + GAP + 4 : 0)).height - GAP - (controls > 0 ? BUTTON + GAP + 4 : 0));
        return side >= GAUGE_MIN ? (int) Math.floor(side) : 0;
    }

    /** One forecast day as a row, and a row of days as columns: their heights. */
    static final double FORECAST_ROW = 30;
    static final double FORECAST_COLUMNS = 92;
    private static final int FORECAST_ROWS_MAX = 7;
    private static final int FORECAST_ROWS_MIN = 5;

    /** A weather card's temperature size, whether the days show as rows (else columns) and how many show. */
    static final class Forecast {
        final int value;
        final boolean rows;
        final int count;

        Forecast(int value, boolean rows, int count) {
            this.value = value;
            this.rows = rows;
            this.count = count;
        }
    }

    /**
     * A weather card: cards tall enough for five rows list the days one under another (up to seven), keeping the
     * temperature large; the rest show them side by side.
     */
    static Forecast forecast(double widthDp, double heightDp, String value, String unit, boolean detail, int days) {
        return forecast(widthDp, heightDp, value, unit, detail, days, HEADER);
    }

    static Forecast forecast(double widthDp, double heightDp, String value, String unit, boolean detail, int days, double head) {
        SizeClass size = classOf(widthDp, heightDp);
        double pad = padding(size);
        double innerW = widthDp - 2 * pad;
        double innerH = heightDp - 2 * pad;
        double max = size == SizeClass.LARGE ? 48 : 40;
        int columns = size == SizeClass.LARGE ? Math.min(6, (int) Math.floor((innerW + 4) / 44)) : Math.max(2, Math.min(4, (int) Math.floor((innerW + 4) / 34)));
        Forecast side = new Forecast(valueSize(value, unit, innerW, innerH - (head - 2) - 6 - (detail ? 20 : 0) - (days > 0 ? FORECAST_COLUMNS : 0), max), false, Math.min(days, columns));
        if (size != SizeClass.LARGE || days < FORECAST_ROWS_MIN) return side;
        double room = innerH - head - GAP - (detail ? 16 + GAP : 0) - GAP;
        int widest = valueSize(value, unit, innerW, 1000, max, 9);
        int want = Math.min(days, FORECAST_ROWS_MAX);
        int kept = Math.min(widest, 36);
        if (forecastRows(room, kept) < FORECAST_ROWS_MIN) return side;
        for (int step : VALUE_STEPS) {
            if (step <= widest && step <= max && step >= kept && forecastRows(room, step) >= want) return new Forecast(step, true, want);
        }
        int shown = 36;
        for (int step : VALUE_STEPS) {
            if (step <= kept) {
                shown = step;
                break;
            }
        }
        return new Forecast(shown, true, Math.min(want, forecastRows(room, kept)));
    }

    private static int forecastRows(double room, int size) {
        return (int) Math.floor((room - Math.ceil(size * 1.3)) / FORECAST_ROW);
    }

    /** Rows of a list that fit under the header (and above its buttons), and how many a "+n more" line stands for. */
    static int[] list(double heightDp, int rows, boolean hasControls) {
        return list(heightDp, rows, hasControls, HEADER);
    }

    static int[] list(double heightDp, int rows, boolean hasControls, double head) {
        double room = heightDp - 24 - head - GAP - (hasControls ? BUTTON + GAP + 4 : 0);
        int fit = Math.max(0, (int) Math.floor(room / ROW));
        if (rows <= fit) return new int[] {rows, 0};
        int shown = Math.max(0, (int) Math.floor((room - MORE) / ROW));
        return new int[] {shown, rows - shown};
    }
}
