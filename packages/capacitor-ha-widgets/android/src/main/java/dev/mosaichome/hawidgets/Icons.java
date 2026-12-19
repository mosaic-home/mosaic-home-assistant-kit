package dev.mosaichome.hawidgets;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;

import androidx.core.graphics.PathParser;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Material Design Icons by name, drawn white into bitmaps that the widget tints with its theme. The
 * paths come from the @mdi/js package, written into the assets at build time ("name\tpath" lines), so
 * an entity's own icon ("mdi:sofa") shows as it does in Home Assistant.
 */
final class Icons {

    private static final String FILE = "mhw-icons.txt";
    private static Map<String, String> paths;
    private static final Map<String, Bitmap> cache = new HashMap<>();

    private Icons() {}

    private static synchronized Map<String, String> paths(Context context) {
        if (paths != null) return paths;
        Map<String, String> loaded = new HashMap<>(8192);
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(context.getAssets().open(FILE), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                int tab = line.indexOf('\t');
                if (tab > 0) loaded.put(line.substring(0, tab), line.substring(tab + 1));
            }
        } catch (Exception ignored) {
            // No icons: widgets still draw their texts.
        }
        paths = loaded;
        return paths;
    }

    /** "lightbulb-on" (or "mdi:lightbulb-on") → "LightbulbOn", the key the icon file uses. */
    static String key(String name) {
        String bare = name != null && name.startsWith("mdi:") ? name.substring(4) : (name == null ? "" : name);
        StringBuilder out = new StringBuilder(bare.length());
        boolean upper = true;
        for (int i = 0; i < bare.length(); i++) {
            char c = bare.charAt(i);
            if (c == '-') {
                upper = true;
                continue;
            }
            out.append(upper ? Character.toUpperCase(c) : c);
            upper = false;
        }
        return out.toString();
    }

    /** The icon at `sizePx`, white on transparent; a question mark for unknown names. */
    static synchronized Bitmap bitmap(Context context, String name, int sizePx) {
        String iconKey = key(name);
        String key = iconKey + "@" + sizePx;
        Bitmap cached = cache.get(key);
        if (cached != null && !cached.isRecycled()) return cached;
        String data = paths(context).get(iconKey);
        if (data == null) data = paths(context).get("HelpCircleOutline");
        Bitmap bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        if (data != null) {
            try {
                Path path = PathParser.createPathFromPathData(data);
                Matrix scale = new Matrix();
                scale.setScale(sizePx / 24f, sizePx / 24f);
                path.transform(scale);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                paint.setColor(Color.WHITE);
                paint.setStyle(Paint.Style.FILL);
                new Canvas(bitmap).drawPath(path, paint);
            } catch (RuntimeException ignored) {
                // A path the parser can't read: an empty icon.
            }
        }
        if (cache.size() > 200) cache.clear();
        cache.put(key, bitmap);
        return bitmap;
    }
}
