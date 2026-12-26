package dev.mosaichome.hawidgets;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;

/**
 * "Ask before acting": a tap on a widget opens this to show one question. Going ahead sends the tap to
 * {@link ActionReceiver} as it would have gone without asking; Cancel, back or a tap outside does nothing.
 */
public class ConfirmActivity extends Activity {

    static final String EXTRA_QUESTION = "dev.mosaichome.hawidgets.QUESTION";
    static final String EXTRA_BUTTON = "dev.mosaichome.hawidgets.BUTTON";

    private AlertDialog dialog;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent intent = getIntent();
        int widgetId = intent.getIntExtra(Renderer.EXTRA_WIDGET, -1);
        String action = intent.getStringExtra(Renderer.EXTRA_ACTION);
        String question = intent.getStringExtra(EXTRA_QUESTION);
        String button = intent.getStringExtra(EXTRA_BUTTON);
        if (widgetId == -1 || action == null || question == null || button == null) {
            finish();
            return;
        }
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int theme = dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert;
        dialog = new AlertDialog.Builder(this, theme)
                .setMessage(question)
                .setNegativeButton("Cancel", null)
                .setPositiveButton(button, (d, which) -> sendBroadcast(Renderer.tapIntent(this, intent.getData(), widgetId, action)))
                .setOnDismissListener(d -> finish())
                .show();
    }

    @Override
    protected void onDestroy() {
        if (dialog != null) {
            dialog.setOnDismissListener(null);
            dialog.dismiss();
        }
        super.onDestroy();
    }
}
