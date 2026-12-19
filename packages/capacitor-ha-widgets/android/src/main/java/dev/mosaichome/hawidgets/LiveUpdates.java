package dev.mosaichome.hawidgets;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Redraws the widgets that changed entities affect, whoever noticed the change: the app's own live
 * connection while it is open, or the live-mode service. Changes arriving close together are drawn in
 * one refresh: the first 300 ms after a quiet spell, then at most one refresh every 2 s.
 */
final class LiveUpdates {

    static final ScheduledExecutorService TIMER = Executors.newSingleThreadScheduledExecutor();

    private static final long QUIET_MS = 300;
    private static final long GAP_MS = 2_000;

    private static final Set<Integer> pending = new TreeSet<>();
    private static boolean scheduled;
    private static long lastFlush;

    private LiveUpdates() {}

    /** One stored need as {@link Listeners} reads it. */
    static Listeners.Need need(JSONObject need) {
        List<String> dataEntities = new ArrayList<>();
        JSONObject data = need.optJSONObject("data");
        Object entityId = data == null ? null : data.opt("entity_id");
        if (entityId instanceof String) {
            dataEntities.add((String) entityId);
        } else if (entityId instanceof JSONArray) {
            JSONArray list = (JSONArray) entityId;
            for (int i = 0; i < list.length(); i++) {
                String id = list.optString(i, "");
                if (!id.isEmpty()) dataEntities.add(id);
            }
        }
        return new Listeners.Need(need.optString("kind"), need.optString("entityId", null), need.optString("domain", null),
                need.optString("template", null), dataEntities, listened(need.optJSONObject("listeners")));
    }

    /** A template need's kept listeners ({entities, domains, all}), as Home Assistant reported them; null without. */
    static Listeners.Listens listened(JSONObject listeners) {
        if (listeners == null) return null;
        return new Listeners.Listens(strings(listeners.optJSONArray("entities")), strings(listeners.optJSONArray("domains")), listeners.optBoolean("all"));
    }

    private static java.util.Set<String> strings(JSONArray list) {
        java.util.Set<String> out = new java.util.TreeSet<>();
        if (list == null) return out;
        for (int i = 0; i < list.length(); i++) {
            String value = list.optString(i, "");
            if (!value.isEmpty()) out.add(value);
        }
        return out;
    }

    /**
     * What each placed, set-up widget listens to, from the needs of its last refresh. A widget not refreshed
     * yet counts as listening to everything, so its first change is never missed.
     */
    static Map<Integer, Listeners.Listens> listens(Context context) {
        Map<Integer, Listeners.Listens> out = new LinkedHashMap<>();
        for (int id : Refresher.placedIds(context)) {
            if (WidgetStore.widget(context, id) == null) continue;
            JSONArray needs = WidgetStore.needs(context, id);
            if (needs == null) {
                out.put(id, new Listeners.Listens(new TreeSet<>(), new TreeSet<>(), true));
                continue;
            }
            List<Listeners.Need> list = new ArrayList<>();
            for (int i = 0; i < needs.length(); i++) {
                JSONObject need = needs.optJSONObject(i);
                if (need != null) list.add(need(need));
            }
            out.put(id, Listeners.of(list));
        }
        return out;
    }

    /** The widgets that listen to anything at all. */
    static int[] listening(Map<Integer, Listeners.Listens> listens) {
        List<Integer> ids = new ArrayList<>();
        for (Map.Entry<Integer, Listeners.Listens> entry : listens.entrySet()) {
            if (!entry.getValue().isEmpty()) ids.add(entry.getKey());
        }
        int[] out = new int[ids.size()];
        for (int i = 0; i < out.length; i++) out[i] = ids.get(i);
        return out;
    }

    /** These entities changed in Home Assistant: redraw the widgets they affect. Returns how many. */
    static int changed(Context context, Collection<String> entityIds) {
        if (entityIds.isEmpty()) return 0;
        int[] ids = Listeners.affected(listens(context), entityIds);
        redraw(context, ids);
        return ids.length;
    }

    /** Refreshes these widgets soon, together with any others waiting. */
    static void redraw(Context context, int[] ids) {
        if (ids.length == 0) return;
        Context app = context.getApplicationContext();
        synchronized (pending) {
            for (int id : ids) pending.add(id);
            if (scheduled) return;
            scheduled = true;
            long delay = Math.max(QUIET_MS, lastFlush + GAP_MS - System.currentTimeMillis());
            TIMER.schedule(() -> flush(app), delay, TimeUnit.MILLISECONDS);
        }
    }

    private static void flush(Context context) {
        int[] ids;
        synchronized (pending) {
            scheduled = false;
            lastFlush = System.currentTimeMillis();
            ids = new int[pending.size()];
            int i = 0;
            for (int id : pending) ids[i++] = id;
            pending.clear();
        }
        if (ids.length > 0) Refresher.refreshAsync(context, ids);
    }
}
