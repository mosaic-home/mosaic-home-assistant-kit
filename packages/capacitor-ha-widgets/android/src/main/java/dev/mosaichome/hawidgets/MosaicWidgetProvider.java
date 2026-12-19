package dev.mosaichome.hawidgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

import org.json.JSONObject;

/**
 * What every widget type does on the home screen: draw at once from what it last showed, then refresh;
 * redraw when resized; forget its settings when removed. Each type is a subclass (see Providers).
 */
public abstract class MosaicWidgetProvider extends AppWidgetProvider {

    /** The widget type id in @mosaic-home/ha-widgets ("thermostat"). */
    public abstract String type();

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) Refresher.redraw(context, id, null);
        RefreshWorker.now(context, ids);
        RefreshWorker.schedule(context);
        LiveService.sync(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        Refresher.redraw(context, id, null);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) WidgetStore.remove(context, id);
        LiveService.sync(context);
    }

    @Override
    public void onEnabled(Context context) {
        RefreshWorker.schedule(context);
    }

    @Override
    public void onDisabled(Context context) {
        RefreshWorker.schedule(context);
        LiveService.sync(context);
    }

    /** After a backup is restored onto a new phone, widgets come back with new ids: move their settings. */
    @Override
    public void onRestored(Context context, int[] oldIds, int[] newIds) {
        for (int i = 0; i < Math.min(oldIds.length, newIds.length); i++) {
            JSONObject widget = WidgetStore.widget(context, oldIds[i]);
            if (widget == null) continue;
            WidgetStore.setWidget(context, newIds[i], widget);
            WidgetStore.remove(context, oldIds[i]);
        }
    }
}
