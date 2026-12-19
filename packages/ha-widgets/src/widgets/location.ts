import { attrString, isUnavailable, nameOf } from '../entity.ts';
import { agoText, numberText, parseTime, timeText, toNumber } from '../format.ts';
import type { EntityState, WidgetConfig, WidgetContext, WidgetType } from '../types.ts';
import type { Avatar, Row, Tone, View } from '../view.ts';
import { option, tapAction } from './common.ts';

/** A point on the earth, in degrees. */
export interface LatLon {
  lat: number;
  lon: number;
}

/** Mean radius of the earth (IUGG), in metres. */
const EARTH_RADIUS = 6_371_008.8;
const METRES_PER_MILE = 1609.344;
const NBSP = String.fromCharCode(0xa0);

/** Great-circle distance between two points, in metres (haversine). */
export function distanceBetween(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** An entity's position from its `latitude` and `longitude` attributes, or null. */
export function positionOf(state: EntityState | null | undefined): LatLon | null {
  const lat = toNumber(state?.attributes.latitude);
  const lon = toNumber(state?.attributes.longitude);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export type LengthUnit = 'km' | 'mi';

/** The unit to measure in: the widget's choice, else Home Assistant's, else miles with °F. */
export function lengthUnitFor(config: WidgetConfig, context: WidgetContext): LengthUnit {
  const chosen = option<string>(config, 'units', 'auto');
  if (chosen === 'km' || chosen === 'mi') return chosen;
  if (context.lengthUnit === 'km' || context.lengthUnit === 'mi') return context.lengthUnit;
  return context.temperatureUnit === '°F' ? 'mi' : 'km';
}

/** A distance as a number and its unit, rounded as people say it: "350 m", "2.4 km", "38 km", "0.3 mi", "12 mi". */
export function distanceText(metres: number, unit: LengthUnit, locale: string): { value: string; unit: string } {
  if (unit === 'km' && metres < 1000) {
    const step = metres < 100 ? 10 : 50;
    return { value: numberText(Math.max(step, Math.round(metres / step) * step), locale, 0), unit: 'm' };
  }
  const amount = unit === 'km' ? metres / 1000 : metres / METRES_PER_MILE;
  if (amount < 10) return { value: numberText(Math.max(0.1, Math.round(amount * 10) / 10), locale, 1), unit };
  return { value: numberText(Math.round(amount), locale, 0), unit };
}

/** "AL" for "Ada Lovelace", "A" for "Ada". */
export function initialsOf(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .map((word) => Array.from(word).find((c) => /\p{L}|\p{N}/u.test(c)))
    .filter((c): c is string => Boolean(c));
  if (!parts.length) return '?';
  const letters = parts.length === 1 ? parts[0]! : parts[0]! + parts[parts.length - 1]!;
  return letters.toLocaleUpperCase();
}

/** How long someone has been where they are: "since 14:05", "since yesterday", "for 3 days". */
export function sinceText(at: number, now: number, locale: string): string {
  const hours = (now - at) / 3_600_000;
  if (hours < 1 / 60) return 'just now';
  if (hours < 20) return `since ${timeText(at, locale)}`;
  const label = agoText(at, now);
  return label === 'yesterday' ? 'since yesterday' : `for ${label.replace(/ ago$/, '')}`;
}

/** Where a person is, worked out from their state and position and the home zone. */
export interface Whereabouts {
  kind: 'home' | 'zone' | 'away' | 'near' | 'unknown';
  /** "Home", "Work", "Away", "Near home", "Unknown". */
  place: string;
  /** Metres from home, when both positions are known. */
  metres?: number;
  /** When they got there (the state's last change), epoch ms. */
  since?: number;
  tone: Tone;
}

export function whereabouts(state: EntityState, home: EntityState | null): Whereabouts {
  const since = parseTime(state.last_changed) || undefined;
  const at = (w: Omit<Whereabouts, 'since'>): Whereabouts => ({ ...w, ...(since ? { since } : {}) });
  if (isUnavailable(state)) return { kind: 'unknown', place: 'Unknown', tone: 'unavailable' };
  const here = positionOf(state);
  const base = positionOf(home);
  const metres = here && base ? distanceBetween(here, base) : undefined;
  const far = metres !== undefined ? { metres } : {};
  if (state.state === 'home') return at({ kind: 'home', place: 'Home', tone: 'success' });
  if (state.state !== 'not_home') return at({ kind: 'zone', place: state.state, tone: 'accent', ...far });
  if (metres !== undefined) {
    // Within the home zone's edge, give or take the fix's accuracy, but not yet reported home.
    const radius = toNumber(home?.attributes.radius) ?? 100;
    const accuracy = toNumber(state.attributes.gps_accuracy) ?? 0;
    if (metres <= radius + Math.min(accuracy, 500)) return at({ kind: 'near', place: 'Near home', tone: 'success', metres });
  }
  return at({ kind: 'away', place: 'Away', tone: 'neutral', ...far });
}

function avatarOf(state: EntityState, name: string, where: Whereabouts): Avatar {
  const picture = attrString(state, 'entity_picture');
  const badge = where.kind === 'home' || where.kind === 'near' ? 'home' : where.kind === 'unknown' ? 'help' : 'map-marker';
  return { initials: initialsOf(name), badge, ...(picture ? { picture: { kind: 'url', url: picture } } : {}) };
}

/** "4.2 km from home · since 09:12", leaving out what isn't known. */
function detailOf(where: Whereabouts, distance: string | undefined, context: WidgetContext): string | undefined {
  const parts = [distance, where.since ? sinceText(where.since, context.now, context.locale) : undefined].filter((p): p is string => Boolean(p));
  // No-break spaces inside each part, so a narrow widget breaks the line between them.
  return parts.length ? parts.map((p) => p.replace(/\s/g, NBSP)).join(`${NBSP}· `) : undefined;
}

function personView(config: WidgetConfig, entityId: string, state: EntityState, home: EntityState | null, context: WidgetContext): View {
  const name = nameOf(state, entityId, config);
  const where = whereabouts(state, home);
  const unit = lengthUnitFor(config, context);
  const distance = where.metres !== undefined ? distanceText(where.metres, unit, context.locale) : undefined;
  const base: View = {
    type: 'location',
    layout: 'tile',
    status: isUnavailable(state) ? 'unavailable' : 'ok',
    title: name,
    icon: where.kind === 'home' ? 'home-account' : 'map-marker-account',
    avatar: avatarOf(state, nameOf(state, entityId), where),
    tone: where.tone,
    controls: [],
    tap: tapAction(config, undefined),
  };
  if (where.kind === 'away' && distance) {
    return {
      ...base,
      subtitle: 'Away',
      value: distance.value,
      unit: distance.unit,
      ...withDetail(detailOf(where, 'from home', context)),
    };
  }
  const away = where.kind === 'zone' && distance ? `${distance.value} ${distance.unit} from home` : undefined;
  return { ...base, value: where.place, ...withDetail(detailOf(where, away, context)) };
}

function withDetail(detail: string | undefined): { detail?: string } {
  return detail ? { detail } : {};
}

function personRow(entityId: string, state: EntityState | null, home: EntityState | null, unit: LengthUnit, context: WidgetContext): Row {
  if (!state) {
    const name = nameOf(null, entityId);
    return { id: entityId, icon: 'account-question', title: name, value: 'Not found', brief: 'Not found', tone: 'unavailable', initials: initialsOf(name) };
  }
  const name = nameOf(state, entityId);
  const where = whereabouts(state, home);
  const avatar = avatarOf(state, name, where);
  const distance = where.metres !== undefined && where.kind !== 'home' && where.kind !== 'near' ? distanceText(where.metres, unit, context.locale) : undefined;
  const since = where.since ? sinceText(where.since, context.now, context.locale) : undefined;
  return {
    id: entityId,
    icon: where.kind === 'home' ? 'home-account' : 'account',
    title: name,
    value: distance ? `${distance.value} ${distance.unit}` : where.place,
    ...withDetail([distance ? where.place : undefined, since].filter(Boolean).join(' · ') || undefined),
    brief: !distance ? where.place : where.kind === 'zone' ? `${distance.value} ${distance.unit} · ${where.place}` : `${distance.value} ${distance.unit} away`,
    tone: where.tone,
    initials: avatar.initials,
    ...(avatar.picture ? { picture: avatar.picture } : {}),
  };
}

export const location: WidgetType = {
  id: 'location',
  name: 'Location',
  description: 'Where someone is and how far from home, with their photo; one person or the whole family',
  icon: 'map-marker-account',
  entities: { domains: ['person'], count: 'many', label: 'People', min: 1, max: 8 },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    {
      id: 'units',
      label: 'Distances in',
      kind: 'choice',
      default: 'auto',
      choices: [
        { value: 'auto', label: 'Home Assistant’s units' },
        { value: 'km', label: 'Kilometres' },
        { value: 'mi', label: 'Miles' },
      ],
    },
    {
      id: 'tap',
      label: 'Tapping the widget',
      kind: 'choice',
      default: 'refresh',
      choices: [
        { value: 'refresh', label: 'Updates the widget' },
        { value: 'app', label: 'Opens the app' },
      ],
    },
  ],
  needs: (config) => [...config.entities.map((entityId) => ({ kind: 'state' as const, entityId })), ...(config.entities.length ? [{ kind: 'state' as const, entityId: 'zone.home' }] : [])],
  build: (config, data, context) => {
    const home = data.states['zone.home'] ?? null;
    const entities = config.entities;
    if (entities.length === 1) {
      const entityId = entities[0]!;
      const state = data.states[entityId] ?? null;
      if (!state) {
        return {
          type: 'location',
          layout: 'tile',
          status: 'missing',
          title: config.name || nameOf(null, entityId),
          icon: 'account-question',
          tone: 'unavailable',
          value: '–',
          message: 'Not found in Home Assistant',
          controls: [],
          tap: { kind: 'open-app' },
        };
      }
      return personView(config, entityId, state, home, context);
    }
    const unit = lengthUnitFor(config, context);
    const rows = entities.map((entityId) => personRow(entityId, data.states[entityId] ?? null, home, unit, context));
    const found = entities.map((id) => data.states[id] ?? null).filter((s): s is EntityState => s !== null);
    const atHome = found.filter((s) => s.state === 'home').length;
    const known = found.filter((s) => !isUnavailable(s)).length;
    const everyone = known === entities.length;
    const value = !known ? '–' : everyone && atHome === known ? 'All home' : everyone && atHome === 0 ? 'All away' : `${atHome} home`;
    return {
      type: 'location',
      layout: 'list',
      status: entities.length ? 'ok' : 'missing',
      title: config.name || 'Location',
      icon: atHome ? 'home-account' : 'map-marker-account',
      tone: atHome ? 'success' : known ? 'neutral' : 'unavailable',
      value,
      ...(known ? { subtitle: value } : {}),
      rows,
      controls: [],
      tap: tapAction(config, undefined),
      ...(entities.length ? {} : { message: 'Choose people' }),
    };
  },
};
