package dev.mosaichome.hawidgets;

import android.graphics.Color;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.style.ForegroundColorSpan;
import android.text.style.LeadingMarginSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StrikethroughSpan;
import android.text.style.StyleSpan;
import android.text.style.TypefaceSpan;
import android.text.style.UnderlineSpan;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The Template widget's `RichText` as one styled text for a home-screen TextView (only spans RemoteViews can carry),
 * and the size it fits at. Mirrors `RichTextView` in the React renderer: same blocks, same size steps and ladder.
 */
final class RichText {

    /** The fixed steps, in dp (`TEXT_SIZES` in WidgetView.tsx). */
    static float fixedSize(String size) {
        switch (size) {
            case "s":
                return 12;
            case "m":
                return 15;
            case "l":
                return 20;
            case "xl":
                return 28;
            default:
                return -1;
        }
    }

    /** What `auto` walks down, in dp, until the text fits (`FIT_LADDER` in WidgetView.tsx). */
    static final float[] LADDER = {40, 32, 28, 24, 20, 17, 15, 13, 12, 11, 10};

    static final float LINE_SPACING = 1.1f;

    private RichText() {}

    /** The colour of the whole text: a tone name, "#rrggbb", or the theme's text colour. */
    static int color(Theme theme, String color) {
        if (color == null || color.isEmpty()) return theme.text;
        if (color.startsWith("#")) {
            try {
                return Color.parseColor(color);
            } catch (IllegalArgumentException ignored) {
                return theme.text;
            }
        }
        if ("neutral".equals(color)) return theme.text;
        return theme.tone(color);
    }

    /** The blocks as one text, a line per block. `muted` colours quotes and rules. */
    static SpannableStringBuilder spans(JSONArray blocks, int muted, float density) {
        SpannableStringBuilder out = new SpannableStringBuilder();
        for (int i = 0; i < blocks.length(); i++) {
            JSONObject block = blocks.optJSONObject(i);
            if (block == null) continue;
            if (out.length() > 0) out.append('\n');
            int start = out.length();
            switch (block.optString("kind")) {
                case "h": {
                    runs(out, block.optJSONArray("runs"));
                    int level = block.optInt("level", 1);
                    float scale = level == 1 ? 1.6f : level == 2 ? 1.3f : 1.1f;
                    span(out, new RelativeSizeSpan(scale), start);
                    span(out, new StyleSpan(Typeface.BOLD), start);
                    break;
                }
                case "li": {
                    int depth = Math.max(0, Math.min(3, block.optInt("depth", 0)));
                    String mark = block.has("number") ? block.optInt("number") + ". " : "• ";
                    out.append(mark);
                    runs(out, block.optJSONArray("runs"));
                    int indent = Math.round((8 + depth * 14) * density);
                    span(out, new LeadingMarginSpan.Standard(indent, indent + Math.round(10 * density)), start);
                    break;
                }
                case "quote": {
                    out.append("▎ ");
                    runs(out, block.optJSONArray("runs"));
                    span(out, new ForegroundColorSpan(muted), start);
                    break;
                }
                case "hr": {
                    out.append("──────────");
                    span(out, new ForegroundColorSpan(muted), start);
                    break;
                }
                case "table":
                    table(out, block);
                    break;
                default:
                    runs(out, block.optJSONArray("runs"));
                    break;
            }
        }
        return out;
    }

    private static void span(SpannableStringBuilder out, Object what, int start) {
        if (out.length() > start) out.setSpan(what, start, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    private static void runs(SpannableStringBuilder out, JSONArray runs) {
        if (runs == null) return;
        for (int i = 0; i < runs.length(); i++) {
            JSONObject run = runs.optJSONObject(i);
            if (run == null) continue;
            int start = out.length();
            out.append(run.optString("text"));
            if (run.optBoolean("b") && run.optBoolean("i")) span(out, new StyleSpan(Typeface.BOLD_ITALIC), start);
            else if (run.optBoolean("b")) span(out, new StyleSpan(Typeface.BOLD), start);
            else if (run.optBoolean("i")) span(out, new StyleSpan(Typeface.ITALIC), start);
            if (run.optBoolean("s")) span(out, new StrikethroughSpan(), start);
            if (run.optBoolean("code")) span(out, new TypefaceSpan("monospace"), start);
            if (run.has("link")) span(out, new UnderlineSpan(), start);
        }
    }

    /** A table as monospaced lines with padded columns; the header row bold. */
    private static void table(SpannableStringBuilder out, JSONObject block) {
        JSONArray rows = block.optJSONArray("rows");
        if (rows == null) return;
        int columns = 0;
        for (int r = 0; r < rows.length(); r++) columns = Math.max(columns, rows.optJSONArray(r) == null ? 0 : rows.optJSONArray(r).length());
        int[] widths = new int[columns];
        String[][] cells = new String[rows.length()][columns];
        for (int r = 0; r < rows.length(); r++) {
            JSONArray row = rows.optJSONArray(r);
            for (int c = 0; c < columns; c++) {
                StringBuilder text = new StringBuilder();
                JSONArray runs = row == null ? null : row.optJSONArray(c);
                if (runs != null) for (int k = 0; k < runs.length(); k++) text.append(runs.optJSONObject(k) == null ? "" : runs.optJSONObject(k).optString("text"));
                cells[r][c] = text.toString();
                widths[c] = Math.max(widths[c], text.length());
            }
        }
        int start = out.length();
        for (int r = 0; r < rows.length(); r++) {
            if (r > 0) out.append('\n');
            int rowStart = out.length();
            for (int c = 0; c < columns; c++) {
                String cell = cells[r][c];
                out.append(cell);
                if (c < columns - 1) for (int pad = cell.length(); pad < widths[c] + 2; pad++) out.append(' ');
            }
            if (r == 0 && block.optBoolean("header")) span(out, new StyleSpan(Typeface.BOLD), rowStart);
        }
        span(out, new TypefaceSpan("monospace"), start);
    }

    /** The largest ladder size (dp) at which `text` fits `widthPx` by `heightPx`. */
    static float fit(CharSequence text, float widthPx, float heightPx, float density, Layout.Alignment alignment) {
        TextPaint paint = new TextPaint(TextPaint.ANTI_ALIAS_FLAG);
        for (float dp : LADDER) {
            paint.setTextSize(dp * density);
            StaticLayout layout = StaticLayout.Builder.obtain(text, 0, text.length(), paint, Math.max(1, Math.round(widthPx)))
                    .setAlignment(alignment)
                    .setLineSpacing(0, LINE_SPACING)
                    .setIncludePad(true)
                    .build();
            boolean wraps = false;
            // A table must not wrap its rows: a wider cell than the widget means smaller.
            for (int line = 0; line < layout.getLineCount() && !wraps; line++) {
                if (layout.getLineWidth(line) > widthPx + 1) wraps = true;
            }
            if (layout.getHeight() <= heightPx && !wraps) return dp;
        }
        return LADDER[LADDER.length - 1];
    }
}
