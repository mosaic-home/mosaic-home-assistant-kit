/**
 * How a widget uses the room it has, in dp: the size class, how large the big text is and how many buttons and
 * rows fit. The React renderer and the home screen's `Sizing.java` follow the same rules: change both together.
 * `test/sizing-cases.txt` holds cases both implementations are checked against.
 */
import type { CellSize } from './types.ts';

/**
 * A size in cells as dp, for previews: Android's reference grid in portrait, (73n − 16) × (118m − 16). A phone's
 * own launcher reports its real size to the home-screen widget; `gridDp` uses a grid measured on the phone.
 */
export function cellDp(size: CellSize): { width: number; height: number } {
  return { width: 73 * size.width - 16, height: 118 * size.height - 16 };
}

/** A launcher's grid along one axis: `n` cells take `n × step − gap` dp. */
export interface GridAxis {
  step: number;
  gap: number;
}

export interface LauncherGrid {
  width: GridAxis;
  height: GridAxis;
}

/** A size in cells as dp on a measured grid (`launcherGrid`), or on Android's reference grid without one. */
export function gridDp(size: CellSize, grid?: LauncherGrid | null): { width: number; height: number } {
  if (!grid) return cellDp(size);
  return {
    width: Math.round(size.width * grid.width.step - grid.width.gap),
    height: Math.round(size.height * grid.height.step - grid.height.gap),
  };
}

/** Fits `dp = n × step − gap` to [cells, dp] pairs; null without two different cell counts or with a result no launcher has. */
function fitAxis(samples: [number, number][]): GridAxis | null {
  const counts = new Set(samples.map(([n]) => n));
  if (counts.size < 2) {
    // One cell count: assume the reference grid's 16 dp gap between cells.
    const [first] = samples;
    if (!first || first[0] <= 0) return null;
    const mean = samples.reduce((sum, [, dp]) => sum + dp, 0) / samples.length;
    return { step: (mean + 16) / first[0], gap: 16 };
  }
  const n = samples.length;
  const mx = samples.reduce((s, [x]) => s + x, 0) / n;
  const my = samples.reduce((s, [, y]) => s + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const [x, y] of samples) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) * (x - mx);
  }
  const step = sxy / sxx;
  const gap = step * mx - my;
  if (!(step > 30 && step < 400) || gap < 0 || gap > step / 2) return null;
  return { step, gap };
}

/**
 * The launcher's grid, worked out from placed widgets: each sample is a widget's size in cells (its type's usual
 * size, for one the person never resized) and the size in dp the launcher reports for it. Null when the samples
 * don't tell.
 */
export function launcherGrid(samples: { cells: CellSize; dp: { width: number; height: number } }[]): LauncherGrid | null {
  const valid = samples.filter((s) => s.dp.width > 0 && s.dp.height > 0 && s.cells.width > 0 && s.cells.height > 0);
  if (!valid.length) return null;
  const width = fitAxis(valid.map((s) => [s.cells.width, s.dp.width]));
  const height = fitAxis(valid.map((s) => [s.cells.height, s.dp.height]));
  return width && height ? { width, height } : null;
}

/**
 * `small`: one cell, about square; `tall`: one narrow column taller than wide (a tablet's cell, a 1×2);
 * `wide`: one line (a row in landscape); `short`: one row, two lines (also a wide tablet row: the buttons sit beside
 * the state); `medium`: two rows; `large`: wide and tall.
 */
export type SizeClass = 'small' | 'tall' | 'wide' | 'short' | 'medium' | 'large';

export function sizeClassOf(widthDp: number, heightDp: number): SizeClass {
  if (heightDp < 88) return widthDp < 110 ? 'small' : 'wide';
  if (widthDp < 110) return heightDp < 120 ? 'small' : 'tall';
  if (heightDp < 130 || (heightDp < 200 && widthDp >= 250)) return 'short';
  if (widthDp >= 250 || heightDp >= 300) return 'large';
  return 'medium';
}

/** The padding inside the card. */
export function paddingOf(cls: SizeClass): number {
  return cls === 'small' ? 6 : cls === 'tall' ? 10 : 12;
}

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

/**
 * The sizes the big text comes in: display, headline, title and body steps. Text takes the largest step that
 * fits, so neighbouring widgets of the same size class show their values at the same size.
 */
export const VALUE_STEPS = [57, 45, 36, 28, 24, 20, 18, 16, 14, 13, 12, 11, 10, 9] as const;

/** The big text's size: the largest step that fits `roomW` × `roomH`, up to `max`, never under `min`. */
export function valueSize(text: string, unit: string, roomW: number, roomH: number, max: number, min = 13): number {
  const byWidth = (roomW - unitWidth(unit)) / textEm(text);
  const byHeight = roomH / 1.2;
  const cap = Math.min(max, byWidth, byHeight);
  const step = VALUE_STEPS.find((s) => s <= cap);
  return step !== undefined && step >= min ? step : Math.floor(min);
}

