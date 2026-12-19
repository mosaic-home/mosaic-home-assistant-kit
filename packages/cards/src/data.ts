/** Reading tool results whose shape is not known in advance. */

export type Obj = Record<string, unknown>;

export function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The first of `keys` that holds text (or a number), tidied and clipped. */
export function firstText(record: Obj, keys: string[], max: number): string | null {
  for (const key of keys) {
    let value = record[key];
    // `source: { name }`, `image: { url }` and the like.
    if (isObj(value)) value = value.name ?? value.title ?? value.url ?? value.href;
    if (typeof value === 'string' && value.trim()) return clip(value.trim().replace(/\s+/g, ' '), max);
    if (typeof value === 'number' && key !== 'name' && key !== 'title') return String(value);
  }
  return null;
}

/** The first of `keys` that holds a number, or text that is one. */
export function firstNumber(record: Obj, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  }
  return null;
}

export function webUrl(value: string | null): string | null {
  return value && /^https?:\/\/\S+$/i.test(value) && value.length <= 1000 ? value : null;
}

/** A picture: a web address, or a path on the person's own Home Assistant. */
export function imageUrl(value: string | null): string | null {
  if (!value) return null;
  if (/^\/api\/\S+$/.test(value)) return value;
  return webUrl(value);
}

/** Every string in the data, up to a limit. */
export function strings(value: unknown, out: string[], depth = 0): void {
  if (out.length >= 4000 || depth > 8) return;
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const entry of value) strings(entry, out, depth + 1);
  else if (isObj(value)) for (const entry of Object.values(value)) strings(entry, out, depth + 1);
}

/** A list found in the data, with the key it was under and the object that held it. */
export interface FoundList<T> {
  items: T[];
  source: unknown[];
  key: string;
  parent: Obj | null;
}

/**
 * The longest list in the data whose entries mostly turn into items (at least `min`, and at least
 * half of the list). Lists in `used` were already taken by another card.
 */
export function bestList<T>(
  data: unknown,
  toItem: (entry: unknown) => T | null,
  min: number,
  used: Set<unknown>,
): FoundList<T> | null {
  let best: FoundList<T> | null = null;
  const visit = (value: unknown, depth: number, key: string, parent: Obj | null) => {
    if (depth > 6) return;
    if (Array.isArray(value)) {
      if (!used.has(value)) {
        const items = value.slice(0, 200).map(toItem).filter((item): item is T => item !== null);
        if (items.length >= min && items.length * 2 >= Math.min(value.length, 200) && items.length > (best?.items.length ?? 0)) {
          best = { items, source: value, key, parent };
        }
      }
      for (const entry of value.slice(0, 50)) visit(entry, depth + 1, key, parent);
      return;
    }
    if (isObj(value)) for (const [k, entry] of Object.entries(value)) visit(entry, depth + 1, k, value);
  };
  visit(data, 0, '', null);
  return best;
}

/** "rainChance", "blocked_today" → "Rain chance", "Blocked today". */
export function humanise(key: string): string {
  const words = key
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Epoch ms from an ISO time or an epoch in seconds or milliseconds; null otherwise. */
export function parseTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Seconds until the year 5138, milliseconds after.
    if (value > 1e8 && value < 1e11) return Math.round(value * 1000);
    if (value >= 1e11 && value < 1e14) return Math.round(value);
    return null;
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) {
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
  }
  return null;
}
