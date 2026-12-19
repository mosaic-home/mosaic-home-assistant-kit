import { clip, humanise, isObj, type Obj } from './data.ts';
import { MAX_FACTS, type Fact } from './model.ts';

/** Bookkeeping that tools add around their answer, never worth showing. */
const SKIP_KEY = /^(ok|success|changed|error|errors|summary|message|status_code|code|type|kind|version|cached|took|ms)$|(^id$|Id$|_id$|uuid|url|href|link|image|token|icon|hash)/i;
const ENVELOPE_KEYS = ['data', 'result', 'results', 'response', 'payload'];
/** Objects with more fields than this are records, not a few facts. */
const MAX_FIELDS = 12;

function value(raw: unknown): string | null {
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(Number(raw.toFixed(2)));
  if (typeof raw === 'string' && raw.trim() && raw.length <= 80 && !raw.includes('\n')) return raw.trim();
  return null;
}

/** The object a tool's answer is in: the result itself, or what an `{ ok, data }` envelope holds. */
function body(data: unknown): Obj | null {
  if (!isObj(data)) return null;
  for (const key of ENVELOPE_KEYS) if (isObj(data[key])) return data[key];
  return data;
}

/**
 * A few plain values from one tool ("ad blocking: on, blocked today: 19 %"). Strict on purpose:
 * two to eight short values, nothing nested, and only when no other card came from the reply.
 */
export function findFacts(data: unknown): Fact[] {
  const record = body(data);
  if (!record) return [];
  const entries = Object.entries(record);
  if (entries.length > MAX_FIELDS) return [];
  const facts: Fact[] = [];
  for (const [key, raw] of entries) {
    if (SKIP_KEY.test(key)) continue;
    // A nested object or list means this is not a simple answer.
    if (typeof raw === 'object' && raw !== null) return [];
    const shown = value(raw);
    if (shown !== null) facts.push({ label: clip(humanise(key), 40), value: shown });
  }
  return facts.length >= 2 ? facts.slice(0, MAX_FACTS) : [];
}