/** Buttons and other tap targets: 48 dp at least, as Android's accessibility guidance asks. */
export const BUTTON = 48;
/** The narrowest a button of a full row may get before one is left out (a tap target stays 48 dp). */
export const BUTTON_MIN = 48;
export const GAP = 6;
/** The switch: a 52 × 32 track in a 48 dp tall target. */
export const TOGGLE = 52;
/** The icon's container in a header. */
export const HEADER = 40;
/** The height of a tap target (a header with the switch is this tall). */
export const TARGET = 48;
/** The thin bar under a row of the state and its buttons: 4 dp and its 4 dp gap. */
export const BAR_THIN = 8;
/** One line of a two-line name (14 dp). */
const TITLE_LINE = 19;
/** A medium title's average character width with room to spare: 14 dp beside the badge, 15 dp under it. */
const TITLE_CHAR = 8.2;
const STACKED_CHAR = 8.8;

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

/**
 * A card's header: beside the badge, or in narrow cards of two rows under it. Cards of two rows give a long name
 * two lines before it is cut.
 */
export function headerPlan(widthDp: number, heightDp: number, title: string, subtitle: boolean, toggle = false, maxLines = 2): HeaderPlan {
  const cls = sizeClassOf(widthDp, heightDp);
  const innerW = widthDp - 2 * paddingOf(cls);
  if (cls !== 'medium' && cls !== 'large') return { stacked: false, lines: 1, height: HEADER };
  const top = toggle ? TARGET : HEADER;
  if (innerW < 180) {
    const lines = Math.min(maxLines, title.length * STACKED_CHAR > innerW ? 2 : 1);
    return { stacked: true, lines, height: top + GAP + lines * TITLE_LINE + (subtitle ? 16 : 0) };
  }
  const lines = Math.min(maxLines, besideLines(widthDp, heightDp, title, toggle));
  return { stacked: false, lines, height: Math.max(top, lines * TITLE_LINE + (subtitle ? 16 : 0)) };
}

/** Lines a name beside the badge may take: two in cards of two rows when one would cut it, else one. */
export function besideLines(widthDp: number, heightDp: number, title: string, toggle = false): number {
  const cls = sizeClassOf(widthDp, heightDp);
  if (cls !== 'medium' && cls !== 'large') return 1;
  const room = widthDp - 2 * paddingOf(cls) - HEADER - 10 - (toggle ? TOGGLE + 8 : 0);
  return title.length * TITLE_CHAR > room ? 2 : 1;
}

export interface TileParts {
  title: string;
  subtitle: boolean;
  value: string;
  unit: string;
  detail: boolean;
  /** Lines under the detail line (a Template widget's second and third line). */
  extra?: number;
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
  /** Whether the switch shows (a tall cell shows it only when it leaves the state room). */
  toggle: boolean;
  /** The state and the buttons share one row (the buttons at its end) instead of the buttons under the state. */
  inline: boolean;
  /** Lines the name takes in a card's header. */
  head: number;
  /** A thin bar under a one-row cell's row. */
  bar: boolean;
  /** How many of the lines under the detail line show. */
  extra: number;
}

type Core = Pick<TilePlan, 'value' | 'controls' | 'lines' | 'toggle'>;
const done = (core: Core, more: Partial<TilePlan> = {}): TilePlan => ({ ...core, inline: false, head: 1, bar: false, extra: 0, ...more });
/** Lines under the detail line show only while the big text keeps at least this size. */
const EXTRA_KEEPS = 28;

const longestWord = (words: string[]): string => words.reduce((a, b) => (textEm(b) > textEm(a) ? b : a), '');

/** A tall cell's parts, top to bottom: the icon, the state, the name on two lines, the switch. */
export const TALL = { icon: 40, name: 2 * 17, toggle: 32 } as const;

