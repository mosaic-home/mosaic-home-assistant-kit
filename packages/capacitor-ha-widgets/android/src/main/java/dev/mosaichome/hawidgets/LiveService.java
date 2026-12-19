package dev.mosaichome.hawidgets;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

import dev.mosaichome.ha.HaRest;
import dev.mosaichome.ha.WebSocketClient;

/**
 * "Live while the screen is on": a foreground service the person turns on in the app. While the screen is
 * on it keeps one WebSocket to Home Assistant, subscribed to the entities placed widgets show, and redraws
 * only the widgets a change affects. With the screen off it closes the connection and does no work; it
 * stays only to hear the screen come back on, because Android 12 and later don't let an app in the
 * background start a foreground service again by itself. It ends when the mode is turned off, on sign-out,
 * or when no placed widget listens to anything. Its notification (low importance, its own channel) opens
 * the app's setting to turn it off.
 */
public class LiveService extends Service {

    static final String CHANNEL = "mosaic_widgets_live";
    static final int NOTIFICATION_ID = 0x4D485721;
    /** Extra on the intent that opens the app from the notification: "live" (the setting to turn it off). */
    public static final String EXTRA_OPEN = "dev.mosaichome.hawidgets.OPEN";

    private static final int CONNECT_TIMEOUT_MS = 10_000;
    /** A silent connection is given up after this long; pings every 30 s keep a healthy one talking. */
    private static final int READ_TIMEOUT_MS = 75_000;
    private static final long PING_MS = 30_000;

    private static volatile LiveService running;
    private static volatile boolean connected;

    private final Object lock = new Object();
    private final Backoff backoff = new Backoff();
    private final SecureRandom random = new SecureRandom();
    private volatile boolean screenOn;
    private volatile boolean stopping;
    private volatile String subscribed;
    private volatile WebSocketClient socket;
    private Thread worker;
    private BroadcastReceiver screen;
    private ConnectivityManager.NetworkCallback network;

    /** Whether the live connection is up and subscribed (other paths then leave redraws to it). */
    static boolean isConnected() {
        return connected;
    }

    static boolean isRunning() {
        return running != null;
    }

    private static boolean screenOn(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return power == null || power.isInteractive();
    }

    private static LiveMode.State decide(Context context, Map<Integer, Listeners.Listens> listens, boolean screenOn) {
        return LiveMode.decide(WidgetStore.live(context), WidgetStore.account(context) != null, LiveUpdates.listening(listens).length, screenOn);
    }

