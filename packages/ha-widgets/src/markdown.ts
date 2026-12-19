/**
 * Text for the Template widget: what Home Assistant rendered, turned into blocks of styled runs that both renderers
 * draw (React as HTML, Android as spans in one TextView). A small Markdown subset, the part that reads well on a
 * widget: headings, bold, italic, strike-through, inline code, links, lists, tables and rules. Every new line is
 * kept as a new line, as Home Assistant's own Markdown card does. With Markdown off, every line is plain text.
 */
import type { Run, TextBlock } from './view.ts';

/** The blocks of `text`. */
export function textBlocks(text: string, markdown: boolean): TextBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n');
  if (!markdown) return lines.map((line) => ({ kind: 'p', runs: line ? [{ text: line }] : [] }));
  const blocks: TextBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    // A table: a row of cells, then a separator row of dashes.
    if (isRow(line) && isSeparator(lines[i + 1] ?? '')) {
      const rows: Run[][][] = [cells(line).map(inline)];
      i += 2;
      while (i < lines.length && isRow(lines[i] ?? '')) rows.push(cells(lines[i++] ?? '').map(inline));
      i--;
      blocks.push({ kind: 'table', rows, header: true });
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'h', level: heading[1]!.length as 1 | 2 | 3, runs: inline(heading[2]!.replace(/\s+#+\s*$/, '')) });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: 'hr' });
      continue;
    }
    const item = /^(\s*)([-*+]|(\d{1,3})[.)])\s+(.*)$/.exec(line);
    if (item) {
      const depth = Math.min(3, Math.floor(item[1]!.replace(/\t/g, '  ').length / 2));
      blocks.push({ kind: 'li', depth, ...(item[3] ? { number: Number(item[3]) } : {}), runs: inline(item[4]!) });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      blocks.push({ kind: 'quote', runs: inline(quote[1]!) });
      continue;
    }
    blocks.push({ kind: 'p', runs: inline(line) });
  }
  return blocks;
}

const isRow = (line: string): boolean => /^\s*\|.*\|\s*$/.test(line) || (line.includes('|') && line.split('|').length >= 3);
const isSeparator = (line: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

function cells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

interface Style {
  b?: true;
  i?: true;
  s?: true;
  code?: true;
  link?: string;
}

/** Inline Markdown: **bold**, *italic* or _italic_, ~~strike~~, `code`, [text](url), backslash escapes. */
export function inline(text: string): Run[] {
  const runs: Run[] = [];
  const push = (t: string, style: Style): void => {
    if (!t) return;
    const last = runs[runs.length - 1];
    if (last && sameStyle(last, style)) last.text += t;
    else runs.push({ text: t, ...style });
  };
  const walk = (s: string, style: Style): void => {
    let plain = '';
    const flush = (): void => {
      push(plain, style);
      plain = '';
    };
    for (let i = 0; i < s.length; ) {
      const c = s[i]!;
      if (c === '\\' && i + 1 < s.length && /[\\`*_~[\]()#|>-]/.test(s[i + 1]!)) {
        plain += s[i + 1];
        i += 2;
        continue;
      }
      if (c === '`') {
        const end = s.indexOf('`', i + 1);
        if (end > i) {
          flush();
          push(s.slice(i + 1, end), { ...style, code: true });
          i = end + 1;
          continue;
        }
      }
      if (c === '[') {
        const m = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(s.slice(i));
        if (m) {
          flush();
          walk(m[1]!, { ...style, link: m[2]! });
          i += m[0].length;
          continue;
        }
      }
      const marker = s.startsWith('**', i) || s.startsWith('__', i) ? s.slice(i, i + 2) : s.startsWith('~~', i) ? '~~' : c === '*' || c === '_' ? c : null;
      if (marker) {
        const end = closing(s, marker, i + marker.length);
        if (end > 0) {
          flush();
          const inner = s.slice(i + marker.length, end);
          const next: Style = marker === '~~' ? { ...style, s: true } : marker.length === 2 ? { ...style, b: true } : { ...style, i: true };
          walk(inner, next);
          i = end + marker.length;
          continue;
        }
      }
      plain += c;
      i++;
    }
    flush();
  };
  walk(text, {});
  return runs;
}

/** Where `marker` closes, or -1: not right after the opening, not before a space, and a lone `_` only between words. */
function closing(s: string, marker: string, from: number): number {
  if (from >= s.length || /\s/.test(s[from]!)) return -1;
  if (marker === '_' && from - 2 >= 0 && /\w/.test(s[from - 2]!)) return -1;
  for (let j = from + 1; j <= s.length - marker.length; j++) {
    if (s[j - 1] === '\\') continue;
    if (!s.startsWith(marker, j)) continue;
    if (/\s/.test(s[j - 1]!)) continue;
    // A single * inside ** is not a close of the single one.
    if (marker.length === 1 && s[j + 1] === marker) {
      j++;
      continue;
    }
    if (marker === '_' && /\w/.test(s[j + 1] ?? '')) continue;
    return j;
  }
  return -1;
}

const sameStyle = (a: Run, b: Style): boolean => a.b === b.b && a.i === b.i && a.s === b.s && a.code === b.code && a.link === b.link;

/** The blocks as plain text (one line each), for sizes too small to style and for accessibility labels. */
export function plainText(blocks: readonly TextBlock[]): string {
  return blocks
    .map((b) => {
      switch (b.kind) {
        case 'hr':
          return '—';
        case 'table':
          return b.rows.map((r) => r.map((c) => c.map((x) => x.text).join('')).join('  ')).join('\n');
        case 'li':
          return `${'  '.repeat(b.depth)}${b.number !== undefined ? `${b.number}.` : '•'} ${b.runs.map((r) => r.text).join('')}`;
        default:
          return b.runs.map((r) => r.text).join('');
      }
    })
    .join('\n');
}
