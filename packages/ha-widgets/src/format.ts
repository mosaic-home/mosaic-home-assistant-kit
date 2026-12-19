/**
 * Numbers, times and durations as text. Runs in an app and in Android's JavaScript engine, where Intl
 * may be missing: every helper falls back to plain formatting.
 */

export function numberText(value: number, locale: string, maxDecimals = 1): string {
  if (!Number.isFinite(value)) return '–';
  const rounded = Number(value.toFixed(maxDecimals));
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: maxDecimals }).format(rounded);
  } catch {
    return String(rounded);
  }
}

/** A number from a state or attribute, or null ("unknown", "", missing). */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Decimals that suit a value: none for big numbers, one for small. */
export function decimalsFor(value: number, precision?: unknown): number {
  if (typeof precision === 'number' && precision >= 0 && precision <= 4) return precision;
  const abs = Math.abs(value);
  if (abs >= 100 || Number.isInteger(value)) return 0;
  if (abs >= 10) return 1;
  return 2;
}

export function temperatureText(value: number | null, unit: string, locale: string): string {
  if (value === null) return '–';
  return `${numberText(value, locale, 1)}${unit.startsWith('°') ? '°' : ` ${unit}`}`;
}

export function percentText(fraction: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(fraction);
  } catch {
    return `${Math.round(fraction * 100)}%`;
  }
}

/** "1:05:30" or "4:09". */
export function durationText(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** "0:05:30" (Home Assistant's timer format) as seconds. */
export function parseDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const parts = value.split(':').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function agoText(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** "in 5 min", "in 3 h", "tomorrow", for times ahead. */
export function inText(at: number, now: number): string {
  const minutes = Math.round((at - now) / 60_000);
  if (minutes <= 0) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

export function timeText(at: number, locale: string): string {
  const date = new Date(at);
  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon", or "Today" for today's date. */
export function dayText(at: number, now: number, locale: string): string {
  const date = new Date(at);
  if (date.toDateString() === new Date(now).toDateString()) return 'Today';
  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
  } catch {
    return WEEKDAYS[date.getDay()]!;
  }
}

/**
 * Since when, always as a clock time, never "1 hour ago": "since 18:42" today, "since Tue 18:42" within the last
 * six days, "since 3 Dec" before that.
 */
export function clockSinceText(at: number, now: number, locale: string): string {
  const date = new Date(at);
  if (date.toDateString() === new Date(now).toDateString()) return `since ${timeText(at, locale)}`;
  if (now - at < 6 * 86_400_000) return `since ${dayText(at, now, locale)} ${timeText(at, locale)}`;
  try {
    return `since ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date)}`;
  } catch {
    return `since ${date.getDate()}.${date.getMonth() + 1}.`;
  }
}

/** "Mon 14:00", "Today 09:30", for an event's start. */
export function whenText(at: number, now: number, locale: string, allDay: boolean): string {
  const day = dayText(at, now, locale);
  return allDay ? day : `${day} ${timeText(at, locale)}`;
}

/** "2026-10-25T08:30:00+00:00" or "2026-10-25" as epoch ms (0 when unreadable). */
export function parseTime(value: unknown): number {
  if (typeof value !== 'string' || value === '') return 0;
  // A bare date is a local day, not midnight UTC.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])).getTime();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** "heat_cool" → "Heat/cool", "not_home" → "Not home". */
export function words(value: string): string {
  const text = value.replace(/_cool$/, '/cool').replace(/_/g, ' ').trim();
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}
