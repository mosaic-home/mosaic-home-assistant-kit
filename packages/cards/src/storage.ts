import type { Json } from '@mosaic-home/ha-client';
import { details } from './media.ts';
import {
  MAX_CHECKLIST_ITEMS,
  MAX_FACTS,
  MAX_LINK_ITEMS,
  MAX_MAP_POINTS,
  MAX_MAP_VERTICES,
  MAX_MEDIA_ITEMS,
  MAX_PROGRESS_ITEMS,
  MAX_READINGS,
  MAX_SERIES,
  MAX_SERIES_POINTS,
  MAX_TIMELINE_ITEMS,
  MAX_STATUS_ITEMS,
  MAX_GROUP_ENTITIES,
  MAX_JOURNEYS,
  MAX_LEGS,
  type Card,
  type Journey,
  type JourneyAlternative,
  type TransitLeg,
  type TravelMode,
  type Tone,
  type MapPoint,
  type MediaItem,
  type MapShape,
  type Reading,
  type Series,
} from './model.ts';

/**
 * Cards in the compact message encoding: one short array per card, its kind first. Decoding is
 * defensive like the rest of the codec: anything malformed is dropped, and limits are applied again
 * because other clients share the data.
 */

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const arr = (value: unknown, max: number): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);

function some<T>(value: unknown, max: number, decode: (entry: unknown[]) => T | null): T[] {
  return arr(value, max)
    .map((entry) => (Array.isArray(entry) ? decode(entry) : null))
    .filter((item): item is T => item !== null);
}

const tone = (value: unknown): Tone | null => (value === 'good' || value === 'warn' || value === 'bad' ? value : null);

/** Media kinds stored as one letter; older messages have none. */
const mediaKind = (value: unknown): MediaItem['kind'] => (value === 'a' ? 'music' : value === 'v' ? 'video' : null);

const encodeReading = (r: Reading): Json => [r.label, r.condition, r.temp, r.low, r.rain];
const decodeReading = (r: unknown[]): Reading => ({ label: str(r[0]) ?? '', condition: str(r[1]), temp: num(r[2]), low: num(r[3]), rain: num(r[4]) });

/** Travel modes stored as one letter. */
const MODE_LETTERS: Record<TravelMode, string> = { drive: 'd', transit: 't', walk: 'w', cycle: 'c' };
const travelMode = (value: unknown): TravelMode | null =>
  value === 'd' ? 'drive' : value === 't' ? 'transit' : value === 'w' ? 'walk' : value === 'c' ? 'cycle' : null;

const encodeLeg = (l: TransitLeg): Json => [l.line, l.vehicle, l.from, l.to, l.departs, l.arrives, l.headsign, l.stops];
const decodeLeg = (l: unknown[]): TransitLeg | null =>
  str(l[0])
    ? { line: str(l[0])!, vehicle: str(l[1]), from: str(l[2]), to: str(l[3]), departs: str(l[4]), arrives: str(l[5]), headsign: str(l[6]), stops: num(l[7]) }
    : null;

const encodeJourney = (j: Journey): Json => [
  j.to,
  j.from,
  j.mode ? MODE_LETTERS[j.mode] : null,
  j.minutes,
  j.usualMinutes,
  j.delayMinutes,
  j.km,
  j.via,
  j.departs,
  j.arrives,
  j.legs.map(encodeLeg),
  j.walkMinutesBefore,
  j.tone,
  j.alternative ? [j.alternative.minutes, j.alternative.via, j.alternative.delayMinutes, j.alternative.departs, j.alternative.lines] : null,
];

function decodeAlternative(a: unknown): JourneyAlternative | null {
  if (!Array.isArray(a) || num(a[0]) === null) return null;
  return { minutes: num(a[0])!, via: str(a[1]), delayMinutes: num(a[2]), departs: str(a[3]), lines: arr(a[4], MAX_LEGS).filter((l): l is string => typeof l === 'string') };
}

function decodeJourney(j: unknown[]): Journey | null {
  const to = str(j[0]);
  const minutes = num(j[3]);
  if (!to || minutes === null) return null;
  return {
    to,
    from: str(j[1]),
    mode: travelMode(j[2]),
    minutes,
    usualMinutes: num(j[4]),
    delayMinutes: num(j[5]),
    km: num(j[6]),
    via: str(j[7]),
    departs: str(j[8]),
    arrives: str(j[9]),
    legs: some(j[10], MAX_LEGS, decodeLeg),
    walkMinutesBefore: num(j[11]),
    tone: tone(j[12]),
    alternative: decodeAlternative(j[13]),
  };
}

const encodePosition = (p: [number, number]): Json => [p[0], p[1]];

