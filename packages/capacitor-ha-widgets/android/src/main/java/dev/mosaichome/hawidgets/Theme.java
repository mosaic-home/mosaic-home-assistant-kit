package dev.mosaichome.hawidgets;

import android.content.Context;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONObject;

/**
 * A widget's colours, corners and opacity. The app resolves them from a design-system theme and saves
 * them with the widget ({mode, light, dark, corners, opacity, dynamic}); "system" follows the phone's
 * light or dark mode. Colours are "#rrggbb". With "dynamic" set, Android 12 and later take the colours
 * from the phone's own palette (the wallpaper's), keeping the saved status colours; older phones use the
 * saved light and dark palettes.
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
    /** "system" (the launcher's own radius, the default), "sharp", "small", "medium" or "round". */
    final String corners;
    /** 0..1: how solid the background is. */
    final float opacity;
    /** Whether the colours come from the phone's palette. */
    final boolean dynamic;

    private Theme(JSONObject palette, boolean dark, String corners, float opacity, boolean dynamic) {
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
        this.dynamic = dynamic;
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
        boolean nightNow = (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        String mode = theme == null ? "system" : theme.optString("mode", "system");
        return of(context, theme, "dark".equals(mode) || ("system".equals(mode) && nightNow));
    }

    /** Whether the widget follows the phone's light or dark mode (and so is drawn in both). */
    static boolean followsPhone(JSONObject theme) {
        return theme == null || "system".equals(theme.optString("mode", "system"));
    }

    /** The theme in its light or dark colours. */
    static Theme of(Context context, JSONObject theme, boolean dark) {
        JSONObject palette = theme == null ? null : theme.optJSONObject(dark ? "dark" : "light");
        if (palette == null && theme != null) palette = theme.optJSONObject(dark ? "light" : "dark");
        boolean dynamic = theme != null && theme.optBoolean("dynamic", false) && Build.VERSION.SDK_INT >= 31;
        if (dynamic) palette = dynamicPalette(context, dark, palette);
        String corners = theme == null ? "system" : theme.optString("corners", "system");
        float opacity = theme == null ? 1f : (float) Math.max(0, Math.min(1, theme.optDouble("opacity", 1)));
        return new Theme(palette, dark, corners, opacity, dynamic);
    }

    /**
     * The phone's palette (Android 12+) mapped onto the design system's colour roles, light or dark. The
     * status colours (success, warning, danger, info) and heating and cooling stay those of `base`, so an
     * alarm is red and heating orange on every wallpaper. Tones: system_accent1 and system_neutral1/2, 0
     * (white) to 1000 (black).
     */
    static JSONObject dynamicPalette(Context context, boolean dark, JSONObject base) {
        JSONObject palette = new JSONObject();
        try {
            if (base != null) for (String key : new String[] {"success", "warning", "danger", "info", "heat", "cool"}) {
                if (base.has(key)) palette.put(key, base.optString(key));
            }
            if (Build.VERSION.SDK_INT < 31) return palette;
            palette.put("surface", hex(context, dark ? android.R.color.system_neutral1_900 : android.R.color.system_neutral1_50));
            palette.put("raised", hex(context, dark ? android.R.color.system_neutral1_800 : android.R.color.system_neutral1_100));
            palette.put("text", hex(context, dark ? android.R.color.system_neutral1_50 : android.R.color.system_neutral1_900));
            palette.put("muted", hex(context, dark ? android.R.color.system_neutral1_200 : android.R.color.system_neutral1_700));
            palette.put("faint", hex(context, dark ? android.R.color.system_neutral2_500 : android.R.color.system_neutral2_400));
            palette.put("accent", hex(context, dark ? android.R.color.system_accent1_200 : android.R.color.system_accent1_600));
            palette.put("onAccent", hex(context, dark ? android.R.color.system_accent1_800 : android.R.color.system_accent1_0));
            palette.put("lightOn", hex(context, dark ? android.R.color.system_accent1_200 : android.R.color.system_accent1_600));
        } catch (org.json.JSONException ignored) {
            // put() only throws for a null key.
        }
        return palette;
    }

    private static String hex(Context context, int id) {
        return String.format("#%06X", context.getColor(id) & 0xFFFFFF);
    }

    /** Whether `corners` names one of the fixed radii rather than the launcher's own. */
    static boolean isFixedCorners(String corners) {
        return "sharp".equals(corners) || "small".equals(corners) || "medium".equals(corners) || "round".equals(corners);
    }

    /**
     * The launcher's corner radius for widgets, in dp (Android 12+). Older launchers draw widgets with
     * no frame of their own, so the Material default stands in.
     */
    static float systemRadiusDp(Context context) {
        return systemDimenDp(context, Build.VERSION.SDK_INT >= 31 ? android.R.dimen.system_app_widget_background_radius : 0, 16);
    }

    /** The radius for containers inside a widget, in dp (Android 12+), so they nest within the outer corner. */
    static float systemInnerRadiusDp(Context context) {
        return systemDimenDp(context, Build.VERSION.SDK_INT >= 31 ? android.R.dimen.system_app_widget_inner_radius : 0, 8);
    }

    private static float systemDimenDp(Context context, int id, float fallback) {
        if (id == 0) return fallback;
        try {
            Resources resources = context.getResources();
            return resources.getDimension(id) / resources.getDisplayMetrics().density;
        } catch (Resources.NotFoundException e) {
            return fallback;
        }
    }

    /** The colour for a view's tone. */
    int tone(String tone) {
        if (tone == null) return accent;
        switch (tone) {
            case "on":
                return lightOn;
            case "off":
                return faint;
            case "unavailable":
                // Offline is never faint: it must not read as off.
                return warning;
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

    /** `share` (0..1) of `a` and the rest of `b`, channel by channel in sRGB (as CSS `color-mix(in srgb, …)`). */
    static int mix(int a, int b, float share) {
        float rest = 1 - share;
        return Color.argb(
                Math.round(Color.alpha(a) * share + Color.alpha(b) * rest),
                Math.round(Color.red(a) * share + Color.red(b) * rest),
                Math.round(Color.green(a) * share + Color.green(b) * rest),
                Math.round(Color.blue(a) * share + Color.blue(b) * rest));
    }
}
