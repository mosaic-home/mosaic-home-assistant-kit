package dev.mosaichome.hawidgets;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Checks for the live update rules: {@link Listeners} (what a widget listens to, which widgets a change
 * affects, what to subscribe to), {@link TapBurst}, {@link Backoff} and {@link LiveMode}. A plain program
 * with no dependencies; run it with {@code npm run test:java} at the repository root (needs a JDK).
 */
public final class LiveCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    public static void main(String[] args) {
        listenCases();
        templateCases();
        affectedCases();
        subscriptionCases();
        burstCases();
        backoffCases();
        modeCases();
        System.out.println(checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }

    private static Listeners.Need state(String entityId) {
        return new Listeners.Need("state", entityId, null, null, null);
    }

    private static Listeners.Need domain(String domain) {
        return new Listeners.Need("domain", null, domain, null, null);
    }

    private static Listeners.Need template(String template) {
        return new Listeners.Need("template", null, null, template, null);
    }

    private static Listeners.Listens of(Listeners.Need... needs) {
        return Listeners.of(Arrays.asList(needs));
    }

    private static Set<String> set(String... items) {
        return new HashSet<>(Arrays.asList(items));
    }

    private static void listenCases() {
        Listeners.Listens light = of(state("light.kitchen"));
        check("a state need listens to its entity", light.entities.equals(set("light.kitchen")) && light.domains.isEmpty() && !light.all);
        Listeners.Listens graph = of(state("sensor.outside"), new Listeners.Need("history", "sensor.outside", null, null, null));
        check("history and state of one entity listen once", graph.entities.equals(set("sensor.outside")));
        Listeners.Listens lights = of(domain("light"));
        check("a domain need listens to the domain", lights.domains.equals(set("light")) && lights.entities.isEmpty());
        Listeners.Listens weather = of(state("weather.example"),
                new Listeners.Need("service", null, null, null, Arrays.asList("weather.example", "weather.other")));
        check("a service need listens to the entities in its data", weather.entities.equals(set("weather.example", "weather.other")));
        Listeners.Listens ask = of(new Listeners.Need("answer", null, null, null, null));
        check("an assistant answer listens to nothing", ask.isEmpty());
        check("no needs listen to nothing", Listeners.of(Collections.emptyList()).isEmpty());
        check("an unknown need kind is ignored", of(new Listeners.Need("future", "light.x", null, null, null)).isEmpty());
        check("a state need without an entity is ignored", of(state(""), state(null)).isEmpty());
        check("a null kind is ignored", of(new Listeners.Need(null, "light.x", null, null, null)).isEmpty());
        Listeners.Listens kept = of(new Listeners.Need("template", null, null, "{{ states | count }}", null,
                new Listeners.Listens(set("person.alex"), set("zone"), false)));
        check("a template's kept listeners replace reading its text", kept.entities.equals(set("person.alex")) && kept.domains.equals(set("zone")) && !kept.all);
        Listeners.Listens clock = of(new Listeners.Need("template", null, null, "{{ now() }}", null,
                new Listeners.Listens(set(), set(), false)));
        check("a template that reads only the time listens to no entity", clock.isEmpty());

        check("affectedBy: own entity", light.affectedBy("light.kitchen"));
        check("affectedBy: another entity", !light.affectedBy("light.hall"));
        check("affectedBy: null", !light.affectedBy(null));
        check("affectedBy: a domain member", lights.affectedBy("light.hall"));
        check("affectedBy: a domain prefix is not the domain", !lights.affectedBy("lightning.strike"));
        check("affectedBy: a domain with no object id", !lights.affectedBy("light"));
    }

    private static void template(String text, Set<String> entities, Set<String> domains, boolean all) {
        Listeners.Listens l = of(template(text));
        boolean ok = l.entities.equals(entities) && l.domains.equals(domains) && l.all == all;
        check("template " + text + " -> " + entities + " " + domains + " all=" + all + " (got " + l.entities + " " + l.domains + " " + l.all + ")", ok);
    }

    private static void templateCases() {
        template("{{ states('sensor.outside') }} °C", set("sensor.outside"), set(), false);
        template("{{ states(\"sensor.outside\") }}", set("sensor.outside"), set(), false);
        template("{{ is_state('light.kitchen', 'on') and state_attr('climate.hall', 'temperature') }}", set("light.kitchen", "climate.hall"), set(), false);
        template("{{ states.sensor.outside.state }}", set("sensor.outside"), set(), false);
        template("{{ states.light | selectattr('state', 'eq', 'on') | list | count }}", set(), set("light"), false);
        template("{{ states.binary_sensor|list|count }}", set(), set("binary_sensor"), false);
        template("{{ states | selectattr('state', 'eq', 'unavailable') | list | count }}", set(), set(), true);
        template("{% for s in states %}{{ s.name }}{% endfor %}", set(), set(), true);
        template("{{ now().hour }}", set(), set(), false);
        template("Plain text", set(), set(), false);
        template("{{ distance('person.someone') | round(1) }} km", set("person.someone"), set(), false);
        template("{{ 'on' if is_state('sun.sun', 'below_horizon') else 'off' }}", set("sun.sun"), set(), false);
        template("{{ states.sensor.outside.state }} {{ states.light|count }}", set("sensor.outside"), set("light"), false);
        template("{{ states('Sensor.Outside') }}", set(), set(), false);
    }

