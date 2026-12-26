import type { View } from './view.ts';

/** An entity's state as Home Assistant reports it (REST `/api/states`, WebSocket `get_states`). */
export interface EntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

export type OptionValue = string | number | boolean;

/** One placed widget: its type, entities and options. Stored by the app and by the home screen. */
export interface WidgetConfig {
  type: string;
  entities: string[];
  /** Shown in place of the entity's name. */
  name?: string;
  options: Record<string, OptionValue>;
  /**
   * What the widget's template listens to, as Home Assistant reported when the app last rendered it, so live
   * updates redraw the widget only when one of these changes. `key` is `templateKey` of the template it was
   * reported for; a template changed since then listens as if this were unset.
   */
  listeners?: TemplateListeners & { key: string };
}

/** What a template listens to (`render_template`'s `listeners`): entities, whole domains, everything, the clock. */
export interface TemplateListeners {
  entities: string[];
  domains: string[];
  all: boolean;
  time: boolean;
}

/** Where and for whom a widget is drawn. */
export interface WidgetContext {
  now: number;
  /** BCP 47 language tag of the phone ("en-GB"). */
  locale: string;
  /** Home Assistant's temperature unit ("°C" or "°F"). */
  temperatureUnit: string;
  /** Home Assistant's length unit ("km" or "mi"); without it, miles go with "°F". */
  lengthUnit?: string;
}

/** Something a widget needs fetched before it can be drawn. */
export type Need =
  | { kind: 'state'; entityId: string }
  /** Every entity of a domain ("person"). */
  | { kind: 'domain'; domain: string }
  /** States since `hours` ago, oldest first. */
  | { kind: 'history'; entityId: string; hours: number }
  /** A service that answers (weather forecasts, calendar events, to-do items), by `id`. */
  | { kind: 'service'; id: string; domain: string; service: string; data: Record<string, unknown> }
  /** The assistant's last answer for this widget (kept by the renderer), as `responses.answer`. */
  | { kind: 'answer' }
  /**
   * A Jinja template rendered by Home Assistant, unchanged (WebSocket `render_template`, which works for every user;
   * REST `POST /api/template` renders for administrators only),
   * by `id`: `responses[id]` is a `TemplateResult`.
   */
  | { kind: 'template'; id: string; template: string; listeners?: TemplateListeners };

/**
 * What a `template` need gets: the rendered text, or Home Assistant's error. Over the WebSocket the text comes with
 * what the template listens to.
 */
/** `failed`: the error is Home Assistant failing the request, not the template; trying again may work. */
export type TemplateResult = { text: string; listeners?: TemplateListeners } | { error: string; failed?: boolean };

/** The assistant's answer an `answer` need gets. */
export interface Answer {
  text: string;
  at: number;
  failed?: boolean;
}

/** What was fetched for the needs. Missing entities are null; failed fetches are left out. */
export interface WidgetData {
  states: Record<string, EntityState | null>;
  /** By domain, for `domain` needs. */
  domains?: Record<string, EntityState[]>;
  /** By entity id: [epoch ms, state] pairs, oldest first. */
  history?: Record<string, [number, string][]>;
  /** By need id: the service's response. */
  responses?: Record<string, unknown>;
}

export type OptionSpec =
  | { id: string; label: string; kind: 'boolean'; default: boolean; help?: string }
  | { id: string; label: string; kind: 'number'; default: number; min: number; max: number; step: number; unit?: string; help?: string }
  | { id: string; label: string; kind: 'choice'; default: string; choices: { value: string; label: string }[]; help?: string }
  | {
      id: string;
      label: string;
      kind: 'text';
      default: string;
      placeholder?: string;
      multiline?: boolean;
      help?: string;
      /** `jinja`: a Home Assistant template (editors highlight and complete it); `color`: "#rrggbb" (a colour picker). */
      format?: 'jinja' | 'color';
      /** Shown only while another option has this value ("colour" is "custom"). */
      when?: { option: string; value: OptionValue };
    };

/** Home-screen cells (a launcher's grid). */
export interface CellSize {
  width: number;
  height: number;
}

export interface WidgetType {
  id: string;
  name: string;
  /** One line for the gallery and the launcher's widget list. */
  description: string;
  icon: string;
  /**
   * The entities it takes: their domains, and how many. `none` needs no entity (the assistant). `min` is the
   * fewest it can be saved with: 1 when unset for `one`, 0 for `many`.
   */
  entities: { domains: string[]; count: 'none' | 'one' | 'many'; label: string; max?: number; min?: number };
  /** Size the launcher places it at, and the smallest it adapts to. */
  size: CellSize;
  minSize: CellSize;
  resizable: boolean;
  options: OptionSpec[];
  /** What to fetch before drawing. */
  needs(config: WidgetConfig, context: WidgetContext): Need[];
  /** What to show, from what was fetched. Never throws: missing data becomes a `missing` view. */
  build(config: WidgetConfig, data: WidgetData, context: WidgetContext): View;
}
