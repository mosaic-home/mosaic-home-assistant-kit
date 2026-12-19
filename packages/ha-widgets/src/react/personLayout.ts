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

export interface PeopleGrid {
  columns: number;
  /** Lines of people in each column. */
  lines: number;
  header: boolean;
  /** Whether a line is too narrow for its value beside the name. */
  brief: boolean;
}

const LINE = 36;

/**
 * Several people: the roomiest arrangement that shows all of them, or else the one that shows the most (its last
 * line is then a pile of the remaining faces).
 */
export function peopleGrid(count: number, widthDp: number, heightDp: number): PeopleGrid {
  const inner = heightDp - 24;
  const under = Math.max(0, Math.floor((inner - 44 + 2) / LINE));
  const full = Math.max(1, Math.floor((inner + 2) / LINE));
  const wide = widthDp >= 260 ? 2 : 1;
  const grid = (columns: number, lines: number, header: boolean): PeopleGrid => ({ columns, lines, header, brief: (widthDp - 24 - (columns - 1) * 12) / columns < 180 });
  if (count <= under) return grid(1, under, true);
  if (count <= wide * under) return grid(wide, under, true);
  if (count <= full) return grid(1, full, false);
  return grid(wide, full, false);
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
