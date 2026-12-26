package dev.mosaichome.hawidgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.security.SecureRandom;

/**
 * The app's side of the home-screen widgets: which account they use, each widget's settings, pinning a
 * new widget from the app, the launcher's "configure" step, and refreshing.
 */
@CapacitorPlugin(
        name = "HomeWidgets",
        permissions = {@Permission(alias = "notifications", strings = {"android.permission.POST_NOTIFICATIONS"})})
public class HomeWidgetsPlugin extends Plugin {

    private static volatile HomeWidgetsPlugin active;

    @Override
    public void load() {
        active = this;
        // The app is in front: the one moment live mode can always (re)start after the system ended it.
        LiveService.sync(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (active == this) active = null;
    }

    /** Widgets changed outside the app's view (one was pinned): tell the page. */
    static void changed() {
        HomeWidgetsPlugin plugin = active;
        if (plugin != null) plugin.notifyListeners("changed", new JSObject());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        int widgetId = intent.getIntExtra(Renderer.EXTRA_WIDGET, -1);
        if (widgetId != -1) {
            JSObject out = new JSObject();
            out.put("widgetId", widgetId);
            notifyListeners("open", out);
        }
        String target = intent.getStringExtra(LiveService.EXTRA_OPEN);
        if (target != null) {
            intent.removeExtra(LiveService.EXTRA_OPEN);
            JSObject out = new JSObject();
            out.put("target", target);
            notifyListeners("open", out);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        LiveService.sync(getContext());
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        JSObject out = new JSObject();
        out.put("engine", Engine.isSupported());
        out.put("pinning", Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported());
        call.resolve(out);
    }

    /**
     * How the launcher draws widgets: {cornerRadius, innerRadius} in dp (its own on Android 12+, Material's
     * before) and, on Android 12+, the phone's palette as widget colours ({palette: {light, dark}}).
     */
    @PluginMethod
    public void launcher(PluginCall call) {
        JSObject out = new JSObject();
        out.put("cornerRadius", Theme.systemRadiusDp(getContext()));
        out.put("innerRadius", Theme.systemInnerRadiusDp(getContext()));
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            JSObject palette = new JSObject();
            palette.put("light", Theme.dynamicPalette(getContext(), false, null));
            palette.put("dark", Theme.dynamicPalette(getContext(), true, null));
            out.put("palette", palette);
        }
        call.resolve(out);
    }

    /** {account: {accountId, urls, clientId, temperatureUnit, lengthUnit?} | null}. */
    @PluginMethod
    public void setAccount(PluginCall call) {
        JSObject account = call.getObject("account");
        WidgetStore.setAccount(getContext(), account);
        Refresher.refreshAsync(getContext(), null);
        RefreshWorker.schedule(getContext());
        // Signing out ends live mode; signing in starts it again when it is turned on.
        LiveService.sync(getContext());
        call.resolve();
    }

    private boolean notificationsAllowed() {
        return Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED;
    }

    private JSObject liveState() {
        JSObject out = new JSObject();
        out.put("on", WidgetStore.live(getContext()));
        out.put("running", LiveService.isRunning());
        out.put("connected", LiveService.isConnected());
        out.put("notifications", notificationsAllowed());
        out.put("stats", WidgetStore.liveStats(getContext()));
        return out;
    }

    /** {on, running, connected, notifications, stats}: "live while the screen is on" and its own counters. */
    @PluginMethod
    public void getLive(PluginCall call) {
        call.resolve(liveState());
    }

    /**
     * {on, clearStats?}: turns "live while the screen is on" on or off. Turning it on asks to show
     * notifications first on Android 13+ (the mode runs either way; without the permission its notification
     * only appears in the system's list of running apps).
     */
    @PluginMethod
    public void setLive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (Boolean.TRUE.equals(call.getBoolean("clearStats", false))) WidgetStore.clearLiveStats(getContext());
        if (on && !notificationsAllowed()) {
            requestPermissionForAlias("notifications", call, "liveAfterPermission");
            return;
        }
        applyLive(call, on);
    }

    @PermissionCallback
    private void liveAfterPermission(PluginCall call) {
        applyLive(call, true);
    }

