package dev.mosaichome.hawidgets;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import dev.mosaichome.ha.HaRest;

/**
 * A tap on a widget: calls the service the view named (then redraws at once, 2 s and 10 s later for
 * devices that report late), redraws, or asks the assistant and shows the answer.
 */
public class ActionReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Renderer.ACTION_TAP.equals(intent.getAction())) return;
        int widgetId = intent.getIntExtra(Renderer.EXTRA_WIDGET, -1);
        String raw = intent.getStringExtra(Renderer.EXTRA_ACTION);
        if (widgetId == -1 || raw == null) return;
        Context app = context.getApplicationContext();
        PendingResult result = goAsync();
        // Finished once: by the work, or by the clock when the work takes longer than Android allows a broadcast.
        AtomicBoolean finished = new AtomicBoolean();
        Runnable finish = () -> {
            if (finished.compareAndSet(false, true)) result.finish();
        };
        LiveUpdates.TIMER.schedule(finish, TapBurst.HOLD_MS, TimeUnit.MILLISECONDS);
        // A tap on a widget may start the live-mode service again (Android allows it from a widget).
        LiveService.sync(app);
        Refresher.EXECUTOR.execute(() -> {
            boolean handedOn = false;
            try {
                JSONObject action = new JSONObject(raw);
                if ("service".equals(action.optString("kind"))) {
                    handedOn = callService(app, widgetId, action, finish);
                } else {
                    run(app, widgetId, action);
                }
            } catch (Exception ignored) {
                // A bad action does nothing.
            } finally {
                if (!handedOn) finish.run();
            }
        });
    }

    private static final TapBurst BURST = new TapBurst();

    private static void run(Context context, int widgetId, JSONObject action) {
        switch (action.optString("kind")) {
            case "assist":
                ask(context, widgetId, action.optString("text"));
                break;
            case "refresh":
            default:
                Refresher.refresh(context, new int[] {widgetId});
                break;
        }
    }

    private static HaRest.Session connect(Context context) throws HaRest.Failure {
        JSONObject account = WidgetStore.account(context);
        if (account == null) throw new HaRest.Failure("Open the app to sign in", true);
        return HaRest.connect(context, account.optString("accountId"), account.optJSONArray("urls"), account.optString("clientId"));
    }

    /**
     * Calls the service, then refreshes the widgets it touches at once, 2 s and 10 s later (devices that
     * report late). True when the burst took over `finish`, which it runs after its last held refresh.
     */
    private static boolean callService(Context context, int widgetId, JSONObject action, Runnable finish) {
        JSONObject data = action.optJSONObject("data");
        try {
            HaRest.Session session = connect(context);
            if (!stillAsShown(session, action.optJSONArray("expect"))) {
                // The widget is older than the entity, or the entity is offline: act on nothing and show what is true.
                Refresher.refresh(context, targets(context, widgetId, data));
                return false;
            }
            HaRest.callService(session, action.getString("domain"), action.getString("service"), data);
        } catch (HaRest.Failure failure) {
            Refresher.redraw(context, widgetId, failure.getMessage());
            return false;
        } catch (Exception e) {
            return false;
        }
        int[] targets = targets(context, widgetId, data);
        TapBurst.Step[] steps = BURST.tap(System.currentTimeMillis());
        for (TapBurst.Step step : steps) {
            boolean last = TapBurst.isLast(steps, step);
            long delay = Math.max(0, step.at - System.currentTimeMillis());
            LiveUpdates.TIMER.schedule(() -> Refresher.EXECUTOR.execute(() -> {
                try {
                    // While the live connection is up, it redraws late reports itself: only the first refresh runs.
                    boolean first = step == steps[0];
                    if (BURST.isCurrent(step) && (first || !LiveService.isConnected())) {
                        if (last) RefreshWorker.late(context, targets, TapBurst.LATE_MS - TapBurst.DELAYS_MS[TapBurst.DELAYS_MS.length - 1]);
                        Refresher.refresh(context, targets);
                    }
                } finally {
                    if (last) finish.run();
                }
            }), delay, TimeUnit.MILLISECONDS);
        }
        return true;
    }

    /**
     * Whether every entity the action was chosen from still has the state the widget showed (see `TapGuard`). A state
     * that cannot be read counts as not so. An action without `expect` does not depend on a state.
     */
    private static boolean stillAsShown(HaRest.Session session, JSONArray expect) {
        if (expect == null || expect.length() == 0) return true;
        String[] expected = new String[expect.length()];
        String[] live = new String[expect.length()];
        for (int i = 0; i < expected.length; i++) {
            JSONObject one = expect.optJSONObject(i);
            expected[i] = one == null ? "" : one.optString("state", "");
            try {
                JSONObject state = one == null ? null : HaRest.state(session, one.optString("entity_id"));
                live[i] = state == null ? null : state.optString("state", null);
            } catch (HaRest.Failure failure) {
                // A sign-out here is handled by the refresh that follows; the call itself is never made.
                live[i] = null;
            }
        }
        return TapGuard.check(expected, live) == TapGuard.Verdict.ACT;
    }

    /** The tapped widget and every other one showing an entity the service call names; all of them when it names none. */
    private static int[] targets(Context context, int widgetId, JSONObject data) {
        List<String> entities = new ArrayList<>();
        Object entityId = data == null ? null : data.opt("entity_id");
        if (entityId instanceof String) entities.add((String) entityId);
        if (entityId instanceof JSONArray) {
            for (int i = 0; i < ((JSONArray) entityId).length(); i++) entities.add(((JSONArray) entityId).optString(i));
        }
        if (entities.isEmpty()) return null;
        Set<Integer> ids = new TreeSet<>();
        ids.add(widgetId);
        for (int id : Listeners.affected(LiveUpdates.listens(context), entities)) ids.add(id);
        int[] out = new int[ids.size()];
        int i = 0;
        for (int id : ids) out[i++] = id;
        return out;
    }

    private static void ask(Context context, int widgetId, String text) {
        if (text == null || text.trim().isEmpty()) return;
        try {
            WidgetStore.setAnswer(context, widgetId, new JSONObject().put("text", "Asking…").put("at", System.currentTimeMillis()));
            Refresher.refresh(context, new int[] {widgetId});
            JSONObject widget = WidgetStore.widget(context, widgetId);
            JSONObject options = widget == null || widget.optJSONObject("config") == null ? null : widget.optJSONObject("config").optJSONObject("options");
            String agent = options == null ? null : options.optString("agent", null);
            HaRest.Session session = connect(context);
            JSONObject result = HaRest.converse(session, text, agent, null, null);
            JSONObject response = result.optJSONObject("response");
            JSONObject speech = response == null ? null : response.optJSONObject("speech");
            JSONObject plain = speech == null ? null : speech.optJSONObject("plain");
            String answer = plain == null ? "" : plain.optString("speech", "");
            boolean failed = response != null && "error".equals(response.optString("response_type"));
            WidgetStore.setAnswer(context, widgetId, new JSONObject()
                    .put("text", answer.isEmpty() ? "Done" : answer)
                    .put("at", System.currentTimeMillis())
                    .put("failed", failed));
        } catch (HaRest.Failure failure) {
            try {
                WidgetStore.setAnswer(context, widgetId, new JSONObject().put("text", failure.getMessage()).put("at", System.currentTimeMillis()).put("failed", true));
            } catch (Exception ignored) {
                // Nothing to show.
            }
        } catch (Exception ignored) {
            // Nothing to show.
        }
        Refresher.refresh(context, new int[] {widgetId});
    }
}
