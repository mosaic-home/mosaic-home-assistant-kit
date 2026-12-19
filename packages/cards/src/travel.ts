import { clip, firstNumber, firstText, isObj, type Obj } from './data.ts';
import { MAX_JOURNEYS, MAX_LEGS, type Journey, type JourneyAlternative, type Tone, type TransitLeg, type TravelMode } from './model.ts';

/*
 * Journeys: how long it takes to get somewhere now (traffic, public transport). Read from any tool whose result
 * has, for one destination, a time in minutes and something only a journey has (a distance, a route, rides or a
 * usual time), either flat or with the main route under `best` and others beside it. Home Assistant's travel
 * time sensors (state in minutes, with origin, destination, distance and route attributes) read the same way.
 */

const TO_KEYS = ['to', 'destination', 'destinationName', 'destination_name', 'dest', 'toName'];
const FROM_KEYS = ['from', 'origin', 'originName', 'origin_name', 'start'];
const MODE_KEYS = ['mode', 'travelMode', 'travel_mode', 'profile', 'vehicle_type', 'vehicleType'];
const MINUTE_KEYS = ['minutes', 'durationMinutes', 'duration_minutes', 'travelMinutes', 'travel_minutes', 'totalMinutes', 'mins'];
const SECOND_KEYS = ['durationSeconds', 'duration_seconds', 'durationSec', 'seconds'];
/** A number in minutes (as Home Assistant's travel sensors give it) or text ("1 hour 5 mins"). */
const DURATION_KEYS = ['duration_in_traffic', 'durationInTraffic', 'duration', 'travelTime', 'travel_time'];
const USUAL_KEYS = ['usualMinutes', 'usual_minutes', 'typicalMinutes', 'typical_minutes', 'normalMinutes', 'freeFlowMinutes', 'withoutTrafficMinutes', 'usual', 'typical'];
const DELAY_KEYS = ['delayMinutes', 'delay_minutes', 'trafficDelayMinutes', 'trafficDelay', 'delay'];
const KM_KEYS = ['km', 'distanceKm', 'distance_km', 'kilometres', 'kilometers'];
const MILE_KEYS = ['miles', 'distanceMiles', 'distance_miles'];
const METRE_KEYS = ['distanceMeters', 'distanceMetres', 'distance_m', 'meters', 'metres'];
const VIA_KEYS = ['via', 'route', 'routeName', 'route_name', 'routeSummary', 'road'];
const DEPART_KEYS = ['departs', 'departure', 'departureTime', 'departure_time', 'leaveAt', 'leave_at'];
const ARRIVE_KEYS = ['arrives', 'arrival', 'arrivalTime', 'arrival_time', 'arriveBy'];
const WALK_KEYS = ['walkMinutesBefore', 'walkMinutes', 'walk_minutes', 'walkingMinutes'];
const LEG_LIST_KEYS = ['transit', 'legs', 'rides', 'segments', 'steps', 'parts'];
const BEST_KEYS = ['best', 'fastest', 'recommended', 'primary'];
const ALTERNATIVE_KEYS = ['alternatives', 'alternates', 'alternativeRoutes', 'otherRoutes', 'others'];
const ROUTE_LIST_KEYS = ['routes', 'options', 'journeys'];
/** Departure boards and countdowns: entries leaving from a stop, not journeys to a place. */
const BOARD_KEYS = ['platform', 'stand', 'gate', 'bay', 'scheduled', 'expected', 'std', 'etd'];

const LEG_LINE_KEYS = ['line', 'lineName', 'line_name', 'shortName', 'short_name', 'service', 'name', 'route'];
const LEG_VEHICLE_KEYS = ['vehicle', 'vehicleType', 'vehicle_type', 'type', 'mode'];
const LEG_FROM_KEYS = ['from', 'fromStop', 'departureStop', 'departure_stop', 'origin'];
const LEG_TO_KEYS = ['to', 'toStop', 'arrivalStop', 'arrival_stop', 'destination'];
const HEADSIGN_KEYS = ['headsign', 'direction', 'towards'];
const STOP_COUNT_KEYS = ['stops', 'numStops', 'num_stops', 'stopCount', 'stop_count'];

