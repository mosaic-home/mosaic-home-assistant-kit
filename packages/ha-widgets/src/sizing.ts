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
  /** The badge is shown: false when the name needs its room (it then has the card's full width). */
  badge: boolean;
}

/**
 * A card's header: beside the badge, or in narrow cards of two rows under it. Cards of two rows give a long name
 * two lines before it is cut.
 */
export function headerPlan(widthDp: number, heightDp: number, title: string, subtitle: boolean, toggle = false, maxLines = 2): HeaderPlan {
  const cls = sizeClassOf(widthDp, heightDp);
  const innerW = widthDp - 2 * paddingOf(cls);
  if (cls !== 'medium' && cls !== 'large') {
    const room = besideRoom(widthDp, heightDp, toggle);
    if (nameFit(title, room, 1, 14, 12).fits) return { stacked: false, lines: 1, height: HEADER, badge: true };
    if (subtitle) return { stacked: false, lines: 1, height: HEADER, badge: false };
    return { stacked: false, lines: 2, height: HEADER, badge: nameFit(title, room, 2, 14, 12).fits };
  }
  const top = toggle ? TARGET : HEADER;
  if (innerW < 180) {
    const lines = Math.min(maxLines, title.length * STACKED_CHAR > innerW ? 2 : 1);
    return { stacked: true, lines, height: top + GAP + lines * TITLE_LINE + (subtitle ? 16 : 0), badge: true };
  }
  const lines = Math.min(maxLines, besideLines(widthDp, heightDp, title, toggle));
  return { stacked: false, lines, height: Math.max(top, lines * TITLE_LINE + (subtitle ? 16 : 0)), badge: true };
}

