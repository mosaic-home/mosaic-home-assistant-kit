import { strings } from './data.ts';
import type { Card, CardLookup, ToolOutput } from './model.ts';

/**
 * Domains whose entities get a card of their own: they have controls or a view that a row in a
 * device card would lose (a thermostat's target, a player's transport, a forecast).
 */
export const ENTITY_CARD_DOMAINS = new Set([
  'weather',
  'todo',
  'media_player',
  'climate',
  'water_heater',
  'humidifier',
  'fan',
  'light',
  'lock',
  'cover',
  'valve',
  'vacuum',
  'camera',
  'calendar',
]);
/** Entities that are somewhere; the map shows them. */
export const MAP_DOMAINS = new Set(['person', 'device_tracker', 'zone']);

const MAX_ENTITY_CARDS = 3;
/** More own-card entities than this in one answer is an overview of the home ("which lights are on"). */
const MAX_ENTITIES_FOR_CARDS = 3;
const MAX_DEVICE_CARDS = 2;
/** More devices than this in one answer is an overview, not an answer about a device. */
const MAX_DEVICES_FOR_CARDS = 3;
/** A camera on a device with this many main entities (a printer, a doorbell) shows in the device card. */
const DEVICE_WORTH_A_CARD = 3;

const ENTITY_ID = /(?<![\w.])([a-z][a-z0-9_]*\.[a-z0-9][a-z0-9_]*)(?![\w.])/g;
/** HA's live context lists entities as `- names: Main name, Alias` lines. */
const NAMES_LINE = /^\s*-?\s*names?:\s*(.+)$/gm;

export const domainOf = (entityId: string) => entityId.split('.')[0]!;

/**
 * More entities than this named by one call is an overview of the home (HA's live context), not an
 * answer about a few of them.
 */
export const OVERVIEW_SIZE = 8;

/** States that mean an entity has nothing to show or control. */
const GONE = new Set(['unavailable', 'unknown']);

/** Entities one call names, by id or by the name HA shows, in the order they come up. */
function entitiesInCall(call: ToolOutput, lookup: CardLookup): string[] {
  const found: string[] = [];
  const add = (id: string) => {
    if (!found.includes(id) && lookup.deviceOf(id) !== undefined) found.push(id);
  };
  const texts: string[] = [];
  strings(call.args, texts);
  strings(call.result, texts);
  for (const text of texts) {
    for (const match of text.matchAll(ENTITY_ID)) add(match[1]!);
    for (const match of text.matchAll(NAMES_LINE)) {
      // The first name is the entity's own; the rest are aliases.
      const first = match[1]!.split(',')[0]!.trim().replace(/^['"]|['"]$/g, '');
      if (first) for (const id of lookup.entitiesNamed(first)) add(id);
    }
  }
  return found;
}

const merge = (lists: string[][]): string[] => [...new Set(lists.flat())];

/** Entities the calls name, by id or by the name HA shows, in the order they come up. */
export function entitiesInTools(calls: ToolOutput[], lookup: CardLookup): string[] {
  return merge(calls.map((call) => entitiesInCall(call, lookup)));
}

/**
 * Entities named by overview calls (each naming more than OVERVIEW_SIZE). They get no cards of their
 * own; the app may pick from them what the question asks about (the lights that are on).
 */
export function overviewEntities(calls: ToolOutput[], lookup: CardLookup): string[] {
  return merge(calls.map((call) => entitiesInCall(call, lookup)).filter((ids) => ids.length > OVERVIEW_SIZE));
}

/** Entities named by the calls that are not overviews: the ones the reply is about. */
export function answerEntities(calls: ToolOutput[], lookup: CardLookup): string[] {
  return merge(calls.map((call) => entitiesInCall(call, lookup)).filter((ids) => ids.length <= OVERVIEW_SIZE));
}

/** Whether the entity's state says it has nothing to show (unavailable or unknown). */
export function isGone(entityId: string, lookup: CardLookup): boolean {
  const state = lookup.stateOf?.(entityId);
  return state !== undefined && GONE.has(state);
}

/** Entity cards for the entities that deserve one, device cards for the rest. Located ones go to the map. */
export function entityAndDeviceCards(found: string[], lookup: CardLookup, skip: (entityId: string) => boolean): Card[] {
  const own: string[] = [];
  const grouped: string[] = [];
  for (const id of found) {
    const domain = domainOf(id);
    if (MAP_DOMAINS.has(domain) || skip(id)) continue;
    if (ENTITY_CARD_DOMAINS.has(domain) && isGone(id, lookup)) continue;
    const device = lookup.deviceOf(id);
    const cameraOfBigDevice = domain === 'camera' && device && lookup.deviceSize(device) >= DEVICE_WORTH_A_CARD;
    if (ENTITY_CARD_DOMAINS.has(domain) && !cameraOfBigDevice) own.push(id);
    else grouped.push(id);
  }
  const cards: Card[] = [];
  if (own.length <= MAX_ENTITIES_FOR_CARDS) {
    cards.push(...own.slice(0, MAX_ENTITY_CARDS).map((entityId): Card => ({ kind: 'entity', entityId })));
  }
  const byDevice = new Map<string, string[]>();
  for (const id of grouped) {
    const device = lookup.deviceOf(id);
    if (!device) continue;
    byDevice.set(device, [...(byDevice.get(device) ?? []), id]);
  }
  // A device whose named entities are all unavailable has nothing to show.
  for (const [device, ids] of byDevice) if (ids.every((id) => isGone(id, lookup))) byDevice.delete(device);
  if (byDevice.size && byDevice.size <= MAX_DEVICES_FOR_CARDS) {
    cards.push(
      ...[...byDevice.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, MAX_DEVICE_CARDS)
        .map(([deviceId, entities]): Card => ({ kind: 'device', deviceId, entities: entities.slice(0, 12) })),
    );
  }
  return cards;
}