/** Longer than two days is not a journey anyone asks the house about. */
const MAX_MINUTES = 2 * 24 * 60;

const MODES: [RegExp, TravelMode][] = [
  [/^(drive|driving|car|auto|automobile|taxi|motorcycle|motorbike|road|traffic)$/i, 'drive'],
  [/^(transit|public|public[ _-]?transport|train|rail|bus|coach|tram|metro|subway|underground|ferry)$/i, 'transit'],
  [/^(walk|walking|foot|pedestrian|on[ _-]?foot)$/i, 'walk'],
  [/^(cycle|cycling|bike|bicycle|bicycling)$/i, 'cycle'],
];

function modeOf(value: Obj): TravelMode | null {
  const text = firstText(value, MODE_KEYS, 40);
  if (!text) return null;
  for (const [pattern, mode] of MODES) if (pattern.test(text.trim())) return mode;
  return null;
}

/** Minutes from "26 mins", "1 hour 5 mins", "1 h 5 min", "1:05" or "PT1H5M"; null for anything else. */
export function parseMinutes(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const iso = /^pt(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(t);
  if (iso && (iso[1] || iso[2] || iso[3])) return Number(iso[1] ?? 0) * 60 + Number(iso[2] ?? 0) + Number(iso[3] ?? 0) / 60;
  const clock = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const words = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes))?$/.exec(t);
  if (words && (words[1] || words[2])) return Number(words[1] ?? 0) * 60 + Number(words[2] ?? 0);
  return null;
}

/** Kilometres from "27.5 km", "17 mi", "800 m". */
function parseDistance(text: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)\s*(km|kilometres|kilometers|mi|miles|m|metres|meters)$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.'));
  const unit = m[2]!.toLowerCase();
  if (unit.startsWith('k')) return n;
  if (unit === 'mi' || unit === 'miles') return n * 1.609344;
  return n / 1000;
}

const usable = (n: number | null): number | null => (n !== null && Number.isFinite(n) && n > 0 && n <= MAX_MINUTES ? n : null);

function durationOf(value: Obj, keys: string[]): number | null {
  for (const key of keys) {
    const raw = value[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      // A plain number under `duration` is minutes; more than a day of them is seconds.
      return usable(raw > 1440 ? raw / 60 : raw);
    }
    if (typeof raw === 'string') {
      const n = parseMinutes(raw);
      if (n !== null) return usable(n);
    }
    if (isObj(raw)) {
      // `{ value: 1560, text: "26 mins" }`: seconds with words beside them.
      if (typeof raw.text === 'string') {
        const n = parseMinutes(raw.text);
        if (n !== null) return usable(n);
      }
      if (typeof raw.value === 'number') return usable(raw.value / 60);
    }
  }
  return null;
}

function minutesOf(value: Obj): number | null {
  const minutes = firstNumber(value, MINUTE_KEYS);
  if (minutes !== null) return usable(minutes);
  const seconds = firstNumber(value, SECOND_KEYS);
  if (seconds !== null) return usable(seconds / 60);
  return durationOf(value, DURATION_KEYS);
}

function kmOf(value: Obj): number | null {
  const km = firstNumber(value, KM_KEYS);
  if (km !== null) return km > 0 ? km : null;
  const miles = firstNumber(value, MILE_KEYS);
  if (miles !== null) return miles > 0 ? miles * 1.609344 : null;
  const metres = firstNumber(value, METRE_KEYS);
  if (metres !== null) return metres > 0 ? metres / 1000 : null;
  const raw = value.distance;
  if (typeof raw === 'number' && raw > 0) {
    const unit = firstText(value, ['distanceUnit', 'distance_unit', 'unit'], 10)?.toLowerCase();
    return unit === 'mi' || unit === 'miles' ? raw * 1.609344 : unit === 'm' ? raw / 1000 : raw;
  }
  if (typeof raw === 'string') return parseDistance(raw);
  if (isObj(raw) && typeof raw.text === 'string') return parseDistance(raw.text);
  return null;
}

