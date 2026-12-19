/**
 * How the Location widget uses the size it has, in dp. `PersonLayout.java` holds the same rules for the home
 * screen: change both together.
 */

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** The parts of a round face `size` wide: its ring, the gap inside it, the initials' size and the corner mark. */
export function faceGeometry(size: number): { ring: number; gap: number; text: number; badge: number } {
  const ring = clamp(size * 0.045, 1.5, 3.5);
  return { ring, gap: clamp(size * 0.04, 1, 3), text: size * 0.34, badge: Math.max(14, size * 0.32) };
}

export interface PersonLayout {
  /** `header`: a small face beside the name; `side`: a large one beside all the text; `stack`: a large one above it. */
  kind: 'header' | 'side' | 'stack';
  face: number;
  /** The big text's size. */
  value: number;
}

/** One person, in a widget of two rows or more. The big text shrinks to fit a long place name. */
export function personLayout(widthDp: number, heightDp: number, value: string, unit: string): PersonLayout {
  const inner = widthDp - 24;
  const kind = widthDp >= 200 && widthDp > heightDp * 1.15 ? 'side' : heightDp >= 190 ? 'stack' : 'header';
  const face = kind === 'side' ? clamp(Math.min(heightDp - 32, inner * 0.36), 56, 128) : kind === 'stack' ? clamp(Math.min(heightDp - 124, widthDp * 0.62), 56, 140) : 44;
  const room = (kind === 'side' ? inner - face - 14 : inner) - (unit ? 4 + unit.length * 9 : 0);
  return { kind, face: Math.round(face), value: Math.round(clamp(room / (0.6 * Math.max(1, value.length)), 16, kind === 'header' ? 30 : 36)) };
}

/**
 * How much of a person a line shows: `full` the name, the detail under it and the chip (or value) at the end;
 * `named` the name with the chip and the detail under it; `brief` the face and the chip only (or, without chips,
 * the name and a few words); `stack` the face with the chip under it, for many people on a low widget.
 */
export type PeopleLevel = 'full' | 'named' | 'brief' | 'stack';

export interface PeopleGrid {
  columns: number;
  /** Lines of people in each column. */
  lines: number;
  header: boolean;
  /** Whether a line is too narrow for its value beside the name. */
  brief: boolean;
  level: PeopleLevel;
}

const LINE = 36;
/** A face with its chip under it: 30 dp, 2 dp, an 18 dp chip, and the gap to the next line. */
export const STACK_LINE = 52;
/** The narrowest column for each level of a line with a chip. */
export const CHIP_COLUMN = { full: 172, named: 116, brief: 96, stack: 50 } as const;
const RANK: Record<PeopleLevel, number> = { stack: 0, brief: 1, named: 2, full: 3 };
const MAX_COLUMNS = 6;

