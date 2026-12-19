import { firstNumber, firstText, isObj } from './data.ts';
import { MAX_READINGS, type ForecastCard, type Reading } from './model.ts';

export const TIME_KEYS = ['datetime', 'date', 'time', 'day', 'hour', 'dt', 'start', 'when', 'at', 'departure', 'departs', 'scheduled', 'due', 'expected'];
export const TEMP_KEYS = ['temperature', 'temp', 'max', 'high', 'temp_max', 'tempMax', 'maxTemp', 'temperature_max', 'temperatureMax'];
const LOW_KEYS = ['templow', 'min', 'low', 'temp_min', 'tempMin', 'minTemp', 'temperature_min', 'temperatureMin'];
export const CONDITION_KEYS = ['condition', 'conditions', 'weather', 'summary', 'description', 'icon'];
const RAIN_KEYS = ['precipitation_probability', 'rainChance', 'rain_chance', 'chanceOfRain', 'precipProbability', 'pop'];

function toReading(value: unknown, needsTime: boolean): Reading | null {
  if (!isObj(value)) return null;
  const temp = firstNumber(value, TEMP_KEYS);
  if (temp === null) return null;
  const label = firstText(value, TIME_KEYS, 40) ?? '';
  if (needsTime && !label) return null;
  let rain = firstNumber(value, RAIN_KEYS);
  // A probability between 0 and 1 rather than a percentage.
  if (rain !== null && rain > 0 && rain < 1) rain = Math.round(rain * 100);
  return { label, condition: firstText(value, CONDITION_KEYS, 40), temp, low: firstNumber(value, LOW_KEYS), rain };
}

/**
 * Hour-by-hour and day-by-day readings, and the current conditions, wherever they are in the data.
 * A list counts as weather when its readings have words for the weather or a low; a bare series of
 * temperatures is a history.
 */
export function findForecast(data: unknown, used: Set<unknown> = new Set()): ForecastCard | null {
  let hours: { list: Reading[]; source: unknown[] } | null = null;
  let days: { list: Reading[]; source: unknown[] } | null = null;
  let now: Reading | null = null;
  const visit = (value: unknown, depth: number, key: string) => {
    if (depth > 6) return;
    if (Array.isArray(value)) {
      if (used.has(value)) return;
      const list = value.map((entry) => toReading(entry, true)).filter((r): r is Reading => r !== null);
      if (list.length < 2 || list.length * 2 < value.length) return;
      if (list.some((r) => r.low !== null)) {
        if (list.length > (days?.list.length ?? 0)) days = { list, source: value };
      } else if (list.filter((r) => r.condition).length * 2 >= list.length && list.length > (hours?.list.length ?? 0)) {
        hours = { list, source: value };
      }
      return;
    }
    if (!isObj(value)) return;
    const reading = toReading(value, false);
    // Current conditions: a temperature with words for the weather, outside any list.
    if (reading && reading.condition && !now && (!reading.label || /^(now|current|currently)$/i.test(key))) {
      now = { ...reading, label: '' };
    }
    for (const [k, entry] of Object.entries(value)) visit(entry, depth + 1, k);
  };
  visit(data, 0, '');
  const h = hours as { list: Reading[]; source: unknown[] } | null;
  const d = days as { list: Reading[]; source: unknown[] } | null;
  if (!h && !d && !now) return null;
  if (h) used.add(h.source);
  if (d) used.add(d.source);
  return { kind: 'forecast', now, hours: (h?.list ?? []).slice(0, MAX_READINGS), days: (d?.list ?? []).slice(0, MAX_READINGS) };
}

export const readingCount = (card: ForecastCard) => card.hours.length + card.days.length + (card.now ? 1 : 0);
