package dev.mosaichome.hawidgets;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * What the home-screen widgets know, in plain preferences (no secrets: tokens stay in SecureStore).
 * The app writes the account and each widget's settings; refreshes write the last view drawn, so a
 * widget can be redrawn at once (a resize, a restart) without asking Home Assistant again.
 */
public final class WidgetStore {

    private static final String PREFS = "mosaic_home_widgets";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONObject json(String raw) {
        if (raw == null) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }

    /** {accountId, urls: [...], clientId, temperatureUnit, lengthUnit?}, or null when signed out. */
    public static JSONObject account(Context context) {
        return json(prefs(context).getString("account", null));
    }

    public static void setAccount(Context context, JSONObject account) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (account == null) editor.remove("account");
        else editor.putString("account", account.toString());
        editor.apply();
    }

    /** {config: WidgetConfig, theme: WidgetTheme}, or null for a widget not set up. */
    public static JSONObject widget(Context context, int widgetId) {
        return json(prefs(context).getString("w." + widgetId, null));
    }

    public static void setWidget(Context context, int widgetId, JSONObject widget) {
        prefs(context).edit().putString("w." + widgetId, widget.toString()).apply();
    }

    public static List<Integer> widgetIds(Context context) {
        List<Integer> ids = new ArrayList<>();
        for (Map.Entry<String, ?> entry : prefs(context).getAll().entrySet()) {
            if (!entry.getKey().startsWith("w.")) continue;
            try {
                ids.add(Integer.parseInt(entry.getKey().substring(2)));
            } catch (NumberFormatException ignored) {
                // Not ours.
            }
        }
        return ids;
    }

    /** The last view drawn and when, for redrawing without a refresh. */
    public static JSONObject view(Context context, int widgetId) {
        return json(prefs(context).getString("v." + widgetId, null));
    }

    public static void setView(Context context, int widgetId, JSONObject view) {
        prefs(context).edit().putString("v." + widgetId, view.toString()).putLong("t." + widgetId, System.currentTimeMillis()).apply();
    }

    public static long viewTime(Context context, int widgetId) {
        return prefs(context).getLong("t." + widgetId, 0);
    }

    /** The assistant's last answer for an Ask widget: {text, at, failed}. */
    public static JSONObject answer(Context context, int widgetId) {
        return json(prefs(context).getString("a." + widgetId, null));
    }

    public static void setAnswer(Context context, int widgetId, JSONObject answer) {
        prefs(context).edit().putString("a." + widgetId, answer.toString()).apply();
    }

    public static void remove(Context context, int widgetId) {
        prefs(context).edit().remove("w." + widgetId).remove("v." + widgetId).remove("t." + widgetId).remove("a." + widgetId).apply();
        Pictures.forget(context, widgetId);
    }

    /** A widget waiting for the launcher to place it (pinned from the app), by request number. */
    public static void setPending(Context context, int request, JSONObject widget) {
        prefs(context).edit().putString("p." + request, widget.toString()).apply();
    }

    public static JSONObject takePending(Context context, int request) {
        JSONObject widget = json(prefs(context).getString("p." + request, null));
        prefs(context).edit().remove("p." + request).apply();
        return widget;
    }

    /** Minutes between background refreshes; 0 turns them off. */
    public static int interval(Context context) {
        return prefs(context).getInt("interval", 30);
    }

    public static void setInterval(Context context, int minutes) {
        prefs(context).edit().putInt("interval", minutes).apply();
    }
}