/** Whether score `a` beats `b`, comparing in order. */
function better(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

/**
 * Several people: the roomiest arrangement that shows all of them, or else the one that shows the most (its last
 * line is then a pile of the remaining faces). Lines with chips (`chips`) may take up to six columns, each showing
 * as much of a person as its width allows, down to a face with its chip under it.
 */
export function peopleGrid(count: number, widthDp: number, heightDp: number, chips = false): PeopleGrid {
  const inner = heightDp - 24;
  const linesOf = (line: number, header: boolean) => Math.max(0, Math.floor((inner - (header ? 44 : 0) + 2) / line));
  const under = Math.max(0, linesOf(LINE, true));
  const full = Math.max(1, linesOf(LINE, false));
  const column = (columns: number) => (widthDp - 24 - (columns - 1) * 12) / columns;
  if (chips) {
    let best: PeopleGrid | null = null;
    let bestScore: number[] = [];
    for (let columns = 1; columns <= MAX_COLUMNS; columns++) {
      const width = column(columns);
      if (width < CHIP_COLUMN.stack) break;
      const side: PeopleLevel | null = width >= CHIP_COLUMN.full ? 'full' : width >= CHIP_COLUMN.named ? 'named' : width >= CHIP_COLUMN.brief ? 'brief' : null;
      for (const level of side ? [side, 'stack' as const] : ['stack' as const]) {
        for (const header of [true, false]) {
          const lines = linesOf(level === 'stack' ? STACK_LINE : LINE, header);
          if (lines < 1) continue;
          const cells = columns * lines;
          const all = cells >= count;
          // Everyone first, then the most of each person, then the header, then the fewest columns.
          const score = [all ? 1 : 0, all ? 0 : cells, RANK[level], header ? 1 : 0, -columns];
          if (!best || better(score, bestScore)) {
            best = { columns, lines, header, brief: level === 'brief' || level === 'stack', level };
            bestScore = score;
          }
        }
      }
    }
    if (best) return best;
  }
  const wide = widthDp >= 260 ? 2 : 1;
  const grid = (columns: number, lines: number, header: boolean): PeopleGrid => {
    const brief = column(columns) < 180;
    return { columns, lines, header, brief, level: brief ? 'brief' : 'full' };
  };
  if (count <= under) return grid(1, under, true);
  if (count <= wide * under) return grid(wide, under, true);
  if (count <= full) return grid(1, full, false);
  return grid(wide, full, false);
}

/** Line heights a line with a chip may grow to, and the face drawn on each. */
const SPACING = [
  { line: 56, face: 42 },
  { line: 48, face: 34 },
  { line: 42, face: 32 },
] as const;

/**
 * How tall each line of `grid` is and how big its faces are: lines with chips grow (and their faces with them) to
 * use a tall widget's height rather than leave it empty; what is still left over is shared above and below.
 */
export function peopleSpacing(grid: PeopleGrid, count: number, heightDp: number, chips: boolean): { line: number; face: number } {
  if (!chips || grid.level === 'stack') return { line: grid.level === 'stack' ? STACK_LINE : LINE, face: 30 };
  const used = Math.ceil(Math.min(count, grid.columns * grid.lines) / grid.columns);
  const room = heightDp - 24 - (grid.header ? 44 : 0) + 2;
  for (const step of SPACING) if (step.line * used <= room) return step;
  return { line: LINE, face: 30 };
}

/** A rough width in dp of `text` at `size` (sans-serif, mixed case): enough to choose what fits, not to draw. */
export function textWidth(text: string, size: number): number {
  return text.length * size * 0.53;
}

/** Spare room a detail must leave, since its width is only estimated (better left out than cut). */
const FIT_MARGIN = 6;

/** A chip's width in dp: its 11 dp text and 7 dp each side. */
export function chipWidth(label: string): number {
  return textWidth(label, 11) + 14;
}

/**
 * The text beside or under a chip, whole or not at all: the detail and since ("3.9 km · since 18:42"), else the
 * detail, else since, else nothing; never a cut word. `room` is the width left for it in dp, at 12 dp text.
 */
export function rowDetail(detail: string, since: string, room: number): string {
  const both = detail && since ? `${detail} · ${since}` : detail || since;
  for (const text of [both, detail, since]) if (text && textWidth(text, 12) + FIT_MARGIN <= room) return text;
  return '';
}

/**
 * Whether a `named` line is tall enough for the detail on a line of its own under the chip (the name, the chip,
 * then the detail), rather than squeezed beside the chip.
 */
export function detailUnder(level: PeopleLevel, line: number): boolean {
  return level === 'named' && line >= 56;
}

/** The room for a row's detail at `level` in a column `columnDp` wide, with a face `face` wide, this chip and line. */
export function detailRoom(level: PeopleLevel, columnDp: number, face: number, chip: string, line: number): number {
  const text = columnDp - face - 9;
  if (level === 'full') return text - (chip ? chipWidth(chip) + 8 : 0);
  if (level === 'named') return detailUnder(level, line) ? text : text - (chip ? chipWidth(chip) + 5 : 0);
  return 0;
}

/** The size of the one line under a face in a single cell: smaller for more than a word ("Near home"). */
export function smallText(reading: string): number {
  return reading.length > 7 ? 11 : 13;
}

/** A pile of at most `max` faces: how many are shown, and how many its last "+n" stands for. */
export function pileSize(count: number, max: number): { shown: number; more: number } {
  const shown = count <= max ? count : max - 1;
  return { shown, more: count - shown };
}
