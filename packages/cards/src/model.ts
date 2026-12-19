/**
 * Cards under an assistant reply, worked out by the app from what the agent's tools returned.
 *
 * The agent is never asked for cards. Every tool call streams its arguments and result; the
 * recognisers look at their shape (a list of linked items, readings over time, coordinates, entity
 * ids) and, with the person's own registries, turn them into a few cards. Anything they do not
 * recognise gives no card.
 *
 * Snapshot cards (links, forecast, timeline, travel, status, progress, history, media, facts, checklist, map) keep
 * what the tool returned; live cards (device, entity, group) keep only ids and draw from Home Assistant's state.
 */

/** One item of a links card (news, search results). */
export interface LinkItem {
  title: string;
  url: string | null;
  image: string | null;
  source: string | null;
  text: string | null;
  /** When it was published, as the tool wrote it. */
  at: string | null;
}

/** One weather reading: now, an hour or a day. Temperatures in whatever unit the tool used. */
export interface Reading {
  /** The hour or day as the tool wrote it ("14:00", "2026-10-14"); empty for now. */
  label: string;
  /** The tool's own words or HA's condition code ("Partly cloudy", "partlycloudy"). */
  condition: string | null;
  temp: number | null;
  /** Days: the low (`temp` is the high). */
  low: number | null;
  /** Chance of rain, percent. */
  rain: number | null;
}

/** How a status reads: fine, worth a look, or a problem. */
export type Tone = 'good' | 'warn' | 'bad';

/** One entry of a list in time order: departures, events, reminders. */
export interface TimelineItem {
  time: string;
  title: string;
  /** "Platform 4 · Riverside Rail": the useful extras, labelled. */
  detail: string | null;
  /** "On time", "+6 min", "Cancelled", when the entry says. */
  status?: string | null;
  tone?: Tone | null;
  /** The time it is now expected, when that differs from `time`. */
  expected?: string | null;
}

/** Something with a state of its own: a line, a server, a service. */
export interface StatusItem {
  name: string;
  status: string;
  tone: Tone | null;
  /** Why, when it is not fine. */
  reason: string | null;
}

/** Something under way: a download, a print, a backup. */
export interface ProgressItem {
  name: string;
  /** 0 to 100. */
  percent: number;
  status: string | null;
  /** Time left, speed or size, as the tool wrote it. */
  detail: string | null;
}

/** Values over time, oldest first: `[epoch ms, value]`. */
export interface Series {
  name: string | null;
  unit: string | null;
  points: [number, number][];
}

/** A track, album, film or show. Tapping one asks the assistant to play it. */
export interface MediaItem {
  title: string;
  /** Artist, show or director. */
  subtitle: string | null;
  /** Year, length or episode. */
  meta: string | null;
  image: string | null;
  /** Something to listen to or to watch, when the entry says (a placeholder picture follows it). */
  kind: 'music' | 'video' | null;
  /** A short description: the plot, the album notes. */
  text?: string | null;
  /** Score out of 10. */
  rating?: number | null;
  /** "Science fiction, Drama". */
  genres?: string | null;
  /** A page about it (a trailer, the film's page); its picture stands in when the entry has none. */
  url?: string | null;
  /** Whether the person's own library has it to play, when the tool says ("inLibrary": false). */
  available?: boolean | null;
  /** Where else it can be watched or heard ("Streamly, FilmBox Plus"), as the tool names it. */
  elsewhere?: string | null;
  /** How far in the person got, 1 to 99 percent (continue watching). */
  progress?: number | null;
  /** Time left at that point ("38 min left"). */
  left?: string | null;
}

/** One entry of a list to tick off (a shopping list, a to-do list). */
export interface ChecklistItem {
  name: string;
  done: boolean;
}

export interface Fact {
  label: string;
  value: string;
}

/** A place on a map. `entityId` points move with the entity's live location. */
export interface MapPoint {
  lat: number;
  lon: number;
  label: string | null;
  /** Metres. */
  accuracy: number | null;
  entityId: string | null;
}

/** An area on a map: a circle, polygons or a line. Coordinates are `[lon, lat]`, as in GeoJSON. */
export interface MapShape {
  name: string | null;
  circle: { lat: number; lon: number; radius: number } | null;
  rings: [number, number][][];
  /** Lines (a route) rather than closed areas. */
  open: boolean;
}

/** How a journey is made. */
export type TravelMode = 'drive' | 'transit' | 'walk' | 'cycle';

