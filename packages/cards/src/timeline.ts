import { bestList, clip, firstNumber, firstText, isObj, type Obj } from './data.ts';
import { URL_KEYS } from './links.ts';
import { MAX_TIMELINE_ITEMS, type TimelineItem } from './model.ts';
import { toneOf } from './status.ts';
import { TEMP_KEYS, TIME_KEYS } from './weather.ts';

const EVENT_KEYS = ['title', 'summary', 'name', 'destination', 'message', 'text', 'label', 'event', 'subject', 'what'];
/** Short codes that mean nothing without their label ("4" is a platform). */
const LABELLED_KEYS: [string, string][] = [
  ['platform', 'Platform'],
  ['stand', 'Stand'],
  ['stop', 'Stop'],
  ['gate', 'Gate'],
  ['track', 'Track'],
  ['bay', 'Bay'],
];
const DETAIL_KEYS = ['line', 'operator', 'route', 'location', 'area', 'where', 'calendar', 'description'];
const STATUS_KEYS = ['status', 'state'];
const EXPECTED_KEYS = ['expected', 'estimated', 'eta', 'expectedTime', 'expected_time', 'actual', 'realtime'];
const CANCELLED_KEYS = ['cancelled', 'canceled', 'isCancelled', 'is_cancelled'];
const REASON_KEYS = ['reason', 'cancelReason', 'delayReason', 'cause'];
const DELAY_KEYS = ['delay', 'delayMinutes', 'delay_minutes', 'minutesLate', 'lateBy'];

/** Whose list it is: the station, stop or calendar the entries belong to. */
const OWNER_KEYS = ['station', 'stop', 'from', 'origin', 'calendar', 'location'];
const TO_KEYS = ['to', 'destination'];
const NOTICE_KEYS = ['messages', 'notices', 'alerts', 'disruption', 'disruptions', 'warnings'];

const CLOCK = /^(\d{1,2}):(\d{2})$/;

/** Minutes from one "HH:MM" to another, across midnight; null unless both are clock times. */
function minutesLate(scheduled: string, expected: string): number | null {
  const a = CLOCK.exec(scheduled);
  const b = CLOCK.exec(expected);
  if (!a || !b) return null;
  let diff = Number(b[1]) * 60 + Number(b[2]) - (Number(a[1]) * 60 + Number(a[2]));
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return diff;
}

function detailOf(value: Obj, title: string): string | null {
  const parts: string[] = [];
  for (const [key, label] of LABELLED_KEYS) {
    const text = firstText(value, [key], 40);
    // A code gets its label; a name ("Platform 4", "Riverside Road") is already readable.
    if (text) parts.push(/^[\w-]{1,4}$/.test(text) ? `${label} ${text}` : text);
  }
  const extra = firstText(value, DETAIL_KEYS, 80);
  if (extra && extra !== title) parts.push(extra);
  const reason = firstText(value, REASON_KEYS, 120);
  if (reason) parts.push(reason);
  return parts.length ? clip(parts.join(' · '), 160) : null;
}

/** Whether it is on time, late or cancelled, from whichever of those the entry has. */
function statusOf(value: Obj, time: string): Partial<Pick<TimelineItem, 'status' | 'tone' | 'expected'>> {
  if (CANCELLED_KEYS.some((key) => value[key] === true)) return { status: 'Cancelled', tone: 'bad', expected: null };
  const expected = firstText(value, EXPECTED_KEYS, 40);
  if (expected && expected !== time) {
    const late = minutesLate(time, expected);
    if (late !== null) {
      if (late <= 0) return { status: 'On time', tone: 'good', expected: null };
      return { status: `+${late} min`, tone: late >= 15 ? 'bad' : 'warn', expected };
    }
    // Words: "On time", "Delayed", "Cancelled".
    if (expected.length <= 30) return { status: expected, tone: toneOf(expected), expected: null };
  }
  const delay = firstNumber(value, DELAY_KEYS);
  if (delay !== null) return delay > 0 ? { status: `+${Math.round(delay)} min`, tone: delay >= 15 ? 'bad' : 'warn', expected: null } : { status: 'On time', tone: 'good', expected: null };
  const status = firstText(value, STATUS_KEYS, 30);
  if (status) return { status, tone: toneOf(status), expected: null };
  return {};
}

function toTimelineItem(value: unknown): TimelineItem | null {
  if (!isObj(value)) return null;
  // Weather readings and links have cards of their own.
  if (firstNumber(value, TEMP_KEYS) !== null || firstText(value, URL_KEYS, 1000)) return null;
  const time = firstText(value, TIME_KEYS, 40);
  const title = firstText(value, EVENT_KEYS, 160);
  if (!time || !title || time === title) return null;
  const extras = statusOf(value, time);
  return {
    time,
    title,
    detail: detailOf(value, title),
    ...Object.fromEntries(Object.entries(extras).filter(([, v]) => v !== null && v !== undefined)),
  };
}

function noticeOf(parent: Obj | null): string | null {
  if (!parent) return null;
  for (const key of NOTICE_KEYS) {
    const value = parent[key];
    const first = Array.isArray(value) ? value[0] : value;
    const text = typeof first === 'string' ? first : isObj(first) ? firstText(first, ['message', 'text', 'description', 'reason', 'title'], 400) : null;
    if (text?.trim()) return clip(text.trim().replace(/\s+/g, ' '), 400);
  }
  return null;
}

function titleOf(parent: Obj | null): string | null {
  if (!parent) return null;
  const owner = firstText(parent, OWNER_KEYS, 60);
  if (!owner) return null;
  const to = firstText(parent, TO_KEYS, 60);
  return to && to !== owner ? `${owner} to ${to}` : owner;
}

export interface FoundTimeline {
  items: TimelineItem[];
  title: string | null;
  notice: string | null;
}

/** The longest list in the data whose entries each have a time and something that happens then. */
export function findTimeline(data: unknown, used: Set<unknown> = new Set()): TimelineItem[] {
  return findTimelineCard(data, used)?.items ?? [];
}

/** The same, with whose list it is and a message about all of it, when the data says. */
export function findTimelineCard(data: unknown, used: Set<unknown> = new Set()): FoundTimeline | null {
  const found = bestList(data, toTimelineItem, 2, used);
  if (!found) return null;
  used.add(found.source);
  return { items: found.items.slice(0, MAX_TIMELINE_ITEMS), title: titleOf(found.parent), notice: noticeOf(found.parent) };
}