function decodeShape(s: unknown[]): MapShape | null {
  const circle = Array.isArray(s[1]) && num(s[1][0]) !== null && num(s[1][1]) !== null && num(s[1][2]) !== null
    ? { lat: num(s[1][0])!, lon: num(s[1][1])!, radius: num(s[1][2])! }
    : null;
  const rings = arr(s[2], 50).map((ring) =>
    arr(ring, MAX_MAP_VERTICES)
      .map((p) => (Array.isArray(p) && num(p[0]) !== null && num(p[1]) !== null ? ([num(p[0])!, num(p[1])!] as [number, number]) : null))
      .filter((p): p is [number, number] => p !== null),
  );
  const open = s[3] === 1;
  const kept = rings.filter((r) => r.length >= (open ? 2 : 3));
  return circle || kept.length ? { name: str(s[0]), circle, rings: kept, open } : null;
}

function decodePoint(p: unknown[]): MapPoint | null {
  const lat = num(p[0]);
  const lon = num(p[1]);
  return lat === null || lon === null ? null : { lat, lon, label: str(p[2]), accuracy: num(p[3]), entityId: str(p[4]) };
}

function decodeSeries(s: unknown[]): Series | null {
  const points = arr(s[2], MAX_SERIES_POINTS)
    .map((p) => (Array.isArray(p) && num(p[0]) !== null && num(p[1]) !== null ? ([num(p[0])! * 1000, num(p[1])!] as [number, number]) : null))
    .filter((p): p is [number, number] => p !== null);
  return points.length >= 2 ? { name: str(s[0]), unit: str(s[1]), points } : null;
}

export function encodeCard(card: Card): Json {
  switch (card.kind) {
    case 'links':
      return ['l', card.items.map((i) => [i.title, i.url, i.image, i.source, i.text, i.at])];
    case 'forecast':
      return ['f', card.now ? encodeReading(card.now) : null, card.hours.map(encodeReading), card.days.map(encodeReading)];
    case 'timeline': {
      const items = card.items.map((i) =>
        i.status || i.expected ? [i.time, i.title, i.detail, i.status ?? null, i.tone ?? null, i.expected ?? null] : [i.time, i.title, i.detail],
      );
      return card.title || card.notice ? ['t', items, card.title ?? null, card.notice ?? null] : ['t', items];
    }
    case 'travel':
      return ['j', card.items.map(encodeJourney)];
    case 'status':
      return ['s', card.items.map((i) => [i.name, i.status, i.tone, i.reason])];
    case 'group':
      return ['n', card.domain, card.entities];
    case 'progress':
      return ['p', card.items.map((i) => [i.name, i.percent, i.status, i.detail])];
    case 'history':
      // Times in seconds: shorter, and nothing here needs milliseconds.
      return ['h', card.series.map((s) => [s.name, s.unit, s.points.map(([t, v]) => [Math.round(t / 1000), v])])];
    case 'media':
      return [
        'm',
        card.items.map((i) => [
          i.title,
          i.subtitle,
          i.meta,
          i.image,
          i.kind === 'music' ? 'a' : i.kind === 'video' ? 'v' : null,
          ...(i.text || i.rating || i.genres || i.url || typeof i.available === 'boolean' || i.elsewhere || i.progress
            ? [
                i.text ?? null,
                i.rating ?? null,
                i.genres ?? null,
                i.url ?? null,
                typeof i.available === 'boolean' ? (i.available ? 1 : 0) : null,
                i.elsewhere ?? null,
                i.progress ?? null,
                i.left ?? null,
              ]
            : []),
        ]),
      ];
    case 'checklist':
      return card.title ? ['c', card.items.map((i) => [i.name, i.done ? 1 : 0]), card.title] : ['c', card.items.map((i) => [i.name, i.done ? 1 : 0])];
    case 'facts':
      return ['k', card.items.map((f) => [f.label, f.value])];
    case 'map':
      return [
        'g',
        card.points.map((p) => [p.lat, p.lon, p.label, p.accuracy, p.entityId]),
        card.shapes.map((s) => [
          s.name,
          s.circle ? [s.circle.lat, s.circle.lon, s.circle.radius] : null,
          s.rings.map((r) => r.map(encodePosition)),
          s.open ? 1 : 0,
        ]),
      ];
    case 'device':
      return ['d', card.deviceId, card.entities];
    case 'entity':
      return ['e', card.entityId];
  }
}

