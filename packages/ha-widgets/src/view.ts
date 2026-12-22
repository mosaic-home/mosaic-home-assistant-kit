/**
 * What a widget shows, the same for every renderer (React cards in an app, Android home-screen widgets):
 * texts, tones and icons, the controls and what they do, rows, a chart, forecast days or a picture.
 * Renderers decide only how it looks at the size they have.
 */

/** Colour roles; each renderer maps them to its theme (accent, success, warning, …). */
export type Tone =
  | 'neutral'
  | 'accent'
  | 'on'
  | 'off'
  | 'heat'
  | 'cool'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'unavailable';

/** An entity and the state a widget showed for it. */
export interface ExpectedState {
  entity_id: string;
  state: string;
}

/** What tapping something does. */
export type Action =
  /**
   * Calls a Home Assistant service, then redraws. `expect` is the state each entity had when the widget was drawn, for a
   * service chosen from it ("turn off" because it showed on): the call is made only while every entity still has that
   * state and none is offline; otherwise the widget redraws from Home Assistant and the person taps again knowingly.
   */
  | { kind: 'service'; domain: string; service: string; data?: Record<string, unknown>; expect?: ExpectedState[] }
  /** Opens the app (at the widget's settings when a widget id is known). */
  | { kind: 'open-app' }
  /** Redraws now. */
  | { kind: 'refresh' }
  /** Asks the Home Assistant assistant and shows its answer. */
  | { kind: 'assist'; text: string };

export interface Control {
  id: string;
  /** Material Design Icons name, without the "mdi:" prefix ("plus", "play"). */
  icon: string;
  label: string;
  action: Action;
  /** Highlighted (the current mode, a pressed state). */
  active?: boolean;
}

export interface Row {
  id: string;
  icon?: string;
  title: string;
  detail?: string;
  value?: string;
  tone?: Tone;
  action?: Action;
  /** A switch on the row: on or off, toggled by `action`. */
  on?: boolean;
  /** A small picture (a person's photo) drawn in place of the icon. */
  picture?: Picture;
  /** A person's initials, drawn in place of the icon when there is no picture (or it can't be loaded). */
  initials?: string;
  /** The value and detail in a few words ("2.4 km · Work"), shown instead of them where the row is narrow. */
  brief?: string;
  /** A short state in a small pill coloured by the row's tone ("Home", "Away", "Work"); kept even where the row is narrow. */
  chip?: string;
  /** When the state began ("since 18:42"), shown after the detail where it fits whole. */
  since?: string;
}

/** A person shown by their face: the photo when there is one, else their initials on the tone. */
export interface Avatar {
  /** One or two letters ("AL"). */
  initials: string;
  picture?: Picture;
  /** A small icon on the face's corner, solid in the tone ("home", "map-marker"). */
  badge?: string;
}

/** A line of numbers over time (oldest first), with its range for drawing. */
export interface Series {
  points: number[];
  min: number;
  max: number;
  /** "24 h", "7 days". */
  label: string;
}

export interface Gauge {
  value: number;
  min: number;
  max: number;
  marker?: number;
}

export interface Day {
  label: string;
  icon: string;
  high: string;
  low: string;
  /** "60%" chance of rain, when known. */
  precipitation?: string;
}

export type Picture =
  /** A camera's current image. */
  | { kind: 'camera'; entityId: string }
  /** A picture Home Assistant hands out: entity_picture, media artwork (relative or absolute URL). */
  | { kind: 'url'; url: string };

/** How a renderer should lay the widget out; it adapts each to the size it has. */
export type Layout = 'tile' | 'control' | 'value' | 'list' | 'media' | 'chart' | 'forecast' | 'picture' | 'button' | 'answer' | 'text';

export interface View {
  type: string;
  layout: Layout;
  /** Whether the entities could be read: renderers grey the widget and show `message` otherwise. */
  status: 'ok' | 'unavailable' | 'missing';
  title: string;
  /** "Heating", "Living room", "Playing". */
  subtitle?: string;
  icon: string;
  /** Drawn in place of the icon's badge, ringed in the tone: the person the widget is about. Large sizes lead with it. */
  avatar?: Avatar;
  tone: Tone;
  /** The big text ("21.5", "On", "3 items"). */
  value?: string;
  unit?: string;
  /** A second line ("Target 22°", "Updated 5 min ago"). */
  detail?: string;
  /**
   * Up to three lines under the big text, in place of `detail` where there is room for more than one (the Template
   * widget's lines); `detail` holds the first, for layouts with room for one.
   */
  lines?: string[];
  /** The widget's own colour ("#rrggbb") in place of its tone's, for the badge, the face's ring and the bar. */
  color?: string;
  /** 0..1, for brightness, position or volume. */
  progress?: number;
  /** A running timer: renderers count down to this moment (epoch ms) on their own, between updates. */
  countdown?: number;
  /** A dial: where `value` sits between `min` and `max`, with an optional second mark (the room temperature). */
  gauge?: Gauge;
  /** A main switch: on or off, toggled by `toggle.action`. */
  toggle?: { on: boolean; action: Action };
  controls: Control[];
  /** What tapping the widget itself does. */
  tap?: Action;
  rows?: Row[];
  series?: Series;
  days?: Day[];
  picture?: Picture;
  /** Styled text filling the widget (layout `text`): the Template widget's rendered template. */
  text?: RichText;
  message?: string;
}

/** A piece of text in one style. */
export interface Run {
  text: string;
  b?: true;
  i?: true;
  /** Struck through. */
  s?: true;
  /** Monospaced. */
  code?: true;
  /** Underlined; renderers on the home screen can't open it, the app's preview can. */
  link?: string;
}

/** One line or block of `RichText`. */
export type TextBlock =
  | { kind: 'p'; runs: Run[] }
  | { kind: 'h'; level: 1 | 2 | 3; runs: Run[] }
  /** A list item, `depth` 0-3; numbered when `number` is set, else a bullet. */
  | { kind: 'li'; depth: number; number?: number; runs: Run[] }
  | { kind: 'quote'; runs: Run[] }
  /** Rows of cells of runs; the first row is the header when `header`. */
  | { kind: 'table'; rows: Run[][][]; header: boolean }
  | { kind: 'hr' };

/** Text the renderer fits to the widget: alignment, a size step and a colour for all of it. */
export interface RichText {
  blocks: TextBlock[];
  align: 'start' | 'center' | 'end';
  valign: 'top' | 'middle' | 'bottom';
  /** `auto` shrinks to fit the widget, largest first; the steps are fixed sizes. */
  size: 'auto' | 's' | 'm' | 'l' | 'xl';
  /** The text's colour: a tone, or "#rrggbb". Unset: the theme's text colour. */
  color?: Tone | string;
}