    /**
     * Brings the service in line with the setting, the account, the placed widgets and the screen: starts,
     * reconnects with a new subscription, or stops it. Call after any of those change. Starting is refused
     * while the app is in the background (Android 12+); a tap on a widget, the app or a restart tries again.
     */
    static void sync(Context context) {
        Context app = context.getApplicationContext();
        LiveService service = running;
        if (service != null && !service.stopping) {
            service.reconsider();
            return;
        }
        if (decide(app, LiveUpdates.listens(app), screenOn(app)) == LiveMode.State.OFF) return;
        try {
            app.startForegroundService(new Intent(app, LiveService.class));
        } catch (RuntimeException notAllowedNow) {
            // ForegroundServiceStartNotAllowedException (an IllegalStateException) from the background on Android
            // 12+: the next tap on a widget, the app or a restart starts it.
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        screenOn = screenOn(this);
        screen = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                screenOn = !Intent.ACTION_SCREEN_OFF.equals(intent.getAction());
                reconsider();
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen, filter);
        ConnectivityManager connectivity = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivity != null) {
            network = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network n) {
                    // A network is back: try at once instead of waiting out the backoff.
                    backoff.reset();
                    wake();
                }
            };
            try {
                connectivity.registerDefaultNetworkCallback(network);
            } catch (RuntimeException e) {
                network = null;
            }
        }
    }

    private void startInForeground() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && manager.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Live widgets", NotificationManager.IMPORTANCE_MIN);
            channel.setDescription("Shown while widgets update live with the screen on");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.enableVibration(false);
            manager.createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = null;
        if (open != null) {
            open.putExtra(EXTRA_OPEN, "live").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            tap = PendingIntent.getActivity(this, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        }
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.mhw_ic_live)
                .setContentTitle("Widgets update live while the screen is on")
                .setOngoing(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setVisibility(Notification.VISIBILITY_SECRET);
        if (tap != null) builder.setContentIntent(tap);
        Notification notification = builder.build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTIFICATION_ID, notification);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Every start asked with startForegroundService must reach startForeground, even one that arrives while
        // a stop is under way (it cancels the stop).
        stopping = false;
        startInForeground();
        reconsider();
        // Not restarted by the system after it ends the process: the next tap, app start or boot starts it.
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** Applies the rule: stop, idle with the screen off, or keep the connection with the right subscription. */
    void reconsider() {
        if (stopping) return;
        Map<Integer, Listeners.Listens> listens = LiveUpdates.listens(this);
        switch (decide(this, listens, screenOn)) {
            case OFF:
                stopping = true;
                disconnect();
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf();
                break;
            case IDLE:
                disconnect();
                break;
            case LIVE:
            default:
                String wanted = subscriptionKey(listens);
                if (subscribed != null && !subscribed.equals(wanted)) {
                    // The placed widgets changed: subscribe again for the new set of entities.
                    closeSocket();
                }
                ensureWorker();
                break;
        }
    }

    private static String subscriptionKey(Map<Integer, Listeners.Listens> listens) {
        Set<String> entities = Listeners.subscription(listens.values());
        return entities == null ? "*" : String.join(",", entities);
    }

    private void ensureWorker() {
        synchronized (lock) {
            if (worker != null && worker.isAlive()) {
                lock.notifyAll();
                return;
            }
            worker = new Thread(this::work, "mosaic-widgets-live");
            worker.start();
        }
    }

    private void wake() {
        synchronized (lock) {
            lock.notifyAll();
        }
    }

    private boolean wantLive() {
        return !stopping && screenOn && decide(this, LiveUpdates.listens(this), true) == LiveMode.State.LIVE;
    }

    private void disconnect() {
        closeSocket();
        wake();
    }

    /** Closing sends a close frame, which is network I/O: never on the main thread, where the receivers run. */
    private void closeSocket() {
        WebSocketClient current = socket;
        if (current != null) LiveUpdates.TIMER.execute(current::close);
    }

    /** The worker: connect, listen until the link fails or the screen goes off, wait out the backoff, repeat. */
    private void work() {
        while (wantLive()) {
            boolean gotThrough = false;
            try {
                gotThrough = session();
            } catch (Exception ignored) {
                // Unreachable, refused or dropped: try again after the backoff.
            }
            if (!wantLive()) break;
            // A connection that got through starts the backoff again from its first step (about a second).
            if (gotThrough) backoff.reset();
            long wait = backoff.next(random.nextDouble());
            synchronized (lock) {
                try {
                    // Woken early by a network coming back, the screen coming on or a new set of widgets.
                    lock.wait(wait);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
    }

    /** One connection, from opening to its end. True when it was authenticated and subscribed. */
    private boolean session() throws Exception {
        JSONObject account = WidgetStore.account(this);
        if (account == null) return false;
        HaRest.Session rest = HaRest.connectSecureFirst(this, account.optString("accountId"), account.optJSONArray("urls"), account.optString("clientId"));
        String url = HaRest.webSocketUrl(rest);
        if (url == null) return false;
        Map<Integer, Listeners.Listens> listens = LiveUpdates.listens(this);
        Set<String> entities = Listeners.subscription(listens.values());
        if (entities != null && entities.isEmpty()) return false;
        long openedAt = System.currentTimeMillis();
        WebSocketClient client = WebSocketClient.open(url, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
        socket = client;
        boolean subscribedOk = false;
        int events = 0;
        int redraws = 0;
        ScheduledFuture<?> pinger = null;
        try {
            if (!wantLive()) return false;
            JSONObject hello = new JSONObject(nonNull(client.receive()));
            if (!"auth_required".equals(hello.optString("type"))) return false;
            // The token goes only to this socket, at the base it was issued for (HaRest.webSocketUrl).
            client.send(new JSONObject().put("type", "auth").put("access_token", rest.token).toString());
            JSONObject auth = new JSONObject(nonNull(client.receive()));
            if (!"auth_ok".equals(auth.optString("type"))) return false;
            JSONObject subscribe = new JSONObject().put("id", 1).put("type", "subscribe_entities");
            if (entities != null) subscribe.put("entity_ids", new JSONArray(entities));
            client.send(subscribe.toString());
            subscribed = subscriptionKey(listens);
            int[] nextId = {2};
            pinger = LiveUpdates.TIMER.scheduleWithFixedDelay(() -> {
                try {
                    synchronized (nextId) {
                        client.send(new JSONObject().put("id", nextId[0]++).put("type", "ping").toString());
                    }
                } catch (Exception e) {
                    client.close();
                }
            }, PING_MS, PING_MS, TimeUnit.MILLISECONDS);
            boolean first = true;
            // Setting, account and widget changes go through reconsider(), which closes this socket when needed.
            while (!stopping && screenOn) {
                String text = client.receive();
                if (text == null) break;
                JSONObject message = new JSONObject(text);
                String type = message.optString("type");
                if ("result".equals(type) && message.optInt("id") == 1) {
                    if (!message.optBoolean("success")) return false;
                    subscribedOk = true;
                    connected = true;
                    continue;
                }
                if (!"event".equals(type) || message.optInt("id") != 1) continue;
                JSONObject event = message.optJSONObject("event");
                if (event == null) continue;
                events++;
                if (first) {
                    // The first event is every subscribed entity as it is now: bring every listening widget up to date.
                    first = false;
                    subscribedOk = true;
                    connected = true;
                    int[] all = LiveUpdates.listening(LiveUpdates.listens(this));
                    LiveUpdates.redraw(this, all);
                    redraws += all.length;
                    continue;
                }
                redraws += LiveUpdates.changed(this, changedIds(event));
            }
            return subscribedOk;
        } finally {
            connected = false;
            if (pinger != null) pinger.cancel(false);
            client.close();
            if (socket == client) socket = null;
            subscribed = null;
            WidgetStore.addLiveStats(this, client.bytesIn(), client.bytesOut(), System.currentTimeMillis() - openedAt, 1, events, redraws);
        }
    }

    private static String nonNull(String text) throws java.io.IOException {
        if (text == null) throw new java.io.IOException("Closed");
        return text;
    }

    /** The entity ids a subscribe_entities event names: added ("a"), changed ("c") or removed ("r"). */
    static List<String> changedIds(JSONObject event) {
        List<String> ids = new ArrayList<>();
        for (String key : new String[] {"a", "c"}) {
            JSONObject part = event.optJSONObject(key);
            if (part == null) continue;
            for (Iterator<String> it = part.keys(); it.hasNext(); ) ids.add(it.next());
        }
        JSONArray removed = event.optJSONArray("r");
        if (removed != null) {
            for (int i = 0; i < removed.length(); i++) ids.add(removed.optString(i));
        }
        return ids;
    }

    @Override
    public void onDestroy() {
        stopping = true;
        if (running == this) running = null;
        connected = false;
        closeSocket();
        wake();
        if (screen != null) {
            try {
                unregisterReceiver(screen);
            } catch (RuntimeException ignored) {
                // Not registered.
            }
        }
        ConnectivityManager connectivity = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivity != null && network != null) {
            try {
                connectivity.unregisterNetworkCallback(network);
            } catch (RuntimeException ignored) {
                // Not registered.
            }
        }
        super.onDestroy();
    }
}