/** The route's name; a short code ("12", "N3") is a bus number, not roads. */
function viaOf(value: Obj): string | null {
  for (const key of VIA_KEYS) {
    const raw = value[key];
    const text = Array.isArray(raw) ? raw.filter((r): r is string => typeof r === 'string').join(', ') : typeof raw === 'string' ? raw : null;
    const t = text?.trim().replace(/\s+/g, ' ');
    if (t && !/^[\w-]{1,4}$/.test(t)) return clip(t, 80);
  }
  return null;
}

const text = (value: Obj, keys: string[], max: number): string | null => {
  const t = firstText(value, keys, max);
  return t && !/^(null|undefined|none)$/i.test(t) ? t : null;
};

function legOf(value: unknown): TransitLeg | null {
  if (!isObj(value)) return null;
  // Walking between rides is not a ride.
  if (modeOf(value) === 'walk' || /^walk(ing)?$/i.test(text(value, LEG_VEHICLE_KEYS, 30) ?? '')) return null;
  const line = text(value, LEG_LINE_KEYS, 60);
  if (!line) return null;
  const stops = firstNumber(value, STOP_COUNT_KEYS);
  return {
    line,
    vehicle: text(value, LEG_VEHICLE_KEYS, 30),
    from: text(value, LEG_FROM_KEYS, 60),
    to: text(value, LEG_TO_KEYS, 60),
    departs: text(value, DEPART_KEYS, 40),
    arrives: text(value, ARRIVE_KEYS, 40),
    headsign: text(value, HEADSIGN_KEYS, 60),
    stops: stops !== null && stops >= 0 ? Math.round(stops) : null,
  };
}

function legList(value: Obj): unknown[] | null {
  for (const key of LEG_LIST_KEYS) if (Array.isArray(value[key])) return value[key];
  return null;
}

/** The walk before the first ride, from its own field or a leading walking step. */
function walkBefore(value: Obj, steps: unknown[] | null): number | null {
  const own = firstNumber(value, WALK_KEYS);
  if (own !== null) return own >= 0 ? Math.round(own) : null;
  const first = steps?.[0];
  if (isObj(first) && !legOf(first) && modeOf(first) === 'walk') {
    const m = minutesOf(first);
    return m !== null ? Math.round(m) : null;
  }
  return null;
}

/** The fields of one route: time, usual time, distance, roads, rides. */
interface Route {
  minutes: number;
  usual: number | null;
  delay: number | null;
  km: number | null;
  via: string | null;
  departs: string | null;
  arrives: string | null;
  legs: TransitLeg[];
  walk: number | null;
  mode: TravelMode | null;
  steps: unknown[] | null;
}

function routeOf(value: Obj): Route | null {
  if (BOARD_KEYS.some((key) => key in value)) return null;
  const minutes = minutesOf(value);
  if (minutes === null) return null;
  // With a time in traffic beside it, the plain duration is the usual time.
  const inTraffic = DURATION_KEYS.slice(0, 2).some((key) => value[key] !== undefined && value[key] !== null);
  let usual = firstNumber(value, USUAL_KEYS);
  if (usual === null && inTraffic) usual = durationOf(value, DURATION_KEYS.slice(2, 3));
  let delay = firstNumber(value, DELAY_KEYS);
  if (usual !== null && usual <= 0) usual = null;
  if (delay === null && usual !== null) delay = minutes - usual;
  if (usual === null && delay !== null && minutes - delay > 0) usual = minutes - delay;
  const steps = legList(value);
  const legs = (steps ?? []).map(legOf).filter((l): l is TransitLeg => l !== null).slice(0, MAX_LEGS);
  return {
    minutes,
    usual,
    delay,
    km: kmOf(value),
    via: viaOf(value),
    departs: text(value, DEPART_KEYS, 40),
    arrives: text(value, ARRIVE_KEYS, 40),
    legs,
    walk: walkBefore(value, steps),
    mode: modeOf(value),
    steps,
  };
}