/** One ride of a public transport journey. Times as the tool wrote them (usually ISO). */
export interface TransitLeg {
  /** "Bayline", "12", "Coastal Express". */
  line: string;
  /** What runs the line, in the tool's words ("Train", "Bus", "Tram"). */
  vehicle: string | null;
  from: string | null;
  to: string | null;
  departs: string | null;
  arrives: string | null;
  /** Where the vehicle is headed (shown on its front). */
  headsign: string | null;
  stops: number | null;
}

/** The best other way to make a journey, when it differs from the main one. */
export interface JourneyAlternative {
  minutes: number;
  via: string | null;
  delayMinutes: number | null;
  departs: string | null;
  /** The lines it rides, in order (public transport). */
  lines: string[];
}

/**
 * A journey to one place: how long it takes now, against the usual time when the tool says, the route and, for
 * public transport, the rides. `tone` reads the delay (see `journeyTone`); null when the tool gave no usual time.
 */
export interface Journey {
  to: string;
  from: string | null;
  mode: TravelMode | null;
  minutes: number;
  usualMinutes: number | null;
  /** Minutes over the usual time; negative when it is quicker than usual. */
  delayMinutes: number | null;
  km: number | null;
  /** The roads or the route's name ("Ring Road and A12"). */
  via: string | null;
  departs: string | null;
  arrives: string | null;
  legs: TransitLeg[];
  /** Walk to the first stop. */
  walkMinutesBefore: number | null;
  tone: Tone | null;
  alternative: JourneyAlternative | null;
}

export type ForecastCard ={ kind: 'forecast'; now: Reading | null; hours: Reading[]; days: Reading[] };
export type DeviceCard = { kind: 'device'; deviceId: string; entities: string[] };
export type MapCard = { kind: 'map'; points: MapPoint[]; shapes: MapShape[] };

export type Card =
  | { kind: 'links'; items: LinkItem[] }
  | ForecastCard
  /** `title`: whose list it is ("Riverside station"); `notice`: a message about all of it (disruption). */
  | { kind: 'timeline'; items: TimelineItem[]; title?: string | null; notice?: string | null }
  | { kind: 'status'; items: StatusItem[] }
  /** Journeys to one or more places (traffic, public transport), one item per destination, in the order asked. */
  | { kind: 'travel'; items: Journey[] }
  /** Devices of one kind the question was about ("light status"), live: `domain` names the kind. */
  | { kind: 'group'; domain: string; entities: string[] }
  | { kind: 'progress'; items: ProgressItem[] }
  | { kind: 'history'; series: Series[] }
  | { kind: 'media'; items: MediaItem[] }
  | { kind: 'facts'; items: Fact[] }
  /** A list to tick off: a to-do list's items, or a plain list of short names. */
  /** `title`: the list's own name, when the tool gave one ("Shopping list"). */
  | { kind: 'checklist'; items: ChecklistItem[]; title?: string | null }
  | MapCard
  /** A device the reply is about; `entities` are the ones the tools named. */
  | DeviceCard
  /** An entity with a card of its own (a thermostat, a player, a weather or to-do entity). */
  | { kind: 'entity'; entityId: string };

/** A finished tool call, its arguments and result already unwrapped to plain data. */
export interface ToolOutput {
  name: string;
  args?: unknown;
  result?: unknown;
}

/** What the app knows about the person's home, for turning ids and names into cards. */
export interface CardLookup {
  /** The device of an entity, null when it has none, undefined when there is no such entity. */
  deviceOf(entityId: string): string | null | undefined;
  /** Entities shown under exactly this name (case-insensitive). */
  entitiesNamed(name: string): string[];
  /** How many main (not hidden, not configuration or diagnostic) entities a device has. */
  deviceSize(deviceId: string): number;
  /** Where an entity is (people, trackers, zones), when its state says. */
  locationOf(entityId: string): { lat: number; lon: number; accuracy: number | null; radius: number | null; name: string | null } | null;
  /** The entity's state right now ("on", "unavailable"), when known. Unavailable entities get no card. */
  stateOf?(entityId: string): string | undefined;
}

export const MAX_LINK_ITEMS = 8;
export const MAX_READINGS = 12;
export const MAX_TIMELINE_ITEMS = 8;
export const MAX_STATUS_ITEMS = 12;
export const MAX_JOURNEYS = 6;
/** Rides kept per journey. */
export const MAX_LEGS = 6;
export const MAX_GROUP_ENTITIES = 24;
export const MAX_PROGRESS_ITEMS = 6;
export const MAX_SERIES = 3;
export const MAX_SERIES_POINTS = 96;
export const MAX_MEDIA_ITEMS = 10;
export const MAX_FACTS = 8;
export const MAX_CHECKLIST_ITEMS = 30;
export const MAX_MAP_POINTS = 20;
/** Vertices kept across all shapes of one map. */
export const MAX_MAP_VERTICES = 400;