    private static void affectedCases() {
        Map<Integer, Listeners.Listens> widgets = new HashMap<>();
        widgets.put(30, of(state("light.kitchen")));
        widgets.put(10, of(state("switch.coffee")));
        widgets.put(20, of(domain("light")));
        widgets.put(40, of(new Listeners.Need("answer", null, null, null, null)));
        widgets.put(50, of(template("{{ states | count }}")));
        widgets.put(60, of(state("sensor.outside"), state("light.kitchen")));
        check("a light change affects its widget, the domain, everything and the group, in id order",
                Arrays.equals(Listeners.affected(widgets, Arrays.asList("light.kitchen")), new int[] {20, 30, 50, 60}));
        check("a switch change affects its widget and everything",
                Arrays.equals(Listeners.affected(widgets, Arrays.asList("switch.coffee")), new int[] {10, 50}));
        check("an unrelated change affects only everything-listeners",
                Arrays.equals(Listeners.affected(widgets, Arrays.asList("sensor.nobody")), new int[] {50}));
        check("several changes affect each widget once",
                Arrays.equals(Listeners.affected(widgets, Arrays.asList("switch.coffee", "light.hall", "sensor.outside")), new int[] {10, 20, 50, 60}));
        check("no changes affect nothing", Listeners.affected(widgets, Collections.emptyList()).length == 0);
        check("no widgets are affected by anything", Listeners.affected(new HashMap<>(), Arrays.asList("light.kitchen")).length == 0);
        widgets.remove(50);
        check("the assistant widget is never affected", Listeners.affected(widgets, Arrays.asList("sensor.nobody")).length == 0);
    }

    private static void subscriptionCases() {
        Set<String> entities = Listeners.subscription(Arrays.asList(of(state("light.kitchen")), of(state("switch.coffee"), state("light.kitchen"))));
        check("subscription: the union of entities, sorted",
                entities != null && new ArrayList<>(entities).equals(Arrays.asList("light.kitchen", "switch.coffee")));
        check("subscription: a domain listener needs every entity", Listeners.subscription(Arrays.asList(of(state("light.kitchen")), of(domain("person")))) == null);
        check("subscription: an everything listener needs every entity", Listeners.subscription(Arrays.asList(of(template("{{ states|count }}")))) == null);
        Set<String> none = Listeners.subscription(Arrays.asList(of(new Listeners.Need("answer", null, null, null, null))));
        check("subscription: nothing to listen to", none != null && none.isEmpty());
        Set<String> empty = Listeners.subscription(Collections.emptyList());
        check("subscription: no widgets", empty != null && empty.isEmpty());
    }

    private static void burstCases() {
        check("held refreshes are at 0 and 2 s, the late one at 10 s", Arrays.equals(TapBurst.DELAYS_MS, new long[] {0, 2_000}) && TapBurst.LATE_MS == 10_000);
        check("a tap's broadcast ends well inside Android's 10 s, after its held refreshes", TapBurst.HOLD_MS <= 8_000 && TapBurst.DELAYS_MS[TapBurst.DELAYS_MS.length - 1] < TapBurst.HOLD_MS);
        TapBurst burst = new TapBurst();
        TapBurst.Step[] first = burst.tap(1_000);
        check("a tap plans two held refreshes", first.length == 2 && first[0].at == 1_000 && first[1].at == 3_000);
        check("a lone burst's refreshes are all current", burst.isCurrent(first[0]) && burst.isCurrent(first[1]));
        check("the last step is known", TapBurst.isLast(first, first[1]) && !TapBurst.isLast(first, first[0]));
        TapBurst.Step[] second = burst.tap(2_500);
        check("a second tap plans from its own time", second[0].at == 2_500 && second[1].at == 4_500);
        check("a second tap drops the first burst's remaining refreshes", !burst.isCurrent(first[1]));
        check("the second burst is current", burst.isCurrent(second[1]));
        check("the new burst's last refresh is the latest of all", second[1].at > first[1].at);
        check("isLast of an empty plan", !TapBurst.isLast(new TapBurst.Step[0], second[0]));
    }

    private static void backoffCases() {
        Backoff backoff = new Backoff();
        long[] mid = new long[9];
        for (int i = 0; i < mid.length; i++) mid[i] = backoff.next(0.5);
        check("backoff doubles from 1 s and stops at a minute",
                Arrays.equals(mid, new long[] {1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000, 60_000}));
        check("backoff counts failures", backoff.failures() == 9);
        backoff.reset();
        check("reset starts again at 1 s", backoff.next(0.5) == 1_000);
        Backoff low = new Backoff();
        Backoff high = new Backoff();
        check("spread: the low end is 80 %", low.next(0) == 800);
        check("spread: the high end is just under 120 %", high.next(0.9999) <= 1_200 && high.next(0.9999) >= 2_390);
        Backoff wild = new Backoff();
        check("random values out of range are clamped", wild.next(-5) == 800 && wild.next(7) == 2_400);
        Backoff many = new Backoff();
        for (int i = 0; i < 100; i++) many.next(0.5);
        check("a hundred failures still wait a minute, no overflow", many.next(0.5) == 60_000);
    }

    private static void modeCases() {
        check("off when the mode is off", LiveMode.decide(false, true, 3, true) == LiveMode.State.OFF);
        check("off when signed out", LiveMode.decide(true, false, 3, true) == LiveMode.State.OFF);
        check("off with no listening widgets", LiveMode.decide(true, true, 0, true) == LiveMode.State.OFF);
        check("off with no listening widgets, screen off", LiveMode.decide(true, true, 0, false) == LiveMode.State.OFF);
        check("live with the screen on", LiveMode.decide(true, true, 1, true) == LiveMode.State.LIVE);
        check("idle with the screen off", LiveMode.decide(true, true, 1, false) == LiveMode.State.IDLE);
        check("off wins over screen state", LiveMode.decide(false, false, 0, false) == LiveMode.State.OFF);
    }
}