/**
 * How a journey's delay reads: good up to 4 minutes over the usual time (and under a fifth of it), a problem from
 * 15 minutes or half the usual time again, worth a look in between. The share counts only from 2 minutes late
 * (warn) and 5 minutes late (bad), so a minute or two on a short walk is not flagged. Null without a usual time.
 */
export function journeyTone(delay: number | null, usual: number | null): Tone | null {
  if (delay === null) return null;
  const share = usual && usual > 0 ? delay / usual : 0;
  if (delay >= 15 || (delay >= 5 && share >= 0.5)) return 'bad';
  if (delay >= 5 || (delay >= 2 && share >= 0.2)) return 'warn';
  return 'good';
}

const lineNames = (r: Route): string[] => r.legs.map((l) => l.line);

/**
 * The fastest other route, when it goes another way (other roads, other lines, another departure) and is not much
 * slower: at most 10 minutes or half the main time more, whichever is larger.
 */
function alternativeOf(main: Route, others: Route[]): JourneyAlternative | null {
  const differs = (r: Route) =>
    (r.via !== null && r.via !== main.via) || lineNames(r).join('|') !== lineNames(main).join('|') || (r.departs !== null && r.departs !== main.departs);
  const close = (r: Route) => r.minutes <= main.minutes + Math.max(10, main.minutes * 0.5);
  const best = others.filter((r) => differs(r) && close(r)).sort((a, b) => a.minutes - b.minutes)[0];
  if (!best) return null;
  return {
    minutes: Math.round(best.minutes),
    via: best.via,
    delayMinutes: best.delay === null ? null : Math.round(best.delay),
    departs: best.departs,
    lines: lineNames(best),
  };
}

/** A place name, or null for coordinates and entity ids (a sensor's origin is often a zone or a GPS fix). */
function placeName(t: string | null): string | null {
  if (!t) return null;
  if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(t) || /^[a-z_]+\.[a-z0-9_]+$/.test(t)) return null;
  return t;
}

function journeyOf(holder: Obj, main: Route, others: Route[], fallbackTo: string | null): Journey | null {
  const to = placeName(text(holder, TO_KEYS, 80)) ?? fallbackTo;
  if (!to) return null;
  const from = placeName(text(holder, FROM_KEYS, 80));
  const mode = modeOf(holder) ?? main.mode ?? (main.legs.length ? 'transit' : null);
  // Something only a journey has. A route's name alone counts only with a mode or a start, so "sent to Sam via
  // text in 5 minutes" is not a journey.
  const evidence = main.km !== null || main.legs.length > 0 || main.usual !== null || (main.via !== null && (mode !== null || from !== null));
  if (!evidence) return null;
  const minutes = Math.round(main.minutes);
  const usual = main.usual === null ? null : Math.round(main.usual);
  const delay = main.delay === null ? null : Math.round(main.delay);
  return {
    to,
    from,
    mode,
    minutes,
    usualMinutes: usual,
    delayMinutes: delay,
    km: main.km === null ? null : Math.round(main.km * 10) / 10,
    via: main.via,
    departs: main.departs,
    arrives: main.arrives,
    legs: main.legs,
    walkMinutesBefore: main.walk,
    tone: journeyTone(delay, usual),
    alternative: alternativeOf(main, others),
  };
}

function routesIn(list: unknown): Route[] {
  return Array.isArray(list) ? list.slice(0, 20).map((r) => (isObj(r) ? routeOf(r) : null)).filter((r): r is Route => r !== null) : [];
}

/** Home Assistant's entity state (`{ entity_id, state, attributes }`) as one flat record, the state in minutes. */
function entityRecord(value: Obj): Obj | null {
  const attrs = value.attributes;
  if (typeof value.entity_id !== 'string' || !isObj(attrs)) return null;
  const unit = typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement.toLowerCase() : '';
  const state = typeof value.state === 'string' || typeof value.state === 'number' ? Number(value.state) : Number.NaN;
  const record: Obj = { ...attrs };
  if (/^min(ute)?s?$/.test(unit) && Number.isFinite(state)) record.minutes = state;
  return record;
}

