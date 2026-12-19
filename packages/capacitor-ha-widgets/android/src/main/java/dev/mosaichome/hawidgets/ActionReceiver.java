package dev.mosaichome.hawidgets;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import dev.mosaichome.ha.HaRest;

/**
 * A tap on a widget: calls the service the view named (then redraws, again a moment later for devices
 * that report late), redraws, or asks the assistant and shows the answer.
 */
public class ActionReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Renderer.ACTION_TAP.equals(intent.getAction())) return;
        int widgetId = intent.getIntExtra(Renderer.EXTRA_WIDGET, -1);
        String raw = intent.getStringExtra(Renderer.EXTRA_ACTION);
        if (widgetId == -1 || raw == null) return;
        Context app = context.getApplicationContext();
        PendingResult pending = goAsync();
        Refresher.EXECUTOR.execute(() -> {
            try {
                run(app, widgetId, new JSONObject(raw));
            } catch (Exception ignored) {
                // A bad action does nothing.
            } finally {
                pending.finish();
            }
        });
    }

    private static void run(Context context, int widgetId, JSONObject action) {
        switch (action.optString("kind")) {
            case "service":
                callService(context, widgetId, action);
                break;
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

    private static void callService(Context context, int widgetId, JSONObject action) {
        try {
            HaRest.callService(connect(context), action.getString("domain"), action.getString("service"), action.optJSONObject("data"));
        } catch (HaRest.Failure failure) {
            Refresher.redraw(context, widgetId, failure.getMessage());
            return;
        } catch (Exception e) {
            return;
        }
        try {
            Thread.sleep(600);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        // Other widgets may show the same entity: update them all, then once more for slow devices.
        Refresher.refresh(context, null);
        new Handler(Looper.getMainLooper()).postDelayed(() -> Refresher.refreshAsync(context, null), 4_000);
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
            JSONObject result = HaRest.converse(session.baseUrl, session.token, text, agent, null, null);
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
