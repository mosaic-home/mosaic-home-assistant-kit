package dev.mosaichome.hawidgets;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;

import org.json.JSONObject;

/**
 * A widget's colours, corners and opacity. The app resolves them from a design-system theme and saves
 * them with the widget ({mode, light, dark, corners, opacity}); "system" follows the phone's light
 * or dark mode. Colours are "#rrggbb".
 */
final class Theme {

    final boolean dark;
    final int surface;
    final int raised;
    final int text;
    final int muted;
    final int faint;
    final int accent;
    final int onAccent;
    final int success;
    final int warning;
    final int danger;
    final int info;
    final int heat;
    final int cool;
    final int lightOn;
    /** "sharp", "small", "medium" or "round". */
    final String corners;
    /** 0..1: how solid the background is. */
    final float opacity;

    private Theme(JSONObject palette, boolean dark, String corners, float opacity) {
        this.dark = dark;
        surface = color(palette, "surface", dark ? 0xFF19202D : 0xFFFFFFFF);
        raised = color(palette, "raised", dark ? 0xFF273043 : 0xFFEEF1F6);
        text = color(palette, "text", dark ? 0xFFF3F5F9 : 0xFF17181C);
        muted = color(palette, "muted", dark ? 0xFF9CA7BA : 0xFF5F6675);
        faint = color(palette, "faint", dark ? 0xFF5F6A7E : 0xFF9AA0AC);
        accent = color(palette, "accent", dark ? 0xFF8AB4FF : 0xFF3D6CF0);
        onAccent = color(palette, "onAccent", dark ? 0xFF0A1220 : 0xFFFFFFFF);
        success = color(palette, "success", dark ? 0xFF5ED6A0 : 0xFF17885A);
        warning = color(palette, "warning", dark ? 0xFFFFC857 : 0xFFB26B00);
        danger = color(palette, "danger", dark ? 0xFFFF6B6B : 0xFFC9372C);
        info = color(palette, "info", dark ? 0xFF4FC3F7 : 0xFF0B7FB0);
        heat = color(palette, "heat", warning);
        cool = color(palette, "cool", info);
        lightOn = color(palette, "lightOn", accent);
        this.corners = corners;
        this.opacity = opacity;
    }

    private static int color(JSONObject palette, String key, int fallback) {
        String value = palette == null ? null : palette.optString(key, null);
        if (value == null || value.isEmpty()) return fallback;
        try {
            return Color.parseColor(value);
        } catch (IllegalArgumentException e) {
            return fallback;
        }
    }

    /** The theme to draw with now, picking light or dark for "system". */
    static Theme of(Context context, JSONObject theme) {
        String mode = theme == null ? "system" : theme.optString("mode", "system");
        boolean nightNow = (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean dark = "dark".equals(mode) || ("system".equals(mode) && nightNow);
        JSONObject palette = theme == null ? null : theme.optJSONObject(dark ? "dark" : "light");
        if (palette == null && theme != null) palette = theme.optJSONObject(dark ? "light" : "dark");
        String corners = theme == null ? "medium" : theme.optString("corners", "medium");
        float opacity = theme == null ? 1f : (float) Math.max(0, Math.min(1, theme.optDouble("opacity", 1)));
        return new Theme(palette, dark, corners, opacity);
    }

    /** The colour for a view's tone. */
    int tone(String tone) {
        if (tone == null) return accent;
        switch (tone) {
            case "on":
                return lightOn;
            case "off":
            case "unavailable":
                return faint;
            case "heat":
                return heat;
            case "cool":
                return cool;
            case "success":
                return success;
            case "warning":
                return warning;
            case "danger":
                return danger;
            case "info":
                return info;
            case "accent":
            case "neutral":
            default:
                return accent;
        }
    }

    /** `color` at `alpha` (0..1). */
    static int alpha(int color, float alpha) {
        return Color.argb(Math.round(Color.alpha(color) * alpha), Color.red(color), Color.green(color), Color.blue(color));
    }
}
