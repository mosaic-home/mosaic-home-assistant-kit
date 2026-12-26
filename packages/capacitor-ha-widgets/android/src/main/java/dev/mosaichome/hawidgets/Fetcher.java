package dev.mosaichome.hawidgets;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

import dev.mosaichome.ha.HaRest;

/**
 * Fetches what widgets need from Home Assistant, for one refresh: every state at once when several
 * widgets (or a whole domain) need them, history, and the answers of services such as weather
 * forecasts. Each fetch is kept for the rest of the refresh.
 */
final class Fetcher {

    private final Context context;
    private final HaRest.Session session;
    private Map<String, JSONObject> allStates;
    private final Map<String, JSONObject> single = new HashMap<>();
    private final Map<String, JSONArray> history = new HashMap<>();

    Fetcher(Context context, HaRest.Session session) {
        this.context = context;
        this.session = session;
    }

    HaRest.Session session() {
        return session;
    }

    /** Loads every state once; cheaper than one call per entity as soon as there are a few. */
    void preloadStates() throws HaRest.Failure {
        if (allStates != null) return;
        JSONArray states = HaRest.states(session);
        allStates = new HashMap<>();
        for (int i = 0; i < states.length(); i++) {
            JSONObject state = states.optJSONObject(i);
            if (state != null) allStates.put(state.optString("entity_id"), state);
        }
    }

    private JSONObject state(String entityId) throws HaRest.Failure {
        if (allStates != null) return allStates.get(entityId);
        if (!single.containsKey(entityId)) single.put(entityId, HaRest.state(session, entityId));
        return single.get(entityId);
    }

    /** The engine's WidgetData for a widget's needs. Failed service answers are left out. */
    JSONObject fetch(int widgetId, JSONArray needs) throws HaRest.Failure {
        JSONObject data = new JSONObject();
        JSONObject states = new JSONObject();
        JSONObject domains = new JSONObject();
        JSONObject histories = new JSONObject();
        JSONObject responses = new JSONObject();
        try {
            for (int i = 0; i < needs.length(); i++) {
                JSONObject need = needs.getJSONObject(i);
                switch (need.optString("kind")) {
                    case "state": {
                        String entityId = need.getString("entityId");
                        JSONObject state = state(entityId);
                        states.put(entityId, state == null ? JSONObject.NULL : state);
                        break;
                    }
                    case "domain": {
                        preloadStates();
                        String prefix = need.getString("domain") + ".";
                        JSONArray list = new JSONArray();
                        for (Map.Entry<String, JSONObject> entry : allStates.entrySet()) {
                            if (entry.getKey().startsWith(prefix)) list.put(entry.getValue());
                        }
                        domains.put(need.getString("domain"), list);
                        break;
                    }
                    case "history": {
                        String entityId = need.getString("entityId");
                        int hours = need.optInt("hours", 24);
                        String key = entityId + "@" + hours;
                        if (!history.containsKey(key)) {
                            history.put(key, HaRest.history(session, entityId, System.currentTimeMillis() - hours * 3_600_000L));
                        }
                        histories.put(entityId, history.get(key));
                        break;
                    }
                    case "service": {
                        try {
                            JSONObject response = HaRest.callServiceForResponse(session, need.getString("domain"), need.getString("service"), need.optJSONObject("data"));
                            responses.put(need.getString("id"), response);
                        } catch (HaRest.Failure failure) {
                            if (failure.signedOut) throw failure;
                            // The widget shows what it has without this answer.
                        }
                        break;
                    }
                    case "template": {
                        // Rendered by Home Assistant exactly as written; its error is shown on the widget.
                        HaRest.Rendered rendered = HaRest.renderTemplate(session, need.getString("template"));
                        JSONObject result = new JSONObject();
                        if (rendered.error != null) {
                            result.put("error", rendered.error);
                            if (rendered.failed) result.put("failed", true);
                        }
                        else result.put("text", rendered.text);
                        responses.put(need.getString("id"), result);
                        break;
                    }
                    case "answer": {
                        JSONObject answer = WidgetStore.answer(context, widgetId);
                        if (answer != null) responses.put("answer", answer);
                        break;
                    }
                    default:
                        break;
                }
            }
            data.put("states", states).put("domains", domains).put("history", histories).put("responses", responses);
        } catch (HaRest.Failure failure) {
            throw failure;
        } catch (Exception e) {
            throw new HaRest.Failure("Home Assistant sent something unexpected", false);
        }
        return data;
    }

    /** How many entity states a set of needs asks for, to decide whether to load them all at once. */
    static int stateCount(JSONArray needs) {
        int count = 0;
        for (int i = 0; i < needs.length(); i++) {
            JSONObject need = needs.optJSONObject(i);
            if (need == null) continue;
            String kind = need.optString("kind");
            if (kind.equals("state")) count++;
            if (kind.equals("domain")) count += 100;
        }
        return count;
    }
}
