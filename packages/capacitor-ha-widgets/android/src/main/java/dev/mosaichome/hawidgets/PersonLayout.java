package dev.mosaichome.hawidgets;

/**
 * How the Location widget uses the size it has, in dp: the same rules as the React renderer's
 * personLayout.ts (change both together).
 */
final class PersonLayout {

    enum Kind {
        /** A small face beside the name, the text under both. */
        HEADER,
        /** A large face beside all the text. */
        SIDE,
        /** A large face above the text. */
        STACK
    }

    final Kind kind;
    final int face;
    /** The big text's size. */
    final int value;

    private PersonLayout(Kind kind, int face, int value) {
        this.kind = kind;
        this.face = face;
        this.value = value;
    }

    private static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    /** One person, in a widget of two rows or more. The big text shrinks to fit a long place name. */
    static PersonLayout of(float widthDp, float heightDp, String value, String unit) {
        float inner = widthDp - 24;
        Kind kind = widthDp >= 200 && widthDp > heightDp * 1.15f ? Kind.SIDE : heightDp >= 190 ? Kind.STACK : Kind.HEADER;
        float face = kind == Kind.SIDE ? clamp(Math.min(heightDp - 32, inner * 0.36f), 56, 128)
                : kind == Kind.STACK ? clamp(Math.min(heightDp - 124, widthDp * 0.62f), 56, 140) : 44;
        float room = (kind == Kind.SIDE ? inner - face - 14 : inner) - (unit.isEmpty() ? 0 : 4 + unit.length() * 9);
        float size = clamp(room / (0.6f * Math.max(1, value.length())), 16, kind == Kind.HEADER ? 30 : 36);
        return new PersonLayout(kind, Math.round(face), Math.round(size));
    }

    /** The size of the one line under a face in a single cell: smaller for more than a word. */
    static int smallText(String reading) {
        return reading.length() > 7 ? 11 : 13;
    }

    /** The parts of a face `size` wide: {ring, gap inside it, initials' size, corner mark}. */
    static float[] face(float size) {
        return new float[] {clamp(size * 0.045f, 1.5f, 3.5f), clamp(size * 0.04f, 1, 3), size * 0.34f, Math.max(14, size * 0.32f)};
    }

    /** How several people are arranged. */
    static final class Grid {
        final int columns;
        /** Lines of people in each column. */
        final int lines;
        final boolean header;
        /** Whether a line is too narrow for its value beside the name. */
        final boolean brief;
        /**
         * How much of a person a line shows: FULL the name, the detail under it and the chip at the end;
         * NAMED the name with the chip and the detail under it; BRIEF the face and the chip only.
         */
        final int level;

        private Grid(int columns, int lines, boolean header, float widthDp) {
            this.columns = columns;
            this.lines = lines;
            this.header = header;
            this.brief = column(widthDp, columns) < 180;
            this.level = brief ? BRIEF : FULL;
        }

        private Grid(int columns, int lines, boolean header, int level) {
            this.columns = columns;
            this.lines = lines;
            this.header = header;
            this.brief = level <= BRIEF;
            this.level = level;
        }
    }

    /** The face with the chip under it, for many people on a low widget. */
    static final int STACK = 0;
    static final int BRIEF = 1;
    static final int NAMED = 2;
    static final int FULL = 3;
    /** The narrowest column for each level of a line with a chip (STACK, BRIEF, NAMED, FULL). */
    static final float[] CHIP_COLUMN = {50, 96, 116, 172};
    /** A face with its chip under it: 30 dp, 2 dp, an 18 dp chip, and the gap to the next line. */
    static final float STACK_LINE = 52;
    private static final int MAX_COLUMNS = 6;

    private static int linesOf(float inner, float line, boolean header) {
        return Math.max(0, (int) Math.floor((inner - (header ? 44 : 0) + 2) / line));
    }

    private static float column(float widthDp, int columns) {
        return (widthDp - 24 - (columns - 1) * 12) / columns;
    }

    static Grid grid(int count, float widthDp, float heightDp) {
        return grid(count, widthDp, heightDp, false);
    }

