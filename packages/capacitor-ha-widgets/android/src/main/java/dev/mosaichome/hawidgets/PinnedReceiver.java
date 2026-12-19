package dev.mosaichome.hawidgets;

import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/** The launcher placed a widget the app asked it to pin: give it the settings that were waiting. */
public class PinnedReceiver extends BroadcastReceiver {

    static final String EXTRA_REQUEST = "dev.mosaichome.hawidgets.PIN_REQUEST";

    @Override
    public void onReceive(Context context, Intent intent) {
        int widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        int request = intent.getIntExtra(EXTRA_REQUEST, 0);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return;
        JSONObject widget = WidgetStore.takePending(context, request);
        if (widget == null) return;
        WidgetStore.setWidget(context, widgetId, widget);
        Refresher.redraw(context, widgetId, null);
        RefreshWorker.now(context, new int[] {widgetId});
        RefreshWorker.schedule(context);
        LiveService.sync(context);
        HomeWidgetsPlugin.changed();
    }
}