/** "Office travel time" → "Office": the sensor's own name when its destination is a zone or coordinates. */
function sensorName(value: Obj): string | null {
  const attrs = isObj(value.attributes) ? value.attributes : value;
  const name = text(attrs, ['friendly_name', 'name'], 80);
  return name ? name.replace(/\s*(travel|journey|commute)?\s*time$/i, '').trim() || null : null;
}

interface Found {
  journey: Journey;
  sources: unknown[];
  entityId: string | null;
}

/** The journey an object stands for, with the lists it took, or null. */
function readJourney(value: Obj): Found | null {
  const entity = entityRecord(value);
  if (entity) {
    const main = routeOf(entity);
    const journey = main && journeyOf(entity, main, [], sensorName(value));
    return journey ? { journey, sources: [], entityId: value.entity_id as string } : null;
  }
  for (const key of BEST_KEYS) {
    const best = value[key];
    if (!isObj(best)) continue;
    const main = routeOf(best);
    if (!main) continue;
    const altKey = ALTERNATIVE_KEYS.find((k) => Array.isArray(value[k]));
    const others = altKey ? routesIn(value[altKey]) : [];
    const journey = journeyOf(value, main, others, null);
    if (!journey) return null;
    return { journey, sources: [altKey ? value[altKey] : null, main.steps].filter((s): s is unknown[] => Array.isArray(s)), entityId: null };
  }
  const listKey = ROUTE_LIST_KEYS.find((k) => Array.isArray(value[k]) && text(value, TO_KEYS, 80));
  if (listKey) {
    const [main, ...others] = routesIn(value[listKey]);
    const journey = main && journeyOf(value, main, others, null);
    return journey ? { journey, sources: [value[listKey] as unknown[]], entityId: null } : null;
  }
  const main = routeOf(value);
  if (!main) return null;
  const altKey = ALTERNATIVE_KEYS.find((k) => Array.isArray(value[k]));
  const journey = journeyOf(value, main, altKey ? routesIn(value[altKey]) : [], null);
  return journey ? { journey, sources: [altKey ? value[altKey] : null, main.steps].filter((s): s is unknown[] => Array.isArray(s)), entityId: null } : null;
}

export interface FoundTravel {
  items: Journey[];
  /** Home Assistant entities the journeys came from (their own cards would repeat them). */
  entities: string[];
}

/**
 * Every journey in one tool result, in the order it lists them. The lists a journey took (its rides, its other
 * routes) go into `used`, so they are not also read as a timeline.
 */
export function findTravel(data: unknown, used: Set<unknown> = new Set()): FoundTravel {
  const items: Journey[] = [];
  const entities: string[] = [];
  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || items.length >= MAX_JOURNEYS) return;
    if (Array.isArray(value)) {
      if (used.has(value)) return;
      for (const entry of value.slice(0, 50)) visit(entry, depth + 1);
      return;
    }
    if (!isObj(value)) return;
    const found = readJourney(value);
    if (found) {
      items.push(found.journey);
      for (const source of found.sources) used.add(source);
      if (found.entityId) entities.push(found.entityId);
      return;
    }
    for (const entry of Object.values(value)) visit(entry, depth + 1);
  };
  visit(data, 0);
  return { items, entities };
}

/** Journeys of several calls as one list: the same destination and mode twice keeps the later answer in its first place. */
export function mergeJourneys(lists: Journey[][]): Journey[] {
  const out: Journey[] = [];
  for (const journey of lists.flat()) {
    const same = out.findIndex((j) => j.to.toLowerCase() === journey.to.toLowerCase() && j.mode === journey.mode && j.from === journey.from);
    if (same >= 0) out[same] = journey;
    else out.push(journey);
  }
  return out.slice(0, MAX_JOURNEYS);
}
