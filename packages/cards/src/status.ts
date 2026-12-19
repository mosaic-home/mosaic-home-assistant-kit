import { bestList, firstNumber, firstText, isObj } from './data.ts';
import { URL_KEYS } from './links.ts';
import { MAX_STATUS_ITEMS, type StatusItem, type Tone } from './model.ts';
import { TEMP_KEYS } from './weather.ts';

const BAD = /\b(cancel(l)?ed|suspended|closed|severe|down|offline|outage|failed|failing|error|critical|stopped|unreachable|no service|part closure|disrupted)\b/i;
const WARN = /\b(delay(ed|s)?|late|reduced|minor|degraded|partial|slow|warning|planned|special service|part suspended|busy|maintenance|stalled|paused|unknown)\b/i;
const GOOD = /\b(good( service)?|normal|ok|okay|operational|running|online|healthy|up|on time|active|fine|available|connected|no issues)\b/i;

/** How a status word reads, in English; null when it says neither way. Problems win over good words. */
export function toneOf(text: string | null | undefined): Tone | null {
  if (!text) return null;
  if (BAD.test(text)) return 'bad';
  if (WARN.test(text)) return 'warn';
  if (GOOD.test(text)) return 'good';
  return null;
}

const NAME_KEYS = ['line', 'name', 'service', 'title', 'host', 'component', 'system', 'label', 'device', 'route'];
const STATE_KEYS = ['status', 'state', 'health', 'condition', 'statusText', 'status_text', 'statusDescription'];
const REASON_KEYS = ['reason', 'message', 'description', 'details', 'detail', 'note', 'cause'];

function toStatusItem(value: unknown): StatusItem | null {
  if (!isObj(value)) return null;
  // Home Assistant entities, readings and links have cards of their own.
  if ('entity_id' in value || 'entityId' in value || firstNumber(value, TEMP_KEYS) !== null || firstText(value, URL_KEYS, 1000)) return null;
  const name = firstText(value, NAME_KEYS, 80);
  const status = firstText(value, STATE_KEYS, 60);
  if (!name || !status || name === status) return null;
  // A word or a short phrase, not a number, a time or a sentence.
  if (/^[\d.,:%\s-]+$/.test(status) || status.split(/\s+/).length > 5) return null;
  const tone = toneOf(status);
  const reason = firstText(value, REASON_KEYS, 400);
  return { name, status, tone, reason: reason && reason !== status ? reason : null };
}

/**
 * Lines, servers, services: a list of named things each with a short status. A list of one counts
 * only when its status clearly reads one way ("Reduced service"), so a lone record is not mistaken for it.
 */
export function findStatuses(data: unknown, used: Set<unknown> = new Set()): StatusItem[] {
  const found = bestList(data, toStatusItem, 1, used);
  if (!found) return [];
  if (found.items.length < 2 && !found.items.every((item) => item.tone)) return [];
  // Most items reading one way or another, or it is a list of something else that happens to have a state.
  if (found.items.filter((item) => item.tone).length * 2 < found.items.length) return [];
  used.add(found.source);
  // Problems first: they are what the question is usually about.
  const rank = (item: StatusItem) => (item.tone === 'bad' ? 0 : item.tone === 'warn' ? 1 : 2);
  return found.items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i)
    .map((entry) => entry.item)
    .slice(0, MAX_STATUS_ITEMS);
}