function decodeCard(entry: unknown[]): Card | null {
  switch (entry[0]) {
    case 'l': {
      const items = some(entry[1], MAX_LINK_ITEMS, (i) =>
        str(i[0]) ? { title: str(i[0])!, url: str(i[1]), image: str(i[2]), source: str(i[3]), text: str(i[4]), at: str(i[5]) } : null,
      );
      return items.length ? { kind: 'links', items } : null;
    }
    case 'f': {
      const now = Array.isArray(entry[1]) ? decodeReading(entry[1]) : null;
      const hours = some(entry[2], MAX_READINGS, decodeReading);
      const days = some(entry[3], MAX_READINGS, decodeReading);
      return now || hours.length || days.length ? { kind: 'forecast', now, hours, days } : null;
    }
    case 't': {
      const items = some(entry[1], MAX_TIMELINE_ITEMS, (i) =>
        str(i[0]) && str(i[1])
          ? {
              time: str(i[0])!,
              title: str(i[1])!,
              detail: str(i[2]),
              ...(str(i[3]) ? { status: str(i[3]) } : {}),
              ...(tone(i[4]) ? { tone: tone(i[4]) } : {}),
              ...(str(i[5]) ? { expected: str(i[5]) } : {}),
            }
          : null,
      );
      const title = str(entry[2]);
      const notice = str(entry[3]);
      return items.length ? { kind: 'timeline', items, ...(title ? { title } : {}), ...(notice ? { notice } : {}) } : null;
    }
    case 'j': {
      const items = some(entry[1], MAX_JOURNEYS, decodeJourney);
      return items.length ? { kind: 'travel', items } : null;
    }
    case 's': {
      const items = some(entry[1], MAX_STATUS_ITEMS, (i) =>
        str(i[0]) && str(i[1]) ? { name: str(i[0])!, status: str(i[1])!, tone: tone(i[2]), reason: str(i[3]) } : null,
      );
      return items.length ? { kind: 'status', items } : null;
    }
    case 'n': {
      const entities = arr(entry[2], MAX_GROUP_ENTITIES).filter((e): e is string => typeof e === 'string');
      return str(entry[1]) && entities.length ? { kind: 'group', domain: str(entry[1])!, entities } : null;
    }
    case 'p': {
      const items = some(entry[1], MAX_PROGRESS_ITEMS, (i) =>
        str(i[0]) && num(i[1]) !== null ? { name: str(i[0])!, percent: Math.min(100, Math.max(0, num(i[1])!)), status: str(i[2]), detail: str(i[3]) } : null,
      );
      return items.length ? { kind: 'progress', items } : null;
    }
    case 'h': {
      const series = some(entry[1], MAX_SERIES, decodeSeries);
      return series.length ? { kind: 'history', series } : null;
    }
    case 'm': {
      const items = some(entry[1], MAX_MEDIA_ITEMS, (i) =>
        str(i[0])
          ? {
              title: str(i[0])!,
              subtitle: str(i[1]),
              meta: str(i[2]),
              image: str(i[3]),
              kind: mediaKind(i[4]),
              ...details({
                text: str(i[5]),
                rating: num(i[6]),
                genres: str(i[7]),
                url: str(i[8]),
                available: i[9] === 1 ? true : i[9] === 0 ? false : null,
                elsewhere: str(i[10]),
                progress: num(i[11]),
                left: str(i[12]),
              }),
            }
          : null,
      );
      return items.length ? { kind: 'media', items } : null;
    }
    case 'c': {
      const items = some(entry[1], MAX_CHECKLIST_ITEMS, (i) => (str(i[0]) ? { name: str(i[0])!, done: i[1] === 1 } : null));
      const title = str(entry[2]);
      return items.length ? { kind: 'checklist', items, ...(title ? { title } : {}) } : null;
    }
    case 'k': {
      const items = some(entry[1], MAX_FACTS, (f) => (str(f[0]) && str(f[1]) ? { label: str(f[0])!, value: str(f[1])! } : null));
      return items.length ? { kind: 'facts', items } : null;
    }
    case 'g': {
      const points = some(entry[1], MAX_MAP_POINTS, decodePoint);
      const shapes = some(entry[2], 50, decodeShape);
      return points.length || shapes.length ? { kind: 'map', points, shapes } : null;
    }
    case 'd': {
      if (!str(entry[1])) return null;
      const entities = arr(entry[2], 12).filter((e): e is string => typeof e === 'string');
      return { kind: 'device', deviceId: str(entry[1])!, entities };
    }
    case 'e':
      return str(entry[1]) ? { kind: 'entity', entityId: str(entry[1])! } : null;
    default:
      return null;
  }
}

export function encodeCards(cards: Card[] | undefined): Json | undefined {
  return cards?.length ? cards.map(encodeCard) : undefined;
}

export function decodeCards(value: unknown): Card[] | undefined {
  const out = some(value, 12, decodeCard);
  return out.length ? out : undefined;
}
