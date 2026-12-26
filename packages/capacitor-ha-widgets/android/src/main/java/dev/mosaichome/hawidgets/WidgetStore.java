package dev.mosaichome.hawidgets;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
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
        prefs(context).edit().putString("v." + widgetId, view.toString()).putLong("t." + widgetId, System.currentTimeMillis()).remove("f." + widgetId).apply();
    }

    public static long viewTime(Context context, int widgetId) {
        return prefs(context).getLong("t." + widgetId, 0);
    }

    /** Whether the last refresh failed (the view kept is older than it); cleared by the next view drawn. */
    public static boolean failed(Context context, int widgetId) {
        return prefs(context).getLong("f." + widgetId, 0) > 0;
    }

    public static void setFailed(Context context, int widgetId) {
        prefs(context).edit().putLong("f." + widgetId, System.currentTimeMillis()).apply();
    }

    /** The assistant's last answer for an Ask widget: {text, at, failed}. */
    public static JSONObject answer(Context context, int widgetId) {
        return json(prefs(context).getString("a." + widgetId, null));
    }

    public static void setAnswer(Context context, int widgetId, JSONObject answer) {
        prefs(context).edit().putString("a." + widgetId, answer.toString()).apply();
    }

    public static void remove(Context context, int widgetId) {
        prefs(context).edit().remove("w." + widgetId).remove("v." + widgetId).remove("t." + widgetId).remove("a." + widgetId).remove("n." + widgetId).remove("f." + widgetId).apply();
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

    /** Minutes between background refreshes (15, WorkManager's shortest, unless the app chose another); 0 turns them off. */
    public static int interval(Context context) {
        return prefs(context).getInt("interval", 15);
    }

    public static void setInterval(Context context, int minutes) {
        prefs(context).edit().putInt("interval", minutes).apply();
    }

    /** What a widget needed fetched at its last refresh (the engine's needs), for working out what it listens to. */
    public static JSONArray needs(Context context, int widgetId) {
        String raw = prefs(context).getString("n." + widgetId, null);
        if (raw == null) return null;
        try {
            return new JSONArray(raw);
        } catch (Exception e) {
            return null;
        }
    }

    /** Keeps a widget's needs; true when they differ from what was kept before. */
    public static boolean setNeeds(Context context, int widgetId, JSONArray needs) {
        String raw = needs.toString();
        if (raw.equals(prefs(context).getString("n." + widgetId, null))) return false;
        prefs(context).edit().putString("n." + widgetId, raw).apply();
        return true;
    }

    /** Whether "live while the screen is on" is turned on (off unless the person turns it on). */
    public static boolean live(Context context) {
        return prefs(context).getBoolean("live", false);
    }

    public static void setLive(Context context, boolean on) {
        prefs(context).edit().putBoolean("live", on).apply();
    }

    /** Whether taps that change something ask first (off unless the person turns it on). */
    public static boolean confirm(Context context) {
        return prefs(context).getBoolean("confirm", false);
    }

    public static void setConfirm(Context context, boolean on) {
        prefs(context).edit().putBoolean("confirm", on).apply();
    }

    /**
     * Live mode's own counters since they were last cleared: {bytesIn, bytesOut, connectedMs, connects, events,
     * redraws, since}. Bytes are the WebSocket's on the wire, without TLS overhead or the REST refreshes.
     */
    public static JSONObject liveStats(Context context) {
        JSONObject stats = json(prefs(context).getString("live.stats", null));
        return stats != null ? stats : clearedStats();
    }

    private static JSONObject clearedStats() {
        try {
            return new JSONObject().put("bytesIn", 0L).put("bytesOut", 0L).put("connectedMs", 0L).put("connects", 0)
                    .put("events", 0).put("redraws", 0).put("since", System.currentTimeMillis());
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static synchronized void addLiveStats(Context context, long bytesIn, long bytesOut, long connectedMs, int connects, int events, int redraws) {
        JSONObject stats = liveStats(context);
        try {
            stats.put("bytesIn", stats.optLong("bytesIn") + bytesIn)
                    .put("bytesOut", stats.optLong("bytesOut") + bytesOut)
                    .put("connectedMs", stats.optLong("connectedMs") + connectedMs)
                    .put("connects", stats.optInt("connects") + connects)
                    .put("events", stats.optInt("events") + events)
                    .put("redraws", stats.optInt("redraws") + redraws);
        } catch (Exception ignored) {
            // Plain numbers: cannot fail.
        }
        prefs(context).edit().putString("live.stats", stats.toString()).apply();
    }

    static synchronized void clearLiveStats(Context context) {
        prefs(context).edit().putString("live.stats", clearedStats().toString()).apply();
    }
}
