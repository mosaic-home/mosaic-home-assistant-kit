package dev.mosaichome.hawidgets;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import dev.mosaichome.ha.HaRest;

/**
 * Brings widgets up to date: asks the engine what each needs, fetches it from Home Assistant, asks
 * the engine what to show, keeps that view and draws it. Failures keep the last view, with a note.
 * One refresh at a time.
 */
final class Refresher {

    private static final Object LOCK = new Object();
    static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private Refresher() {}

    /** Every placed widget of this app, across all widget types. */
    static int[] placedIds(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        Set<Integer> ids = new LinkedHashSet<>();
        for (Class<?> provider : Providers.ALL) {
            for (int id : manager.getAppWidgetIds(new ComponentName(context, provider))) ids.add(id);
        }
        int[] out = new int[ids.size()];
        int i = 0;
        for (int id : ids) out[i++] = id;
        return out;
    }

    static JSONObject context(JSONObject account) {
        JSONObject context = new JSONObject();
        try {
            context.put("now", System.currentTimeMillis());
            context.put("locale", Locale.getDefault().toLanguageTag());
            context.put("temperatureUnit", account == null ? "°C" : account.optString("temperatureUnit", "°C"));
            String lengthUnit = account == null ? "" : account.optString("lengthUnit", "");
            if (!lengthUnit.isEmpty()) context.put("lengthUnit", lengthUnit);
        } catch (Exception ignored) {
            // Plain values: cannot fail.
        }
        return context;
    }

