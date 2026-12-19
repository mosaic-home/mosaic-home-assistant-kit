/**
 * How a widget uses the room it has, in dp: the size class, how large the big text is and how many buttons and
 * rows fit. The React renderer and the home screen's `Sizing.java` follow the same rules: change both together.
 */
import type { CellSize } from './types.ts';

/**
 * A size in cells as dp, for previews: Android's reference grid in portrait, (73n − 16) × (118m − 16). A phone's
 * own launcher reports its real size to the home-screen widget.
 */
export function cellDp(size: CellSize): { width: number; height: number } {
  return { width: 73 * size.width - 16, height: 118 * size.height - 16 };
}

/**
 * `small`: one narrow column; `wide`: one line (a row in landscape); `short`: one row in portrait, two lines;
 * `medium`: two rows; `large`: wide and tall.
 */
export type SizeClass = 'small' | 'wide' | 'short' | 'medium' | 'large';

export function sizeClassOf(widthDp: number, heightDp: number): SizeClass {
  if (heightDp < 88) return widthDp < 100 ? 'small' : 'wide';
  if (widthDp < 100) return 'small';
  if (heightDp < 160) return 'short';
  if (widthDp >= 250 || heightDp >= 300) return 'large';
  return 'medium';
}

/** The padding inside the card. */
export function paddingOf(cls: SizeClass): number {
  return cls === 'small' ? 5 : 12;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** Width of the unit beside the big text (14 dp text and its gap). */
export function unitWidth(unit: string): number {
  return unit ? 4 + unit.length * 8 : 0;
}

/** A text's width in em in the big text's face (light Roboto), estimated per character with room to spare. */
export function textEm(text: string): number {
  let em = 0;
  for (const c of text) {
    if ('mwMW%@'.includes(c)) em += 0.86;
    else if (' .,:;\'!|il1Ijtf()'.includes(c)) em += 0.32;
    else if (c >= 'A' && c <= 'Z') em += 0.68;
    else em += 0.57;
  }
  return Math.max(em, 0.57);
}

/** The big text's size: as large as fits `roomW` × `roomH`, up to `max`. */
export function valueSize(text: string, unit: string, roomW: number, roomH: number, max: number, min = 13): number {
  const byWidth = (roomW - unitWidth(unit)) / textEm(text);
  const byHeight = roomH / 1.2;
  return Math.floor(clamp(Math.min(byWidth, byHeight), min, max));
}

export const BUTTON = 34;
/** The narrowest a button of a full row may get before one is left out. */
export const BUTTON_MIN = 30;
export const GAP = 6;
export const TOGGLE = 44;
const HEADER = 38;

/** Buttons shown from `count`: all that fit; never just one of a set (a lone "dimmer" reads as a mistake). */
export function buttonsFit(count: number, room: number, button = BUTTON): number {
  const fit = Math.max(0, Math.floor((room + GAP) / (button + GAP)));
  if (fit >= count) return count;
  return count >= 2 && fit < 2 ? 0 : fit;
}

export interface HeaderPlan {
  /** The name under the badge (and the switch beside the badge) rather than beside it. */
  stacked: boolean;
  /** Lines the name may take. */
  lines: number;
  height: number;
}

/** A card's header: beside the badge, or in narrow cards of two rows under it, the name on up to two lines. */
export function headerPlan(widthDp: number, heightDp: number, title: string, subtitle: boolean): HeaderPlan {
  const cls = sizeClassOf(widthDp, heightDp);
  const innerW = widthDp - 2 * paddingOf(cls);
  if ((cls === 'medium' || cls === 'large') && innerW < 180) {
    const lines = title.length * 8 > innerW ? 2 : 1;
    return { stacked: true, lines, height: HEADER + GAP + lines * 19 + (subtitle ? 16 : 0) };
  }
  return { stacked: false, lines: 1, height: HEADER };
}

export interface TileParts {
  title: string;
  subtitle: boolean;
  value: string;
  unit: string;
  detail: boolean;
  progress: boolean;
  controls: number;
  toggle: boolean;
}

export interface TilePlan {
  /** The big text's size in dp. */
  value: number;
  /** How many of the buttons to show. */
  controls: number;
  /** Lines the big text may take (one cell: two, split between words). */
  lines: number;
}

/**
 * A card with a header, the big text (with the switch beside it), a detail line, a bar and buttons.
 * `short`: the header, then the big text with the switch and the buttons at its end.
 */
export function tilePlan(widthDp: number, heightDp: number, parts: TileParts): TilePlan {
  const cls = sizeClassOf(widthDp, heightDp);
  const pad = paddingOf(cls);
  const innerW = widthDp - 2 * pad;
  const innerH = heightDp - 2 * pad;
  const toggle = parts.toggle ? TOGGLE + GAP : 0;
  if (cls === 'small') {
    const words = parts.value.split(' ');
    const longest = words.reduce((a, b) => (textEm(b) > textEm(a) ? b : a), '');
    const lines = words.length > 1 && valueSize(parts.value, parts.unit, innerW, 24, 18, 9) < 13 ? 2 : 1;
    // Two lines of text leave the name one line.
    return { value: lines > 1 ? valueSize(longest, '', innerW, 16, 14, 9) : valueSize(parts.value, parts.unit, innerW, 24, 18, 9), controls: 0, lines };
  }
  if (cls === 'wide') return { value: 16, controls: buttonsFit(parts.controls, innerW - 40 - 64 - toggle), lines: 1 };
  if (cls === 'short') {
    const fit = buttonsFit(parts.controls, innerW - toggle - 64);
    const size = (controls: number) => valueSize(parts.value, parts.unit, innerW - toggle - controls * (BUTTON + GAP), innerH - HEADER - 4, 30);
    // The state comes first: buttons that would shrink it below 18 dp stay off (a tap still opens the app).
    const controls = fit && size(fit) < 18 ? 0 : fit;
    return { value: size(controls), controls, lines: 1 };
  }
  const controls = Math.max(buttonsFit(parts.controls, innerW), buttonsFit(parts.controls, innerW, BUTTON_MIN));
  const head = headerPlan(widthDp, heightDp, parts.title, parts.subtitle);
  const roomH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - (parts.progress ? 14 : 0) - (controls ? BUTTON + GAP + 4 : 0);
  const max = cls === 'large' ? 64 : 48;
  const one = valueSize(parts.value, parts.unit, innerW, roomH, max);
  // Words that would come out small on one line take two, each as large as the longest word allows.
  const words = parts.value.split(' ');
  if (one < 24 && words.length > 1 && !parts.unit) {
    const longest = words.reduce((a, b) => (textEm(b) > textEm(a) ? b : a), '');
    const two = valueSize(longest, '', innerW, roomH / 2, Math.min(max, 32));
    if (two > one) return { value: two, controls, lines: 2 };
  }
  return { value: one, controls, lines: 1 };
}

/** Rows of a list: how many fit under the header (and above its buttons), and whether a "+n more" line closes it. */
export const ROW = 34;
const MORE = 20;

export function listPlan(heightDp: number, rows: number, hasControls: boolean): { shown: number; more: number } {
  const room = heightDp - 24 - HEADER - GAP - (hasControls ? BUTTON + GAP + 4 : 0);
  const fit = Math.max(0, Math.floor(room / ROW));
  if (rows <= fit) return { shown: rows, more: 0 };
  const shown = Math.max(0, Math.floor((room - MORE) / ROW));
  return { shown, more: rows - shown };
}
