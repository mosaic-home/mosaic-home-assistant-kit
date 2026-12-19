package dev.mosaichome.hawidgets;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * After the phone starts or the app is updated: puts the background schedule back and starts "live while
 * the screen is on" again when it is turned on (Android allows a foreground service from these broadcasts).
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        RefreshWorker.schedule(context);
        LiveService.sync(context);
    }
}