    private void applyLive(PluginCall call, boolean on) {
        WidgetStore.setLive(getContext(), on);
        LiveService.sync(getContext());
        call.resolve(liveState());
    }

    private JSObject confirmState() {
        JSObject out = new JSObject();
        out.put("on", WidgetStore.confirm(getContext()));
        return out;
    }

    /** {on}: whether taps that change something ask first. */
    @PluginMethod
    public void getConfirm(PluginCall call) {
        call.resolve(confirmState());
    }

    /** {on}: turns "ask before acting" on or off. Every widget is redrawn, as its taps follow the setting. */
    @PluginMethod
    public void setConfirm(PluginCall call) {
        WidgetStore.setConfirm(getContext(), Boolean.TRUE.equals(call.getBoolean("on", false)));
        android.content.Context context = getContext().getApplicationContext();
        Refresher.EXECUTOR.execute(() -> {
            for (int id : Refresher.placedIds(context)) Refresher.redraw(context, id, null);
            call.resolve(confirmState());
        });
    }

    /**
     * {entityIds}: the app's own live connection saw these entities change; widgets showing them redraw. Ignored
     * while live mode's connection is up (it saw the same changes). Resolves with {redrawn}.
     */
    @PluginMethod
    public void statesChanged(PluginCall call) {
        JSArray ids = call.getArray("entityIds");
        java.util.List<String> entityIds = new java.util.ArrayList<>();
        if (ids != null) {
            for (int i = 0; i < ids.length(); i++) {
                String id = ids.optString(i, "");
                if (!id.isEmpty()) entityIds.add(id);
            }
        }
        android.content.Context context = getContext().getApplicationContext();
        JSObject out = new JSObject();
        if (LiveService.isConnected() || entityIds.isEmpty()) {
            out.put("redrawn", 0);
            call.resolve(out);
            return;
        }
        // Reading the widgets' settings touches storage: off the main thread.
        LiveUpdates.TIMER.execute(() -> {
            out.put("redrawn", LiveUpdates.changed(context, entityIds));
            call.resolve(out);
        });
    }