/** A name set for a header the plan chose: under the badge at the card's width, or beside it (or, badge dropped, alone). */
export function headName(widthDp: number, heightDp: number, title: string, toggle: boolean, plan: HeaderPlan): NameFit {
  const innerW = widthDp - 2 * paddingOf(sizeClassOf(widthDp, heightDp));
  if (plan.stacked) return nameFit(title, innerW, plan.lines, 15, 12);
  const room = plan.badge ? besideRoom(widthDp, heightDp, toggle) : innerW - (toggle ? TOGGLE + 8 : 0);
  return nameFit(title, room, plan.lines, 14, 12);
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
    // Buttons that leave under 16 dp for the state do not fit at all: never drawn past the card's foot.
    const cramped = head.height + GAP + (parts.detail ? 18 : 0) + (parts.progress ? 14 : 0) + BUTTON + GAP + 4 + 16 > innerH;
    if (bare.value > full.value || cramped) return inlinePlan(widthDp, heightDp, parts, innerW, innerH, head.lines) ?? bare;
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

/** The sizes a name (a header's title) comes in, largest first. */
const NAME_STEPS = [16, 15, 14, 13, 12, 11, 10, 9] as const;
/** A name's width in em: the big text's estimate widened for the semibold face. */
const nameEm = (text: string): number => textEm(text) * 1.1;

/** Whether `title` wraps into at most `lines` lines of `roomW` dp at `size` dp, every word whole. */
function nameFits(title: string, roomW: number, size: number, lines: number): boolean {
  const space = 0.32 * size;
  let used = 0;
  let count = 1;
  for (const word of title.split(/\s+/).filter(Boolean)) {
    const width = nameEm(word) * size;
    if (width > roomW) return false;
    if (used === 0) used = width;
    else if (used + space + width <= roomW) used += space + width;
    else {
      count++;
      used = width;
    }
  }
  return count <= lines;
}

export interface NameFit {
  /** The name's text size in dp. */
  size: number;
  /** Lines it takes (1 to `maxLines`). */
  lines: number;
  /** False when even the smallest size left a word too wide or too many lines (the end is then cut). */
  fits: boolean;
}

/**
 * How a name is set in `roomW` dp: wrapped between words, never inside one. It takes the largest size from `max`
 * down to `min` at which every word fits whole on at most `maxLines` lines (one line before two at the same size).
 * Where none does, the smallest size with all the lines (the end of the last is cut with an ellipsis).
 */
export function nameFit(title: string, roomW: number, maxLines: number, max = 14, min = 10): NameFit {
  for (const size of NAME_STEPS) {
    if (size > max || size < min) continue;
    for (let lines = 1; lines <= maxLines; lines++) if (nameFits(title, roomW, size, lines)) return { size, lines, fits: true };
  }
  return { size: Math.min(max, min), lines: maxLines, fits: false };
}

/**
 * A name beside a badge in a one-row card: on one line at 12 dp or more, else (when `two` allows) on two lines at
 * 13 dp or less. Never under 12 dp: a name that still does not fit is cut at its end.
 */
export function rowName(title: string, roomW: number, two: boolean, max = 14): NameFit {
  const one = nameFit(title, roomW, 1, max, 12);
  if (one.fits || !two) return one;
  return nameFit(title, roomW, 2, Math.min(max, 13), 12);
}

export interface SideHeader {
  /** The name under the badge (and the switch) rather than beside it. */
  stacked: boolean;
  /** The badge is shown (false: the name has the card's full width). */
  badge: boolean;
  /** The name's lines and size in dp. */
  lines: number;
  size: number;
  /** The header's height in dp. */
  height: number;
}

/**
 * The header of the cards with a body of their own (lists, weather, charts, answers, a dial): beside the badge while
 * the name fits there on two lines at 12 dp or more, else stacked, the name under the badge at the card's full
 * width, else (the body of `minBody` dp would not fit under it) the name alone at the full width with no badge.
 * A name is never set under 12 dp.
 */
export function sideHeader(widthDp: number, heightDp: number, title: string, subtitle: boolean, toggle = false, minBody = 0): SideHeader {
  const cls = sizeClassOf(widthDp, heightDp);
  const pad = paddingOf(cls);
  const sub = subtitle ? 16 : 0;
  const top = toggle ? TARGET : HEADER;
  const beside = nameFit(title, besideRoom(widthDp, heightDp, toggle), 2, 14, 12);
  if (beside.fits) {
    return { stacked: false, badge: true, lines: beside.lines, size: beside.size, height: Math.max(top, beside.lines * TITLE_LINE + sub) };
  }
  const under = nameFit(title, widthDp - 2 * pad, 2, 15, 12);
  const stackedHeight = top + GAP + under.lines * TITLE_LINE + sub;
  if (heightDp - 2 * pad - stackedHeight - GAP >= minBody) {
    return { stacked: true, badge: true, lines: under.lines, size: under.size, height: stackedHeight };
  }
  const alone = nameFit(title, widthDp - 2 * pad - (toggle ? TOGGLE + 8 : 0), 2, 14, 12);
  return { stacked: false, badge: false, lines: alone.lines, size: alone.size, height: Math.max(top, alone.lines * TITLE_LINE + sub) };
}

/** The room beside the badge in a card's header (`lead` is the badge's width). */
export function besideRoom(widthDp: number, heightDp: number, toggle = false, lead = HEADER): number {
  return widthDp - 2 * paddingOf(sizeClassOf(widthDp, heightDp)) - lead - 10 - (toggle ? TOGGLE + 8 : 0);
}

/** The icon in a one-cell widget (a button's is larger) and its smaller size when the cell is short. */
export const SMALL = { badge: 32, button: 40, compact: 24, name: 12, age: 12 } as const;

export interface SmallParts {
  /** The state, or the reason (empty for a button). */
  value: string;
  unit: string;
  /** The name, shown when it has room (empty for none). */
  title: string;
  button: boolean;
  /** A line for when the content was last updated ("14:46", muted) under the state: kept before the name's second line. */
  age?: boolean;
}

export interface SmallPlan {
  /** The state's size in dp. */
  value: number;
  /** Lines the state takes. */
  lines: number;
  /** Lines of the name under it: 0 when the cell has no room for it. */
  name: number;
  /** The icon tile's size in dp. */
  badge: number;
  /** Whether the line for when the content was last updated fits (never when it was not asked for). */
  age: boolean;
}

/**
 * One cell (about square, as short as 60 dp on some launchers): the icon, the state and the name must fit its height.
 * Rather than clip, the name takes one line, then the icon shrinks to 24 dp, then the name goes (a tap still opens
 * the app). The state is the last to give way.
 */
export function smallPlan(widthDp: number, heightDp: number, parts: SmallParts): SmallPlan {
  const innerW = widthDp - 2 * paddingOf('small');
  const innerH = heightDp - 2 * paddingOf('small');
  const words = parts.value.split(' ');
  const hasValue = !parts.button && parts.value !== '';
  const two = hasValue && words.length > 1 && valueSize(parts.value, parts.unit, innerW, 24, 18, 9) < 13;
  const lines = two ? 2 : 1;
  const size = hasValue ? (two ? valueSize(longestWord(words), '', innerW, 16, 14, 9) : valueSize(parts.value, parts.unit, innerW, 24, 18, 9)) : 0;
  const ageH = parts.age ? GAP - 2 + SMALL.age : 0;
  const valueH = (hasValue ? GAP - 2 + lines * Math.ceil(size * 1.2) : 0) + ageH;
  const wanted = !parts.title ? 0 : parts.button ? 2 : two ? 1 : 2;
  const badge = parts.button ? SMALL.button : SMALL.badge;
  // Largest icon first; per icon the name on its wanted lines, then fewer lines only where the name still fits whole
  // (the smallest icon takes any); the name goes last.
  const steps: [number, number][] = [];
  const badges = badge > SMALL.badge ? [badge, SMALL.badge, SMALL.compact] : [badge, SMALL.compact];
  for (const b of badges) {
    if (!wanted) {
      steps.push([b, 0]);
      continue;
    }
    for (let name = wanted; name >= 1; name--) {
      if (name === wanted || b === SMALL.compact || nameFit(parts.title, innerW, name, 10, 9).fits) steps.push([b, name]);
    }
  }
  if (wanted) steps.push([SMALL.compact, 0]);
  for (const [b, name] of steps) {
    if (b + valueH + (name ? GAP - 2 + name * SMALL.name : 0) <= innerH) return { value: size, lines, name, badge: b, age: Boolean(parts.age) };
  }
  // No room even for the icon, the state and the age: the age goes, as the name did.
  if (parts.age) return smallPlan(widthDp, heightDp, { ...parts, age: false });
  // Even the icon and the state alone are too tall: the state takes what is left under the small icon.
  const room = Math.max(0, innerH - SMALL.compact - (GAP - 2));
  return { value: hasValue ? valueSize(parts.value, parts.unit, innerW, room, 18, 9) : 0, lines: 1, name: 0, badge: SMALL.compact, age: false };
}

/** A gauge card (a dial with the state in it) needs a dial at least this wide to read. */
export const GAUGE_MIN = 60;

/** How strongly a dial's arc up to the value is drawn: in full, over its faint track. */
export const DIAL_FILL = 1;

/** How far round a dial's 270 degrees a value sits, to a tenth of a degree. */
export function dialSweep(value: number, min: number, max: number): number {
  const span = max - min <= 0 ? 1 : max - min;
  return Math.round(2700 * Math.max(0, Math.min(1, (value - min) / span))) / 10;
}

/**
 * The dial's size in a card, from the room left under the header and above the buttons: 0 when it would come out
 * under `GAUGE_MIN`, and the card draws as a plain tile (the state with its buttons) instead of clipping the buttons.
 */
export function gaugeSide(widthDp: number, heightDp: number, title: string, subtitle: boolean, controls: number): number {
  const cls = sizeClassOf(widthDp, heightDp);
  const pad = paddingOf(cls);
  const innerW = widthDp - 2 * pad;
  const innerH = heightDp - 2 * pad;
  const side = Math.min(innerW, innerH - sideHeader(widthDp, heightDp, title, subtitle, false, GAUGE_MIN + (controls ? BUTTON + GAP + 4 : 0)).height - GAP - (controls ? BUTTON + GAP + 4 : 0));
  return side >= GAUGE_MIN ? Math.floor(side) : 0;
}

/** One forecast day as a row: its height. */
export const FORECAST_ROW = 30;
/** A row of forecast days as columns: its height (label, icon, high and low). */
export const FORECAST_COLUMNS = 92;
/** The most days or hours a tall card lists. */
const FORECAST_ROWS_MAX = 7;
/** Rows are used from this many that fit beside a readable temperature. */
const FORECAST_ROWS_MIN = 5;

export interface ForecastPlan {
  /** The temperature's size in dp. */
  value: number;
  /** Days side by side under the temperature, or one under another. */
  mode: 'columns' | 'rows';
  /** How many days or hours show. */
  count: number;
}

/**
 * A weather card: the header, the temperature, the detail line and the coming days. Cards tall enough for five
 * rows list the days one under another (up to seven), keeping the temperature large; the rest show them side by side.
 */
export function forecastPlan(widthDp: number, heightDp: number, value: string, unit: string, detail: boolean, days: number, head = HEADER): ForecastPlan {
  const cls = sizeClassOf(widthDp, heightDp);
  const pad = paddingOf(cls);
  const innerW = widthDp - 2 * pad;
  const innerH = heightDp - 2 * pad;
  const max = cls === 'large' ? 48 : 40;
  const columns = cls === 'large' ? Math.min(6, Math.floor((innerW + 4) / 44)) : Math.max(2, Math.min(4, Math.floor((innerW + 4) / 34)));
  const side: ForecastPlan = {
    value: valueSize(value, unit, innerW, innerH - (head - 2) - 6 - (detail ? 20 : 0) - (days ? FORECAST_COLUMNS : 0), max),
    mode: 'columns',
    count: Math.min(days, columns),
  };
  if (cls !== 'large' || days < FORECAST_ROWS_MIN) return side;
  // The header, the temperature, the detail line and the rows, a 6 dp gap between each.
  const room = innerH - head - GAP - (detail ? 16 + GAP : 0) - GAP;
  const widest = valueSize(value, unit, innerW, 1000, max, 9);
  const want = Math.min(days, FORECAST_ROWS_MAX);
  const rows = (size: number): number => Math.floor((room - Math.ceil(size * 1.3)) / FORECAST_ROW);
  if (rows(Math.min(widest, 36)) < FORECAST_ROWS_MIN) return side;
  // The largest temperature that still leaves room for every row wanted, else for as many as fit beside 36 dp.
  const kept = Math.min(widest, 36);
  const size = VALUE_STEPS.find((s) => s <= widest && s <= max && s >= kept && rows(s) >= want);
  if (size !== undefined) return { value: size, mode: 'rows', count: want };
  return { value: VALUE_STEPS.find((s) => s <= kept) ?? 36, mode: 'rows', count: Math.min(want, rows(kept)) };
}

/** Rows of a list: how many fit under the header (and above its buttons), and whether a "+n more" line closes it. */
export const ROW = 48;
const MORE = 20;

export function listPlan(heightDp: number, rows: number, hasControls: boolean, head = HEADER): { shown: number; more: number } {
  const room = heightDp - 24 - head - GAP - (hasControls ? BUTTON + GAP + 4 : 0);
  const fit = Math.max(0, Math.floor(room / ROW));
  if (rows <= fit) return { shown: rows, more: 0 };
  const shown = Math.max(0, Math.floor((room - MORE) / ROW));
  return { shown, more: rows - shown };
}