    /** What an unconfigured widget shows. */
    private static JSONObject setupView() {
        try {
            return new JSONObject()
                    .put("type", "")
                    .put("layout", "tile")
                    .put("status", "missing")
                    .put("title", "Set up")
                    .put("icon", "widgets-outline")
                    .put("tone", "neutral")
                    .put("value", "")
                    .put("message", "Tap to choose what to show")
                    .put("controls", new JSONArray())
                    .put("tap", new JSONObject().put("kind", "open-app"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /**
     * Draws a widget from its last view, without asking Home Assistant. `notice` (a problem, in the warning colour)
     * replaces the detail line; without one, a widget whose last refresh failed, or whose content is older than its
     * schedule allows (see `Staleness`), says when it was last updated.
     */
    static void redraw(Context context, int widgetId, String notice) {
        JSONObject widget = WidgetStore.widget(context, widgetId);
        JSONObject view = widget == null ? setupView() : WidgetStore.view(context, widgetId);
        boolean warns = true;
        if (notice == null && widget != null && view != null) {
            long at = WidgetStore.viewTime(context, widgetId);
            long now = System.currentTimeMillis();
            int interval = WidgetStore.interval(context);
            boolean live = WidgetStore.live(context);
            if (WidgetStore.failed(context, widgetId) || Staleness.isStale(now, at, interval, live, LiveService.isConnected())) {
                FailureNotice stale = FailureNotice.of(false, true, clock(context, at), null);
                notice = stale.text;
                warns = stale.warns;
            } else if (at > 0 && Staleness.staleAt(at, interval, live) > now) {
                // Drawn from a current view: draw it again, with the label, when it stops being current.
                RefreshWorker.staleRedraw(context, widgetId, Staleness.staleAt(at, interval, live) - now);
            }
        }
        if (view == null) view = loadingView(widget);
        AppWidgetManager.getInstance(context).updateAppWidget(widgetId, Renderer.render(context, widgetId, widget, view, notice, warns));
    }

    /**
     * A refresh failed: a real sign-out asks to sign in again; anything else (no network, a timeout, a 5xx) keeps
     * the last content with "Updated 14:46", or says what went wrong when there is no content yet.
     */
    static void failed(Context context, int widgetId, HaRest.Failure failure) {
        if (failure.signedOut) {
            redraw(context, widgetId, FailureNotice.SIGN_IN_AGAIN);
            return;
        }
        if (WidgetStore.widget(context, widgetId) != null && WidgetStore.view(context, widgetId) != null) {
            WidgetStore.setFailed(context, widgetId);
            redraw(context, widgetId, null);
        } else {
            redraw(context, widgetId, FailureNotice.of(false, false, "", failure.getMessage()).text);
        }
    }

    /** A moment as the phone shows clock times (12- or 24-hour as set), or "" for none. */
    private static String clock(Context context, long at) {
        if (at <= 0) return "";
        return android.text.format.DateFormat.getTimeFormat(context).format(new java.util.Date(at));
    }

    private static JSONObject loadingView(JSONObject widget) {
        JSONObject view = setupView();
        try {
            JSONObject config = widget == null ? null : widget.optJSONObject("config");
            String name = config == null ? "" : config.optString("name", "");
            view.put("title", name.isEmpty() ? "Loading…" : name).put("message", "").put("icon", "timer-sand").put("tap", new JSONObject().put("kind", "refresh"));
        } catch (Exception ignored) {
            // Keep the setup view.
        }
        return view;
    }

    static void refreshAsync(Context context, int[] ids) {
        Context app = context.getApplicationContext();
        EXECUTOR.execute(() -> refresh(app, ids));
    }

    /** Fetches and draws the widgets (all placed ones when `ids` is null). Blocks: call off the main thread. */
    static void refresh(Context context, int[] ids) {
        synchronized (LOCK) {
            int[] targets = ids != null ? ids : placedIds(context);
            if (targets.length == 0) return;
            JSONObject account = WidgetStore.account(context);
            if (account == null) {
                for (int id : targets) redraw(context, id, "Open the app to sign in");
                return;
            }
            List<Integer> configured = new ArrayList<>();
            for (int id : targets) {
                if (WidgetStore.widget(context, id) == null) redraw(context, id, null);
                else configured.add(id);
            }
            if (configured.isEmpty()) return;
            JSONObject engineContext = context(account);
            boolean needsChanged = false;
            try (Engine engine = Engine.open(context)) {
                Map<Integer, JSONArray> needs = new HashMap<>();
                int states = 0;
                for (int id : configured) {
                    JSONArray list = engine.needs(WidgetStore.widget(context, id).optJSONObject("config"), engineContext);
                    needs.put(id, list);
                    // Kept so live updates know which entity changes this widget is about.
                    needsChanged |= WidgetStore.setNeeds(context, id, list);
                    states += Fetcher.stateCount(list);
                }
                HaRest.Session session = HaRest.connect(context, account.optString("accountId"), account.optJSONArray("urls"), account.optString("clientId"));
                Fetcher fetcher = new Fetcher(context, session);
                if (states > 3) fetcher.preloadStates();
                for (int id : configured) {
                    try {
                        draw(context, engine, fetcher, id, needs.get(id), engineContext);
                    } catch (HaRest.Failure failure) {
                        if (failure.signedOut) throw failure;
                        failed(context, id, failure);
                    }
                }
            } catch (HaRest.Failure failure) {
                for (int id : configured) failed(context, id, failure);
            } catch (Engine.Unavailable unavailable) {
                for (int id : configured) redraw(context, id, unavailable.getMessage());
            } catch (RuntimeException e) {
                for (int id : configured) failed(context, id, new HaRest.Failure("Couldn't update", false));
            }
            // What the widgets listen to changed: the live connection subscribes again.
            if (needsChanged) LiveService.sync(context);
        }
    }

    private static void draw(Context context, Engine engine, Fetcher fetcher, int id, JSONArray needs, JSONObject engineContext)
            throws HaRest.Failure, Engine.Unavailable {
        JSONObject widget = WidgetStore.widget(context, id);
        if (widget == null) return;
        JSONObject data = fetcher.fetch(id, needs);
        JSONObject view = engine.build(widget.optJSONObject("config"), data, engineContext);
        int maxPx = Math.round(context.getResources().getDisplayMetrics().widthPixels * 0.9f);
        JSONObject picture = view.optJSONObject("picture");
        if (picture != null) Pictures.fetch(context, fetcher.session(), id, "main", picture, Math.min(maxPx, 900));
        JSONObject avatar = view.optJSONObject("avatar");
        JSONObject face = avatar == null ? null : avatar.optJSONObject("picture");
        if (face != null) {
            int facePx = Math.round(140 * context.getResources().getDisplayMetrics().density);
            Pictures.fetch(context, fetcher.session(), id, Pictures.avatarSlot(face), face, Math.min(facePx, 480));
        }
        JSONArray rows = view.optJSONArray("rows");
        if (rows != null) {
            for (int i = 0; i < Math.min(rows.length(), 12); i++) {
                JSONObject row = rows.optJSONObject(i);
                JSONObject rowPicture = row == null ? null : row.optJSONObject("picture");
                if (rowPicture != null) Pictures.fetch(context, fetcher.session(), id, "row-" + row.optString("id"), rowPicture, 128);
            }
        }
        WidgetStore.setView(context, id, view);
        AppWidgetManager.getInstance(context).updateAppWidget(id, Renderer.render(context, id, widget, view, null));
        RefreshWorker.staleRedraw(context, id, Staleness.staleAt(System.currentTimeMillis(), WidgetStore.interval(context), WidgetStore.live(context)) - System.currentTimeMillis());
        // A running timer counts down on the widget by itself; one refresh just after it ends shows what follows.
        long countdown = view.optLong("countdown", 0);
        long left = countdown - System.currentTimeMillis();
        if (left > 0) RefreshWorker.after(context, id, left + 1_500);
    }
}
