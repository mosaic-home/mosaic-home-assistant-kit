package dev.mosaichome.hawidgets;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Which entity changes a widget listens to, worked out from what it needs fetched (the engine's needs),
 * and which widgets a set of changed entities affects. Live updates use it to redraw only the widgets a
 * change is about, and to ask Home Assistant only for those entities. Pure Java (no Android classes), so
 * it runs on a plain JVM.
 */
final class Listeners {

    private Listeners() {}

    /** One of the engine's needs, reduced to what decides listening. */
    static final class Need {
        final String kind;
        final String entityId;
        final String domain;
        final String template;
        /** Entity ids in a service need's data (`entity_id`): a forecast's weather entity, a calendar. */
        final List<String> dataEntities;
        /** What Home Assistant said a template reads, when the widget kept it; null to read the template's text. */
        final Listens listened;

        Need(String kind, String entityId, String domain, String template, List<String> dataEntities) {
            this(kind, entityId, domain, template, dataEntities, null);
        }

        Need(String kind, String entityId, String domain, String template, List<String> dataEntities, Listens listened) {
            this.kind = kind == null ? "" : kind;
            this.entityId = entityId;
            this.domain = domain;
            this.template = template;
            this.dataEntities = dataEntities == null ? Collections.emptyList() : dataEntities;
            this.listened = listened;
        }
    }

    /** What one widget listens to. */
    static final class Listens {
        final Set<String> entities;
        final Set<String> domains;
        /** Any change at all (a template that walks every state). */
        final boolean all;

        Listens(Set<String> entities, Set<String> domains, boolean all) {
            this.entities = Collections.unmodifiableSet(entities);
            this.domains = Collections.unmodifiableSet(domains);
            this.all = all;
        }

        boolean isEmpty() {
            return !all && entities.isEmpty() && domains.isEmpty();
        }

        boolean affectedBy(String entityId) {
            if (all) return true;
            if (entityId == null) return false;
            if (entities.contains(entityId)) return true;
            int dot = entityId.indexOf('.');
            return dot > 0 && domains.contains(entityId.substring(0, dot));
        }
    }

    private static final String DOMAIN = "[a-z][a-z0-9_]*";
    private static final String OBJECT = "[a-z0-9_]+";
    /** `states.sensor.outside` (attribute access) names one entity. */
    private static final Pattern STATES_ENTITY = Pattern.compile("\\bstates\\.(" + DOMAIN + ")\\.(" + OBJECT + ")");
    /** `states.light` not followed by an object id walks a whole domain. */
    private static final Pattern STATES_DOMAIN = Pattern.compile("\\bstates\\.(" + DOMAIN + ")(?![a-z0-9_.])");
    /** A quoted entity id: `states('sensor.outside')`, `is_state("light.kitchen", "on")`. */
    private static final Pattern QUOTED_ENTITY = Pattern.compile("['\"](" + DOMAIN + ")\\.(" + OBJECT + ")['\"]");
    /** Bare `states` used as a collection (`states | selectattr(...)`, `for s in states`). */
    private static final Pattern ALL_STATES = Pattern.compile("\\bstates\\b(?!\\s*[.(\\[])");

    /** What a widget with these needs listens to. Assistant answers listen to nothing. */
    static Listens of(List<Need> needs) {
        Set<String> entities = new TreeSet<>();
        Set<String> domains = new TreeSet<>();
        boolean all = false;
        for (Need need : needs) {
            switch (need.kind) {
                case "state":
                case "history":
                    if (need.entityId != null && !need.entityId.isEmpty()) entities.add(need.entityId);
                    break;
                case "domain":
                    if (need.domain != null && !need.domain.isEmpty()) domains.add(need.domain);
                    break;
                case "service":
                    entities.addAll(need.dataEntities);
                    break;
                case "template":
                    if (need.listened != null) {
                        // Home Assistant's own account of what the template read beats reading its text.
                        entities.addAll(need.listened.entities);
                        domains.addAll(need.listened.domains);
                        all |= need.listened.all;
                    } else if (need.template != null) {
                        all |= readTemplate(need.template, entities, domains);
                    }
                    break;
                default:
                    break;
            }
        }
        return new Listens(entities, domains, all);
    }

    /**
     * Adds the entities and domains a Jinja template names to the sets; true when it walks every state. A
     * template can always reach further (area or label helpers): those parts update at the periodic refresh.
     */
    static boolean readTemplate(String template, Set<String> entities, Set<String> domains) {
        Matcher m = STATES_ENTITY.matcher(template);
        while (m.find()) entities.add(m.group(1) + "." + m.group(2));
        m = STATES_DOMAIN.matcher(template);
        while (m.find()) domains.add(m.group(1));
        m = QUOTED_ENTITY.matcher(template);
        while (m.find()) entities.add(m.group(1) + "." + m.group(2));
        return ALL_STATES.matcher(template).find();
    }

    /** The widgets, in id order, that any of the changed entities affects. */
    static int[] affected(Map<Integer, Listens> widgets, Collection<String> changed) {
        List<Integer> out = new ArrayList<>();
        for (Map.Entry<Integer, Listens> widget : new java.util.TreeMap<>(widgets).entrySet()) {
            for (String entityId : changed) {
                if (widget.getValue().affectedBy(entityId)) {
                    out.add(widget.getKey());
                    break;
                }
            }
        }
        int[] ids = new int[out.size()];
        for (int i = 0; i < ids.length; i++) ids[i] = out.get(i);
        return ids;
    }

    /**
     * The entity ids to subscribe to for all these widgets, sorted; null when only a subscription to every
     * entity will do (a widget listens to a whole domain or to everything). Empty: nothing to listen to.
     */
    static Set<String> subscription(Collection<Listens> widgets) {
        Set<String> entities = new TreeSet<>();
        for (Listens listens : widgets) {
            if (listens.all || !listens.domains.isEmpty()) return null;
            entities.addAll(listens.entities);
        }
        return entities;
    }
}
