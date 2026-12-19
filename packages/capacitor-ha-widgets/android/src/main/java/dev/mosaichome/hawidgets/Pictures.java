package dev.mosaichome.hawidgets;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;

import dev.mosaichome.ha.HaRest;

/**
 * Pictures a widget shows (a camera's image, media artwork, people's photos): fetched during a refresh,
 * scaled down to what the widget needs, and kept in the app's cache so a redraw needs no network.
 */
final class Pictures {

    private Pictures() {}

    private static File dir(Context context) {
        File dir = new File(context.getCacheDir(), "widget-pictures");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private static File file(Context context, int widgetId, String slot) {
        return new File(dir(context), widgetId + "-" + slot.replaceAll("[^A-Za-z0-9_.-]", "_") + ".jpg");
    }

    /** Fetches a view's picture (`{kind: camera|url, …}`) into the widget's slot. Failures keep the old one. */
    static void fetch(Context context, HaRest.Session session, int widgetId, String slot, JSONObject picture, int maxPx) {
        if (picture == null) return;
        try {
            byte[] bytes = "camera".equals(picture.optString("kind"))
                    ? HaRest.cameraImage(session, picture.getString("entityId"))
                    : HaRest.picture(session, picture.getString("url"));
            Bitmap bitmap = decode(bytes, maxPx);
            if (bitmap == null) return;
            try (FileOutputStream out = new FileOutputStream(file(context, widgetId, slot))) {
                bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
            }
            bitmap.recycle();
        } catch (Exception ignored) {
            // The widget keeps the picture it had.
        }
    }

    /** The slot for a person's photo, one per address: after a change of person the old face is never shown. */
    static String avatarSlot(JSONObject picture) {
        return "avatar-" + Integer.toHexString(picture.optString("url").hashCode());
    }

    /** The slot's picture, or null. */
    static Bitmap load(Context context, int widgetId, String slot, int maxPx) {
        File file = file(context, widgetId, slot);
        if (!file.exists()) return null;
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), bounds);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sample(bounds.outWidth, bounds.outHeight, maxPx);
        return BitmapFactory.decodeFile(file.getPath(), options);
    }

    private static Bitmap decode(byte[] bytes, int maxPx) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0) return null;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sample(bounds.outWidth, bounds.outHeight, maxPx);
        Bitmap decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (decoded == null) return null;
        int longest = Math.max(decoded.getWidth(), decoded.getHeight());
        if (longest <= maxPx) return decoded;
        float scale = maxPx / (float) longest;
        Bitmap scaled = Bitmap.createScaledBitmap(decoded, Math.round(decoded.getWidth() * scale), Math.round(decoded.getHeight() * scale), true);
        if (scaled != decoded) decoded.recycle();
        return scaled;
    }

    private static int sample(int width, int height, int maxPx) {
        int sample = 1;
        while (Math.max(width, height) / (sample * 2) >= maxPx) sample *= 2;
        return sample;
    }

    static void forget(Context context, int widgetId) {
        File[] files = dir(context).listFiles();
        if (files == null) return;
        for (File file : files) {
            //noinspection ResultOfMethodCallIgnored
            if (file.getName().startsWith(widgetId + "-")) file.delete();
        }
    }
}