/** Whether a tall cell of `innerH` has room for its switch under the name and still a readable state. */
export function tallToggle(innerH: number): boolean {
  return innerH >= TALL.icon + GAP + 18 + TALL.name + GAP + TALL.toggle;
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
  const words = parts.value.split(' ');
  if (cls === 'small') {
    const lines = words.length > 1 && valueSize(parts.value, parts.unit, innerW, 24, 18, 9) < 13 ? 2 : 1;
    // Two lines of text leave the name one line.
    return done({ value: lines > 1 ? valueSize(longestWord(words), '', innerW, 16, 14, 9) : valueSize(parts.value, parts.unit, innerW, 24, 18, 9), controls: 0, lines, toggle: false });
  }
  if (cls === 'tall') {
    const showToggle = parts.toggle && tallToggle(innerH);
    const roomH = innerH - TALL.icon - GAP - TALL.name - (showToggle ? TALL.toggle + GAP : 0);
    // The state and its unit share one line ("15.6 °C"), so they are measured together.
    const one = valueSize(parts.unit ? `${parts.value} ${parts.unit}` : parts.value, '', innerW, roomH, 28, 11);
    if (one < 16 && words.length > 1 && !parts.unit) {
      const two = valueSize(longestWord(words), '', innerW, roomH / 2, 20, 11);
      if (two > one) return done({ value: two, controls: 0, lines: 2, toggle: showToggle });
    }
    return done({ value: one, controls: 0, lines: 1, toggle: showToggle });
  }
  if (cls === 'wide') return done({ value: 16, controls: buttonsFit(parts.controls, innerW - 40 - 64 - toggle), lines: 1, toggle: parts.toggle });
  if (cls === 'short') {
    const fit = buttonsFit(parts.controls, innerW - toggle - 64);
    const size = (controls: number) => valueSize(parts.value, parts.unit, innerW - toggle - controls * (BUTTON + GAP), innerH - HEADER - 4, 28);
    // The state comes first: buttons that would shrink it below 18 dp stay off (a tap still opens the app).
    const controls = fit && size(fit) < 18 ? 0 : fit;
    // The bar goes under the row when the cell has the height (the header is 34, the row 48).
    const bar = parts.progress && innerH - 34 - GAP - BUTTON - BAR_THIN >= 0;
    return done({ value: size(controls), controls, lines: 1, toggle: parts.toggle }, { bar });
  }
  const fit = Math.max(buttonsFit(parts.controls, innerW), buttonsFit(parts.controls, innerW, BUTTON_MIN));
  const head = headerPlan(widthDp, heightDp, parts.title, parts.subtitle, parts.toggle);
  const max = cls === 'large' ? 57 : 45;
  const plan = (controls: number, extra = 0): TilePlan => {
    const roomH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - extra * 18 - (parts.progress ? 14 : 0) - (controls ? BUTTON + GAP + 4 : 0);
    const one = valueSize(parts.value, parts.unit, innerW, roomH, max);
    // Words that would come out small on one line take two, each as large as the longest word allows.
    if (one < 24 && words.length > 1 && !parts.unit) {
      const two = valueSize(longestWord(words), '', innerW, roomH / 2, Math.min(max, 28));
      if (two > one) return done({ value: two, controls, lines: 2, toggle: parts.toggle }, { head: head.lines, extra });
    }
    return done({ value: one, controls, lines: 1, toggle: parts.toggle }, { head: head.lines, extra });
  };
  // Lines under the detail line (no buttons beside them): as many as leave the big text readable.
  if (parts.detail && (parts.extra ?? 0) > 0 && !fit) {
    for (let extra = parts.extra!; extra > 0; extra--) {
      const withLines = plan(0, extra);
      if (withLines.value >= EXTRA_KEEPS) return withLines;
    }
  }
  const full = plan(fit);
  // The state comes first: buttons that would shrink it below 18 dp do not go under it.
  if (fit && full.value < 18) {
    const bare = plan(0);
    if (bare.value > full.value) return inlinePlan(widthDp, heightDp, parts, innerW, innerH, head.lines) ?? bare;
  }
  return full;
}

/**
 * The state and its buttons on one row under the header, for cards too low for buttons under the state. The name
 * keeps its two lines when the height allows, else one; null when no buttons would fit.
 */
function inlinePlan(widthDp: number, heightDp: number, parts: TileParts, innerW: number, innerH: number, lines: number): TilePlan | null {
  for (let n = lines; n >= 1; n--) {
    const head = headerPlan(widthDp, heightDp, parts.title, parts.subtitle, parts.toggle, n);
    const rowH = innerH - head.height - GAP - (parts.detail ? 18 : 0) - (parts.progress ? BAR_THIN : 0);
    if (rowH < BUTTON) continue;
    // The state keeps 40 dp at least.
    const controls = buttonsFit(parts.controls, innerW - 40);
    if (!controls) return null;
    const roomW = innerW - controls * (BUTTON + GAP);
    const words = parts.value.split(' ');
    const one = valueSize(parts.value, parts.unit, roomW, BUTTON, 28);
    // A state of several words that would come out small takes the row's two lines.
    const two = one < 18 && words.length > 1 && !parts.unit ? valueSize(longestWord(words), '', roomW, BUTTON / 2, 20) : 0;
    const value = Math.max(one, two);
    const valueLines = two > one ? 2 : 1;
    // Under 14 dp the state is no longer the point: the card goes without buttons instead.
    if (value < 14) return null;
    return done({ value, controls, lines: valueLines, toggle: parts.toggle }, { inline: true, head: n });
  }
  return null;
}

/** Rows of a list: how many fit under the header (and above its buttons), and whether a "+n more" line closes it. */
export const ROW = 48;
const MORE = 20;

export function listPlan(heightDp: number, rows: number, hasControls: boolean): { shown: number; more: number } {
  const room = heightDp - 24 - HEADER - GAP - (hasControls ? BUTTON + GAP + 4 : 0);
  const fit = Math.max(0, Math.floor(room / ROW));
  if (rows <= fit) return { shown: rows, more: 0 };
  const shown = Math.max(0, Math.floor((room - MORE) / ROW));
  return { shown, more: rows - shown };
}
