import { bestList, firstText, isObj, type Obj } from './data.ts';
import { MAX_CHECKLIST_ITEMS, type ChecklistItem } from './model.ts';

const NAME_KEYS = ['summary', 'name', 'item', 'text', 'title', 'label'];
const DONE_KEYS = ['done', 'completed', 'complete', 'checked', 'ticked'];
/** Home Assistant's to-do item states. */
const STATUS = { needs_action: false, completed: true } as const;
/** Lists of plain names count only under a key that says they are a list to tick off. */
const LIST_KEY = /^(items|list|todo|todos|to_do|tasks|shopping|shopping_list|entries)$/i;
const MAX_NAME = 40;
/** A list split by state: the names still to do, and the ones done (`{ open: [...], done: [...] }`). */
const OPEN_KEY = /^(open|pending|remaining|todo|to_do|needs_action|unchecked)$/i;
const CLOSED_KEY = /^(done|completed|complete|checked|ticked|bought)$/i;
/** What the list is called, beside its items. */
const TITLE_KEYS = ['list', 'name', 'title', 'list_name'];

const shortNames = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_CHECKLIST_ITEMS && value.every((v) => typeof v === 'string' && v.trim() && v.trim().length <= MAX_NAME);

/** The list's own name in the object holding its items, when it has one. */
function titleOf(holder: Obj): string | null {
  for (const key of TITLE_KEYS) {
    const value = holder[key];
    if (typeof value === 'string' && value.trim() && value.trim().length <= 60) return value.trim();
  }
  return null;
}

/** A to-do item: a name with HA's `status`, or with a yes/no "done" field. */
function toItem(value: unknown): ChecklistItem | null {
  if (!isObj(value)) return null;
  const name = firstText(value, NAME_KEYS, 120);
  if (!name) return null;
  const status = value.status;
  if (typeof status === 'string' && status in STATUS) return { name, done: STATUS[status as keyof typeof STATUS] };
  for (const key of DONE_KEYS) {
    const done = value[key];
    if (typeof done === 'boolean') return { name, done };
  }
  return null;
}

/** To-do items: entries with a name and HA's status (or a done flag). */
export function findChecklist(data: unknown, used: Set<unknown> = new Set()): ChecklistItem[] {
  const found = bestList(data, toItem, 1, used);
  if (!found) return [];
  used.add(found.source);
  return found.items.slice(0, MAX_CHECKLIST_ITEMS);
}

/**
 * Plain names under a list-like key (`items: ['Milk', 'Bread']`): only short names, at most
 * MAX_CHECKLIST_ITEMS of them. Read only when nothing else in the reply matched.
 */
export function findPlainChecklist(data: unknown, used: Set<unknown> = new Set()): { items: ChecklistItem[]; title: string | null } {
  let best: { items: ChecklistItem[]; title: string | null; sources: unknown[] } | null = null;
  const offer = (items: ChecklistItem[], title: string | null, sources: unknown[]) => {
    if (items.length && items.length <= MAX_CHECKLIST_ITEMS && (!best || items.length > best.items.length)) best = { items, title, sources };
  };
  const visit = (value: unknown, depth: number) => {
    if (depth > 5 || !isObj(value)) return;
    const holder = value as Obj;
    // A list split by state: open names and done names side by side.
    const entries = Object.entries(holder);
    const open = entries.filter(([key, entry]) => OPEN_KEY.test(key) && shortNames(entry) && !used.has(entry));
    const closed = entries.filter(([key, entry]) => CLOSED_KEY.test(key) && shortNames(entry) && !used.has(entry));
    if (open.length === 1 && closed.length <= 1) {
      const todo = (open[0]![1] as string[]).map((v) => ({ name: v.trim(), done: false }));
      const done = closed.length ? (closed[0]![1] as string[]).map((v) => ({ name: v.trim(), done: true })) : [];
      offer([...todo, ...done], titleOf(holder), [open[0]![1], ...(closed.length ? [closed[0]![1]] : [])]);
    }
    for (const [key, entry] of entries) {
      if (Array.isArray(entry)) {
        if (used.has(entry) || !LIST_KEY.test(key) || !entry.length || !shortNames(entry)) continue;
        offer(entry.map((v) => ({ name: v.trim(), done: false })), titleOf(holder), [entry]);
      } else {
        visit(entry, depth + 1);
      }
    }
  };
  visit(data, 0);
  const found = best as { items: ChecklistItem[]; title: string | null; sources: unknown[] } | null;
  if (!found) return { items: [], title: null };
  for (const source of found.sources) used.add(source);
  return { items: found.items, title: found.title };
}