    /**
     * Several people: the roomiest arrangement that shows all of them, or else the one that shows the
     * most (its last line is then a pile of the remaining faces). Lines with chips may take up to six
     * columns, each showing as much of a person as its width allows, down to a face with its chip under it.
     */
    static Grid grid(int count, float widthDp, float heightDp, boolean chips) {
        float inner = heightDp - 24;
        int under = linesOf(inner, 36, true);
        int full = Math.max(1, linesOf(inner, 36, false));
        if (chips) {
            Grid best = null;
            int[] bestScore = null;
            for (int columns = 1; columns <= MAX_COLUMNS; columns++) {
                float width = column(widthDp, columns);
                if (width < CHIP_COLUMN[STACK]) break;
                int side = width >= CHIP_COLUMN[FULL] ? FULL : width >= CHIP_COLUMN[NAMED] ? NAMED : width >= CHIP_COLUMN[BRIEF] ? BRIEF : -1;
                int[] levels = side >= 0 ? new int[] {side, STACK} : new int[] {STACK};
                for (int level : levels) {
                    for (boolean header : new boolean[] {true, false}) {
                        int lines = linesOf(inner, level == STACK ? STACK_LINE : 36, header);
                        if (lines < 1) continue;
                        int cells = columns * lines;
                        boolean all = cells >= count;
                        // Everyone first, then the most of each person, then the header, then the fewest columns.
                        int[] score = {all ? 1 : 0, all ? 0 : cells, level, header ? 1 : 0, -columns};
                        if (best == null || better(score, bestScore)) {
                            best = new Grid(columns, lines, header, level);
                            bestScore = score;
                        }
                    }
                }
            }
            if (best != null) return best;
        }
        int wide = widthDp >= 260 ? 2 : 1;
        if (count <= under) return new Grid(1, under, true, widthDp);
        if (count <= wide * under) return new Grid(wide, under, true, widthDp);
        if (count <= full) return new Grid(1, full, false, widthDp);
        return new Grid(wide, full, false, widthDp);
    }

    private static boolean better(int[] a, int[] b) {
        for (int i = 0; i < a.length; i++) if (a[i] != b[i]) return a[i] > b[i];
        return false;
    }

    /** Line heights a line with a chip may grow to, with the face drawn on each: {line, face}. */
    private static final int[][] SPACING = {{56, 42}, {48, 34}, {42, 32}};

    /**
     * How tall each line of `grid` is and how big its faces are, {line, face} in dp: lines with chips grow (and
     * their faces with them) to use a tall widget's height; what is still left over is shared above and below.
     */
    static int[] spacing(Grid grid, int count, float heightDp, boolean chips) {
        if (!chips || grid.level == STACK) return new int[] {grid.level == STACK ? (int) STACK_LINE : 36, 30};
        int used = (int) Math.ceil(Math.min(count, grid.columns * grid.lines) / (double) grid.columns);
        double room = heightDp - 24 - (grid.header ? 44 : 0) + 2;
        for (int[] step : SPACING) if (step[0] * used <= room) return step;
        return new int[] {36, 30};
    }

    /** A rough width in dp of `text` at `size` (sans-serif, mixed case): enough to choose what fits, not to draw. */
    static double textWidth(String text, double size) {
        return text.length() * size * 0.53;
    }

    /** Spare room a detail must leave, since its width is only estimated (better left out than cut). */
    private static final double FIT_MARGIN = 6;

    /** A chip's width in dp: its 11 dp text and 7 dp each side. */
    static double chipWidth(String label) {
        return textWidth(label, 11) + 14;
    }

    /**
     * The text beside or under a chip, whole or not at all: the detail and since ("3.9 km · since 18:42"), else
     * the detail, else since, else nothing; never a cut word. `room` is the width left for it in dp, at 12 dp text.
     */
    static String rowDetail(String detail, String since, double room) {
        String both = !detail.isEmpty() && !since.isEmpty() ? detail + " · " + since : detail.isEmpty() ? since : detail;
        for (String text : new String[] {both, detail, since}) {
            if (!text.isEmpty() && textWidth(text, 12) + FIT_MARGIN <= room) return text;
        }
        return "";
    }

    /** Whether a NAMED line is tall enough for the detail on a line of its own under the chip. */
    static boolean detailUnder(int level, int line) {
        return level == NAMED && line >= 56;
    }

    /** The room for a row's detail at `level` in a column `columnDp` wide, with a face `face` wide, this chip and line. */
    static double detailRoom(int level, double columnDp, double face, String chip, int line) {
        double text = columnDp - face - 9;
        if (level == FULL) return text - (chip.isEmpty() ? 0 : chipWidth(chip) + 8);
        if (level == NAMED) return detailUnder(level, line) ? text : text - (chip.isEmpty() ? 0 : chipWidth(chip) + 5);
        return 0;
    }

    /** How many faces a pile of at most `max` shows; a last "+n" stands for the rest. */
    static int pileShown(int count, int max) {
        return count <= max ? count : max - 1;
    }
}
