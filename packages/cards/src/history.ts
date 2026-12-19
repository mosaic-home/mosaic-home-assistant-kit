import { firstNumber, firstText, isObj, parseTime, type Obj } from './data.ts';
import { MAX_SERIES, MAX_SERIES_POINTS, type Series } from './model.ts';
import { CONDITION_KEYS } from './weather.ts';

const TIME_KEYS = ['time', 'timestamp', 'ts', 't', 'x', 'datetime', 'date', 'when', 'at', 'start', 'last_changed', 'last_updated', 'lu', 'lc'];
const VALUE_KEYS = ['value', 'state', 's', 'mean', 'avg', 'average', 'reading', 'level', 'y', 'v', 'val', 'temperature', 'power', 'energy'];
const NAME_KEYS = ['name', 'friendly_name', 'label', 'title', 'entity_id', 'entity', 'sensor'];
const UNIT_KEYS = ['unit', 'unit_of_measurement', 'units', 'uom'];
/** The window a history covers, as the tool states it beside the values. */
const START_KEYS = ['start', 'start_time', 'startTime', 'from', 'since', 'period_start'];
const END_KEYS = ['end', 'end_time', 'endTime', 'to', 'until', 'period_end'];
const HOURS_KEYS = ['hours', 'period_hours', 'window_hours'];
/** Keys under which even one or two timed values are a history (HA stores only changes). */
const HISTORY_KEY = /^(history|series|states|points|readings|changes)$|^[a-z_]+\.[a-z0-9_]+$/i;
/** Keys of Home Assistant's own state records. */
const STATE_RECORD_KEYS = ['last_changed', 'last_updated', 'lc', 'lu'];
/** A history needs this many values to stand on its own, without saying it is one. */
const MIN_POINTS = 4;

function toPoint(entry: unknown): [number, number] | null {
  if (Array.isArray(entry) && entry.length === 2) {
    const time = parseTime(entry[0]);
    const value = typeof entry[1] === 'number' && Number.isFinite(entry[1]) ? entry[1] : null;
    return time !== null && value !== null ? [time, value] : null;
  }
  if (!isObj(entry)) return null;
  // Weather readings belong to the forecast.
  if (firstText(entry, CONDITION_KEYS, 40)) return null;
  let time: number | null = null;
  for (const key of TIME_KEYS) {
    time = parseTime(entry[key]);
    if (time !== null) break;
  }
  const value = firstNumber(entry, VALUE_KEYS);
  return time !== null && value !== null ? [time, value] : null;
}

/** At most `max` points, keeping the first and last and spreading the rest evenly. */
function thin(points: [number, number][], max: number): [number, number][] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]!);
}

const round = (value: number) => Number(value.toPrecision(4));

/** The window the values cover, from the objects that hold them (nearest first). */
function windowOf(holders: Obj[], now: number): { start: number | null; end: number } {
  let start: number | null = null;
  let end: number | null = null;
  let hours: number | null = null;
  for (const holder of holders) {
    for (const key of START_KEYS) start ??= parseTime(holder[key]);
    for (const key of END_KEYS) end ??= parseTime(holder[key]);
    hours ??= firstNumber(holder, HOURS_KEYS);
  }
  const until = end ?? now;
  if (start === null && hours !== null && hours > 0 && hours <= 24 * 366) start = until - hours * 3_600_000;
  return { start, end: until };
}

/**
 * A steady value: HA keeps only changes, so a sensor that held still returns one to three records.
 * Drawn as a flat line across the window (the stated one, or up to now).
 */
function steady(points: [number, number][], holders: Obj[], now: number): [number, number][] | null {
  const { start, end } = windowOf(holders, now);
  const out = [...points];
  if (start !== null && start < out[0]![0]) out.unshift([start, out[0]![1]]);
  if (end > out[out.length - 1]![0]) out.push([end, out[out.length - 1]![1]]);
  return out.length >= 2 && out[out.length - 1]![0] > out[0]![0] ? out : null;
}

/**
 * Values over time: lists of at least four timed numbers ("how warm was it overnight", power use),
 * or one to three under a key that says they are a history (a steady sensor), drawn flat across the
 * window. Each list is a series, named by what holds it (an entity id key, a `name` beside it).
 */
export function findHistory(data: unknown, used: Set<unknown> = new Set(), now: number = Date.now()): Series[] {
  const found: { series: Series; source: unknown[] }[] = [];
  const visit = (value: unknown, depth: number, key: string, parent: Obj | null, holders: Obj[]) => {
    if (depth > 6) return;
    if (Array.isArray(value)) {
      if (used.has(value)) return;
      let points = value.map(toPoint).filter((p): p is [number, number] => p !== null);
      const enough = points.length >= MIN_POINTS && points.length * 2 >= value.length;
      const stated =
        points.length >= 1 &&
        points.length < MIN_POINTS &&
        points.length === value.length &&
        (HISTORY_KEY.test(key) || value.some((v) => isObj(v) && STATE_RECORD_KEYS.some((k) => k in v)));
      if (stated) {
        points.sort((a, b) => a[0] - b[0]);
        points = steady(points, holders, now) ?? [];
      }
      if (enough || (stated && points.length >= 2)) {
        points.sort((a, b) => a[0] - b[0]);
        const name =
          (parent && firstText(parent, NAME_KEYS, 80)) ?? (key && !/^(data|result|points|values|history|series)$/i.test(key) ? key : null);
        const unit = parent ? firstText(parent, UNIT_KEYS, 16) : null;
        found.push({ series: { name, unit, points: thin(points, MAX_SERIES_POINTS).map(([t, v]) => [t, round(v)]) }, source: value });
        return;
      }
      for (const entry of value.slice(0, 50)) visit(entry, depth + 1, key, isObj(entry) ? entry : parent, isObj(entry) ? [entry, ...holders] : holders);
      return;
    }
    if (isObj(value)) for (const [k, entry] of Object.entries(value)) visit(entry, depth + 1, k, value, [value, ...holders]);
  };
  visit(data, 0, '', null, []);
  const kept = found.sort((a, b) => b.series.points.length - a.series.points.length).slice(0, MAX_SERIES);
  for (const f of kept) used.add(f.source);
  return kept.map((f) => f.series);
}
