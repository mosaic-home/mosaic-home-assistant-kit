import { findChecklist, findPlainChecklist } from './checklist.ts';
import { answerEntities, entityAndDeviceCards, domainOf } from './entities.ts';
import { findFacts } from './facts.ts';
import { findHistory } from './history.ts';
import { findLinks } from './links.ts';
import { findMap, mapContent, type Collected } from './map.ts';
import { findMedia } from './media.ts';
import type { Card, CardLookup, ForecastCard, Journey, ToolOutput } from './model.ts';
import { findProgress } from './progress.ts';
import { findTimelineCard } from './timeline.ts';
import { findTravel, mergeJourneys } from './travel.ts';
import { findStatuses } from './status.ts';
import { findForecast, readingCount } from './weather.ts';

export * from './model.ts';
export { entitiesInTools, overviewEntities, answerEntities, isGone, OVERVIEW_SIZE, ENTITY_CARD_DOMAINS, MAP_DOMAINS } from './entities.ts';
export { findChecklist, findPlainChecklist } from './checklist.ts';
export { findFacts } from './facts.ts';
export { findHistory } from './history.ts';
export { findLinks } from './links.ts';
export { findMap, mapContent } from './map.ts';
export { findMedia } from './media.ts';
export { findProgress } from './progress.ts';
export { findTimeline, findTimelineCard } from './timeline.ts';
export { findTravel, mergeJourneys, journeyTone, parseMinutes, type FoundTravel } from './travel.ts';
export { findStatuses, toneOf } from './status.ts';
export { findForecast } from './weather.ts';
export { encodeCard, encodeCards, decodeCards } from './storage.ts';

/**
 * The cards for one reply. Each call's result is read by every recogniser, most specific first, and
 * a list one card has taken is not offered to the next (a forecast's hours are not also a timeline).
 * Of each kind the richest is kept, except journeys: every call's are kept, in order, as one travel card (one call
 * per destination is common). A plain list of names, then facts, only when nothing else matched.
 * Entities named by an overview call (HA's live context listing the whole home) get no cards.
 * `reply`, the finished answer's text, picks between lists of media.
 */
export function cardsFromTools(calls: ToolOutput[], lookup: CardLookup, reply?: string | null): Card[] {
  // Of several lists of films or tracks, the one the reply talks about (a watch history read to
  // leave things out is not the recommendation), then the longest.
  const said = reply?.toLowerCase() ?? '';
  const mentioned = (items: { title: string }[]) => (said ? items.filter((i) => said.includes(i.title.toLowerCase())).length : 0);
  let forecast: ForecastCard | null = null;
  let history: Extract<Card, { kind: 'history' }> | null = null;
  let progress: Extract<Card, { kind: 'progress' }> | null = null;
  let media: Extract<Card, { kind: 'media' }> | null = null;
  let links: Extract<Card, { kind: 'links' }> | null = null;
  let checklist: Extract<Card, { kind: 'checklist' }> | null = null;
  let timeline: Extract<Card, { kind: 'timeline' }> | null = null;
  let status: Extract<Card, { kind: 'status' }> | null = null;
  let plainList: Extract<Card, { kind: 'checklist' }> | null = null;
  let facts: Extract<Card, { kind: 'facts' }> | null = null;
  const places: Collected[] = [];
  const journeys: Journey[][] = [];
  const travelEntities = new Set<string>();

  for (const call of calls) {
    const used = new Set<unknown>();
    const data = call.result;
    let found = false;
    const trips = findTravel(data, used);
    if (trips.items.length) {
      found = true;
      journeys.push(trips.items);
      for (const id of trips.entities) travelEntities.add(id);
    }
    const weather = findForecast(data, used);
    if (weather) {
      found = true;
      if (!forecast || readingCount(weather) > readingCount(forecast)) forecast = weather;
    }
    const series = findHistory(data, used);
    if (series.length) {
      found = true;
      if (!history || series.length > history.series.length) history = { kind: 'history', series };
    }
    const tasks = findProgress(data, used);
    if (tasks.length) {
      found = true;
      if (!progress || tasks.length > progress.items.length) progress = { kind: 'progress', items: tasks };
    }
    const shows = findMedia(data, used);
    if (shows.length) {
      found = true;
      const better = !media || mentioned(shows) > mentioned(media.items) || (mentioned(shows) === mentioned(media.items) && shows.length > media.items.length);
      if (better) media = { kind: 'media', items: shows };
    }
    const items = findLinks(data, used);
    if (items.length) {
      found = true;
      if (!links || items.length > links.items.length) links = { kind: 'links', items };
    }
    const todo = findChecklist(data, used);
    if (todo.length) {
      found = true;
      if (!checklist || todo.length > checklist.items.length) checklist = { kind: 'checklist', items: todo };
    }
    const events = findTimelineCard(data, used);
    if (events) {
      found = true;
      if (!timeline || events.items.length > timeline.items.length) {
        timeline = { kind: 'timeline', items: events.items, ...(events.title ? { title: events.title } : {}), ...(events.notice ? { notice: events.notice } : {}) };
      }
    }
    const states = findStatuses(data, used);
    if (states.length) {
      found = true;
      if (!status || states.length > status.items.length) status = { kind: 'status', items: states };
    }
    const place = mapContent(data);
    // A single place beside another card is where the data is about (a forecast's town), not the point.
    if (place.shapes.length || place.points.length > 1 || (place.points.length === 1 && !found)) {
      places.push(place);
      found = true;
    }
    if (!found && !plainList) {
      const names = findPlainChecklist(data, used);
      if (names.items.length) {
        plainList = { kind: 'checklist', items: names.items, title: names.title };
        found = true;
      }
    }
    if (!found && !facts) {
      const plain = findFacts(data);
      if (plain.length) facts = { kind: 'facts', items: plain };
    }
  }

  const named = answerEntities(calls, lookup);
  const map = findMap(places, named, lookup);
  const merged = mergeJourneys(journeys);
  const travel: Extract<Card, { kind: 'travel' }> | null = merged.length ? { kind: 'travel', items: merged } : null;
  const cards: Card[] = [forecast, history, progress, media, links, checklist, travel, timeline, status, map].filter((c): c is NonNullable<typeof c> => c !== null);
  // A forecast from a tool already says what a weather entity would; a journey what its travel time sensor would.
  cards.push(...entityAndDeviceCards(named, lookup, (id) => (Boolean(forecast) && domainOf(id) === 'weather') || travelEntities.has(id)));
  if (!cards.length && plainList) cards.push(plainList);
  if (!cards.length && facts) cards.push(facts);
  return cards;
}
