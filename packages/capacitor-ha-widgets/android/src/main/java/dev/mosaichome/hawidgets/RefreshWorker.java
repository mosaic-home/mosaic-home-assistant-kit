package dev.mosaichome.hawidgets;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/** Refreshes widgets in the background: on a schedule, and when the home screen asks. */
public class RefreshWorker extends Worker {

    private static final String PERIODIC = "mosaic-widgets-refresh";
    private static final String NOW = "mosaic-widgets-refresh-now";

    public RefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        int[] ids = getInputData().getIntArray("ids");
        Refresher.refresh(getApplicationContext(), ids == null || ids.length == 0 ? null : ids);
        return Result.success();
    }

    private static Constraints online() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    /** Refreshes soon, even if the app's process is ended meanwhile. */
    static void now(Context context, int[] ids) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(RefreshWorker.class)
                .setConstraints(online())
                .setInputData(new Data.Builder().putIntArray("ids", ids == null ? new int[0] : ids).build())
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, request);
    }

    /** Refreshes one widget once after a delay (a timer's end), replacing an earlier such refresh for it. */
    static void after(Context context, int widgetId, long delayMs) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(RefreshWorker.class)
                .setConstraints(online())
                .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                .setInputData(new Data.Builder().putIntArray("ids", new int[] {widgetId}).build())
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(NOW + "-at-" + widgetId, ExistingWorkPolicy.REPLACE, request);
    }

    /** Refreshes the given widgets (null: all) once, late after a tap; a newer tap's late refresh replaces it. */
    static void late(Context context, int[] ids, long delayMs) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(RefreshWorker.class)
                .setConstraints(online())
                .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                .setInputData(new Data.Builder().putIntArray("ids", ids == null ? new int[0] : ids).build())
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(NOW + "-late", ExistingWorkPolicy.REPLACE, request);
    }

    /** Keeps the background schedule in line with the chosen interval and whether any widget is placed. */
    static void schedule(Context context) {
        int minutes = WidgetStore.interval(context);
        WorkManager work = WorkManager.getInstance(context);
        if (minutes <= 0 || Refresher.placedIds(context).length == 0) {
            work.cancelUniqueWork(PERIODIC);
            return;
        }
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(RefreshWorker.class, Math.max(15, minutes), TimeUnit.MINUTES)
                .setConstraints(online())
                .build();
        work.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, request);
    }
}
