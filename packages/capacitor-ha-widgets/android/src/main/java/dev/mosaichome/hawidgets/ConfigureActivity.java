package dev.mosaichome.hawidgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

/**
 * The launcher opens this when someone places a widget (or reconfigures one): the app's own pages, in
 * a window of their own, where the app asks `takeConfigureRequest()` and answers with
 * `finishConfigure()`. Backing out leaves no widget behind.
 */
public class ConfigureActivity extends BridgeActivity {

    static volatile ConfigureActivity current;

    int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    String type = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Intent intent = getIntent();
        widgetId = intent == null ? AppWidgetManager.INVALID_APPWIDGET_ID
                : intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        AppWidgetProviderInfo info = widgetId == AppWidgetManager.INVALID_APPWIDGET_ID ? null : AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        type = info == null ? null : Providers.typeOf(info.provider.getClassName());
        current = this;
        super.onCreate(savedInstanceState);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) finish();
    }

    /** Whether the request still stands: the page asks again after a reload, until this window closes. */
    boolean take() {
        return !isFinishing();
    }

    void done(boolean saved) {
        if (saved) setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }

    @Override
    public void onDestroy() {
        if (current == this) current = null;
        super.onDestroy();
    }
}