    /** Every placed widget: {widgetId, type, config, theme, view, updatedAt, width, height}. */
    @PluginMethod
    public void list(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        JSArray widgets = new JSArray();
        for (int id : Refresher.placedIds(getContext())) {
            try {
                JSObject item = new JSObject();
                item.put("widgetId", id);
                AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
                item.put("type", info == null ? null : Providers.typeOf(info.provider.getClassName()));
                JSONObject widget = WidgetStore.widget(getContext(), id);
                item.put("config", widget == null ? null : widget.optJSONObject("config"));
                item.put("theme", widget == null ? null : widget.optJSONObject("theme"));
                item.put("view", WidgetStore.view(getContext(), id));
                item.put("updatedAt", WidgetStore.viewTime(getContext(), id));
                Bundle options = manager.getAppWidgetOptions(id);
                item.put("width", options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0));
                item.put("height", options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0));
                widgets.put(item);
            } catch (Exception ignored) {
                // Leave out a widget that can't be read.
            }
        }
        JSObject out = new JSObject();
        out.put("widgets", widgets);
        call.resolve(out);
    }

    private static JSONObject widget(PluginCall call) throws Exception {
        JSObject config = call.getObject("config");
        if (config == null) throw new IllegalArgumentException("config is required");
        JSONObject widget = new JSONObject().put("config", config);
        JSObject theme = call.getObject("theme");
        if (theme != null) widget.put("theme", theme);
        return widget;
    }

    /** {widgetId, config, theme}: new settings for a placed widget; it redraws at once. */
    @PluginMethod
    public void save(PluginCall call) {
        Integer widgetId = call.getInt("widgetId");
        if (widgetId == null) {
            call.reject("widgetId is required");
            return;
        }
        try {
            WidgetStore.setWidget(getContext(), widgetId, widget(call));
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        Refresher.redraw(getContext(), widgetId, null);
        Refresher.refreshAsync(getContext(), new int[] {widgetId});
        call.resolve();
    }

    /** {config, theme}: asks the launcher to add a new widget with these settings. */
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        JSObject out = new JSObject();
        try {
            JSONObject widget = widget(call);
            Class<?> provider = Providers.forType(widget.getJSONObject("config").optString("type"));
            if (provider == null || !manager.isRequestPinAppWidgetSupported()) {
                out.put("requested", false);
                call.resolve(out);
                return;
            }
            int request = new SecureRandom().nextInt(Integer.MAX_VALUE - 1) + 1;
            WidgetStore.setPending(getContext(), request, widget);
            Intent placed = new Intent(getContext(), PinnedReceiver.class).putExtra(PinnedReceiver.EXTRA_REQUEST, request);
            // Mutable: the launcher adds the new widget's id to it.
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent callback = PendingIntent.getBroadcast(getContext(), request, placed, flags);
            out.put("requested", manager.requestPinAppWidget(new ComponentName(getContext(), provider), null, callback));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Couldn't add the widget: " + e.getMessage());
        }
    }

    /** {widgetId?}: refreshes one widget, or all. Resolves when it is done. */
    @PluginMethod
    public void refresh(PluginCall call) {
        Integer widgetId = call.getInt("widgetId");
        android.content.Context context = getContext().getApplicationContext();
        Refresher.EXECUTOR.execute(() -> {
            Refresher.refresh(context, widgetId == null ? null : new int[] {widgetId});
            call.resolve();
        });
    }

    /** {minutes}: how often widgets update in the background (0: only when tapped or the app opens). */
    @PluginMethod
    public void setInterval(PluginCall call) {
        WidgetStore.setInterval(getContext(), call.getInt("minutes", 30));
        RefreshWorker.schedule(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getInterval(PluginCall call) {
        JSObject out = new JSObject();
        out.put("minutes", WidgetStore.interval(getContext()));
        call.resolve(out);
    }

    /** When the launcher opened the app to set up a widget: {widgetId, type}; nulls otherwise. */
    @PluginMethod
    public void takeConfigureRequest(PluginCall call) {
        ConfigureActivity activity = getActivity() instanceof ConfigureActivity ? (ConfigureActivity) getActivity() : null;
        JSObject out = new JSObject();
        if (activity != null && activity.take()) {
            out.put("widgetId", activity.widgetId);
            out.put("type", activity.type);
            JSONObject widget = WidgetStore.widget(getContext(), activity.widgetId);
            if (widget != null && widget.optJSONObject("config") != null) out.put("config", widget.optJSONObject("config"));
            if (widget != null && widget.optJSONObject("theme") != null) out.put("theme", widget.optJSONObject("theme"));
        }
        // No widgetId: not a configure request (JSON leaves out nulls).
        call.resolve(out);
    }

    /** {widgetId, config, theme} saves and places the widget; without config it is cancelled. */
    @PluginMethod
    public void finishConfigure(PluginCall call) {
        ConfigureActivity activity = getActivity() instanceof ConfigureActivity ? (ConfigureActivity) getActivity() : null;
        Integer widgetId = call.getInt("widgetId");
        boolean saved = false;
        if (widgetId != null && call.getObject("config") != null) {
            try {
                WidgetStore.setWidget(getContext(), widgetId, widget(call));
                saved = true;
                Refresher.redraw(getContext(), widgetId, null);
                Refresher.refreshAsync(getContext(), new int[] {widgetId});
                RefreshWorker.schedule(getContext());
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
        }
        call.resolve();
        if (activity != null) {
            boolean result = saved;
            activity.runOnUiThread(() -> activity.done(result));
        }
    }

    /** What opened the app, once: {widgetId} for a widget's tap, {target: "live"} for live mode's notification. */
    @PluginMethod
    public void takeOpenRequest(PluginCall call) {
        Intent intent = getActivity() == null ? null : getActivity().getIntent();
        int widgetId = intent == null ? -1 : intent.getIntExtra(Renderer.EXTRA_WIDGET, -1);
        String target = intent == null ? null : intent.getStringExtra(LiveService.EXTRA_OPEN);
        if (intent != null) {
            intent.removeExtra(Renderer.EXTRA_WIDGET);
            intent.removeExtra(LiveService.EXTRA_OPEN);
        }
        JSObject out = new JSObject();
        if (widgetId != -1) out.put("widgetId", widgetId);
        // "live": the live-mode notification was tapped; the app shows the setting that turns it off.
        if (target != null) out.put("target", target);
        call.resolve(out);
    }
}
