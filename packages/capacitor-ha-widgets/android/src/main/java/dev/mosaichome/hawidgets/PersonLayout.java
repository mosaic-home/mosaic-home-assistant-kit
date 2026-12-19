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

        private Grid(int columns, int lines, boolean header, float widthDp) {
            this.columns = columns;
            this.lines = lines;
            this.header = header;
            this.brief = (widthDp - 24 - (columns - 1) * 12) / columns < 180;
        }
    }

    /**
     * Several people: the roomiest arrangement that shows all of them, or else the one that shows the
     * most (its last line is then a pile of the remaining faces).
     */
    static Grid grid(int count, float widthDp, float heightDp) {
        float inner = heightDp - 24;
        int under = Math.max(0, (int) Math.floor((inner - 44 + 2) / 36));
        int full = Math.max(1, (int) Math.floor((inner + 2) / 36));
        int wide = widthDp >= 260 ? 2 : 1;
        if (count <= under) return new Grid(1, under, true, widthDp);
        if (count <= wide * under) return new Grid(wide, under, true, widthDp);
        if (count <= full) return new Grid(1, full, false, widthDp);
        return new Grid(wide, full, false, widthDp);
    }

    /** How many faces a pile of at most `max` shows; a last "+n" stands for the rest. */
    static int pileShown(int count, int max) {
        return count <= max ? count : max - 1;
    }
}
