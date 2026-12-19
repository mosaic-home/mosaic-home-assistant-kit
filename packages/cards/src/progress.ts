import { bestList, firstNumber, firstText, isObj, type Obj } from './data.ts';
import { MAX_PROGRESS_ITEMS, type ProgressItem } from './model.ts';

const PERCENT_KEYS = ['progress', 'percent', 'percentage', 'pct', 'percentDone', 'percent_done', 'completion', 'complete', 'done'];
const NAME_KEYS = ['name', 'title', 'label', 'file', 'filename', 'job', 'task', 'item', 'what'];
const STATUS_KEYS = ['status', 'state', 'phase', 'stage'];
const DETAIL_KEYS = ['eta', 'remaining', 'timeLeft', 'time_left', 'timeRemaining', 'left', 'speed', 'rate', 'size'];

function percentOf(record: Obj): number | null {
  for (const key of PERCENT_KEYS) {
    const value = firstNumber(record, [key]);
    if (value === null) continue;
    // A fraction rather than a percentage.
    const percent = value > 0 && value < 1 ? value * 100 : value;
    if (percent >= 0 && percent <= 100) return Math.round(percent * 10) / 10;
  }
  return null;
}

function toProgressItem(value: unknown, fallbackName: string | null): ProgressItem | null {
  if (!isObj(value)) return null;
  const percent = percentOf(value);
  if (percent === null) return null;
  const status = firstText(value, STATUS_KEYS, 40);
  const name = firstText(value, NAME_KEYS, 120) ?? fallbackName;
  // A bare number with nothing to say what it is about is not worth a card.
  if (!name && !status) return null;
  return { name: name ?? status!, percent, status: name ? status : null, detail: firstText(value, DETAIL_KEYS, 60) };
}

/** Things under way: a list of them, or a single one (a print job, a backup). */
export function findProgress(data: unknown, used: Set<unknown> = new Set()): ProgressItem[] {
  const list = bestList(data, (entry) => toProgressItem(entry, null), 1, used);
  if (list) {
    used.add(list.source);
    return list.items.slice(0, MAX_PROGRESS_ITEMS);
  }
  let single: ProgressItem | null = null;
  const visit = (value: unknown, depth: number, key: string) => {
    if (single || depth > 5 || !isObj(value)) return;
    single = toProgressItem(value, key && !/^(data|result|status)$/i.test(key) ? key : null);
    if (!single) for (const [k, entry] of Object.entries(value)) visit(entry, depth + 1, k);
  };
  visit(data, 0, '');
  return single ? [single] : [];
}
