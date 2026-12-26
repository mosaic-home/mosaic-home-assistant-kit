/**
 * The Template widget: a card made of blocks (an icon or a face, a title, a big value and its unit, up to three
 * lines, a progress bar, a colour rule), each a small Home Assistant template or plain text. The blocks are sent
 * as ONE template that renders them all as JSON, so a refresh is one round trip; each block's line range in it is
 * kept to tell which block an error came from. A widget written before blocks (one Markdown text) still draws
 * as text.
 */
import { domainOf, primaryAction } from '../entity.ts';
import { clockSinceText, durationText, parseTime, timeText, toNumber } from '../format.ts';
import { textBlocks } from '../markdown.ts';
import type { Need, OptionSpec, TemplateListeners, TemplateResult, WidgetConfig, WidgetContext, WidgetData, WidgetType } from '../types.ts';
import type { Action, Avatar, RichText, Row, Tone, View } from '../view.ts';
import { option } from './common.ts';
import { initialsOf } from './location.ts';

/** The blocks, in the order they are wrapped and shown in an editor. */
export const BLOCKS = ['icon', 'face', 'title', 'value', 'unit', 'rows', 'line1', 'line2', 'line3', 'progress', 'colorRule', 'template'] as const;
export type BlockId = (typeof BLOCKS)[number];

/** Each block's name, for editors and for saying which block an error came from. */
export const BLOCK_LABELS: Record<BlockId, string> = {
  icon: 'Icon',
  face: 'Face',
  title: 'Title',
  value: 'Big value',
  unit: 'Unit',
  rows: 'Rows',
  line1: 'Line 1',
  line2: 'Line 2',
  line3: 'Line 3',
  progress: 'Progress',
  colorRule: 'Colour when…',
  template: 'Text',
};

/** Roles a colour rule can give, besides "#rrggbb", and the tone each one draws in. */
const ROLES: Record<string, Tone> = {
  good: 'success',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  accent: 'accent',
  heat: 'heat',
  cool: 'cool',
  info: 'info',
  on: 'on',
  off: 'off',
  neutral: 'neutral',
  muted: 'unavailable',
};

/** A colour from a choice or a rule: a role's tone, "#rrggbb" (from "#rgb" too), or nothing usable. */
export function textColor(value: string): Tone | string | undefined {
  const v = value.trim().toLowerCase();
  if (v in ROLES) return ROLES[v];
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (!hex) return undefined;
  const h = hex[1]!;
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
}

const jinja = (id: BlockId, placeholder: string, help?: string): OptionSpec => ({
  id,
  label: BLOCK_LABELS[id],
  kind: 'text',
  default: '',
  placeholder,
  multiline: true,
  format: 'jinja',
  ...(help ? { help } : {}),
});

/** A variable name a template can use: letters, digits and underscores, not starting with a digit. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** An entity id as Home Assistant writes them. */
const ENTITY = /^[a-z_][a-z0-9_]*\.[a-z0-9_]+$/;

const OPTIONS: OptionSpec[] = [
  { id: 'starter', label: 'Starter', kind: 'text', default: 'blank' },
  { id: 'variable', label: 'Variable', kind: 'text', default: 'entity', help: 'The name the chosen entity has in the templates' },
  { id: 'variableList', label: 'Several entities', kind: 'boolean', default: false, help: 'The variable is a list of the chosen entities (empty when none are chosen)' },
  jinja('icon', 'mdi:door-open', 'An icon name, such as mdi:door-open'),
  jinja('face', '{{ person }}', "A person's entity id: their picture, or their initials"),
  jinja('title', "{{ state_attr(entity, 'friendly_name') }}"),
  jinja('value', '{{ states(entity) }}', 'A date and time still to come counts down on the widget'),
  jinja('unit', 'km'),
  jinja(
    'rows',
    "[{'title': 'Kitchen', 'chip': 'On', 'tone': 'good'}]",
    'A list of rows as JSON: title, detail, value, chip, tone, picture, since (a date and time)',
  ),
  jinja('line1', 'from home · {{ state_translated(entity) }}'),
  jinja('line2', ''),
  jinja('line3', ''),
  jinja('progress', '{{ states(entity) | float(0) }}', 'A number from 0 to 1, or up to the target'),
  { id: 'target', label: 'Target', kind: 'text', default: '', placeholder: '10', help: 'Full scale for the bar; templates can use it as target' },
  jinja('colorRule', "{{ 'danger' if is_state(entity, 'on') else 'good' }}", 'good, warning, danger, accent, heat, cool or #rrggbb'),
  {
    id: 'tap',
    label: 'Tapping the widget',
    kind: 'choice',
    default: 'refresh',
    choices: [
      { value: 'refresh', label: 'Updates the widget' },
      { value: 'app', label: 'Opens the app' },
      { value: 'action', label: 'Switches the entity (or runs it)' },
    ],
  },
  // The text block: Markdown filling the widget, with its own alignment, size and colour.
  { id: 'template', label: 'Text', kind: 'text', default: '', placeholder: "{{ states('sensor.outside_temperature') }} °C", multiline: true, format: 'jinja' },
  { id: 'markdown', label: 'Markdown', kind: 'boolean', default: true },
  {
    id: 'align',
    label: 'Align',
    kind: 'choice',
    default: 'start',
    choices: [
      { value: 'start', label: 'Left' },
      { value: 'center', label: 'Centre' },
      { value: 'end', label: 'Right' },
    ],
  },
  {
    id: 'valign',
    label: 'Position',
    kind: 'choice',
    default: 'top',
    choices: [
      { value: 'top', label: 'Top' },
      { value: 'middle', label: 'Middle' },
      { value: 'bottom', label: 'Bottom' },
    ],
  },
  {
    id: 'size',
    label: 'Size',
    kind: 'choice',
    default: 'auto',
    choices: [
      { value: 'auto', label: 'Fit' },
      { value: 's', label: 'Small' },
      { value: 'm', label: 'Medium' },
      { value: 'l', label: 'Large' },
      { value: 'xl', label: 'Extra large' },
    ],
  },
  {
    id: 'color',
    label: 'Colour',
    kind: 'choice',
    default: 'text',
    choices: [
      { value: 'text', label: 'Text' },
      { value: 'accent', label: 'Accent' },
      { value: 'success', label: 'Green' },
      { value: 'warning', label: 'Amber' },
      { value: 'danger', label: 'Red' },
      { value: 'info', label: 'Blue' },
      { value: 'heat', label: 'Orange' },
      { value: 'cool', label: 'Sky' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  { id: 'customColor', label: 'Custom colour', kind: 'text', default: '#ffffff', format: 'color', when: { option: 'color', value: 'custom' } },
];

/** A block's source as written (empty when the block isn't used). */
export function blockSource(config: WidgetConfig, id: BlockId): string {
  const value = config.options[id];
  return typeof value === 'string' ? value : '';
}

/** The blocks the widget uses, in order. */
export function usedBlocks(config: WidgetConfig): BlockId[] {
  return BLOCKS.filter((id) => blockSource(config, id).trim() !== '');
}

/** The target as a number, when one is set. */
function targetOf(config: WidgetConfig): number | null {
  const raw = option(config, 'target', '').trim();
  return raw === '' ? null : toNumber(raw);
}

/** The variable the chosen entity is bound to, when there is one (a single entity, not a list). */
function variableOf(config: WidgetConfig): { name: string; entityId: string } | null {
  if (option(config, 'variableList', false)) return null;
  const entityId = config.entities[0];
  const name = option(config, 'variable', 'entity').trim();
  return entityId && ENTITY.test(entityId) && NAME.test(name) ? { name, entityId } : null;
}

/** The line that sets the variable: one entity id, or the list of the chosen ones; null without a usable name. */
function variableLine(config: WidgetConfig): string | null {
  const name = option(config, 'variable', 'entity').trim();
  if (!NAME.test(name)) return null;
  if (option(config, 'variableList', false)) {
    return `{% set ${name} = [${config.entities.filter((id) => ENTITY.test(id)).map((id) => `'${id}'`).join(', ')}] %}`;
  }
  const single = variableOf(config);
  return single ? `{% set ${name} = '${single.entityId}' %}` : null;
}

/** Where a block sits in the wrapped template: its first and last lines (from 1). */
export interface BlockRange {
  block: BlockId;
  first: number;
  last: number;
}

export interface Wrapped {
  template: string;
  ranges: BlockRange[];
}

/** Keys in the wrapped template's JSON for what the face and the tap need besides the blocks. */
const FACE_NAME = '_face_name';
const FACE_PICTURE = '_face_picture';
const FACE_HOME = '_face_home';
const ENTITY_STATE = '_entity_state';
/**
 * Leads the wrapped template's output so Home Assistant keeps it as text. Without it Home Assistant reads the
 * JSON back into a value, and a `tojson` escape pair (an emoji) becomes two lone halves it can't send.
 */
export const WRAP_PREFIX = 'mosaic:';

/**
 * The blocks as ONE template that renders them all as a JSON object, block id to text (trimmed), plus the face's
 * name and picture and the entity's state when the widget needs them. The chosen entity and the target are set as
 * variables first. Null when no block is used.
 */
export function wrapBlocks(config: WidgetConfig, only?: readonly BlockId[]): Wrapped | null {
  const blocks = (only ?? usedBlocks(config)).filter((id) => blockSource(config, id).trim() !== '');
  if (!blocks.length) return null;
  const lines: string[] = [];
  const variable = variableOf(config);
  const binding = variableLine(config);
  if (binding) lines.push(binding);
  const target = targetOf(config);
  if (target !== null) lines.push(`{% set target = ${target} %}`);
  const ranges: BlockRange[] = [];
  for (const id of blocks) {
    lines.push(`{% set mw_${id} %}`);
    const source = blockSource(config, id).replace(/\r\n?/g, '\n').split('\n');
    ranges.push({ block: id, first: lines.length + 1, last: lines.length + source.length });
    lines.push(...source);
    lines.push('{% endset %}');
  }
  const fields = blocks.map((id) => `'${id}': mw_${id} | trim`);
  if (blocks.includes('face')) {
    lines.push('{% set mw_face_id = mw_face | trim %}');
    fields.push(`'${FACE_NAME}': state_attr(mw_face_id, 'friendly_name')`, `'${FACE_PICTURE}': state_attr(mw_face_id, 'entity_picture')`, `'${FACE_HOME}': is_state(mw_face_id, 'home')`);
  }
  if (variable && option<string>(config, 'tap', 'refresh') === 'action') fields.push(`'${ENTITY_STATE}': states(${variable.name})`);
  lines.push(`${WRAP_PREFIX}{{ { ${fields.join(', ')} } | tojson }}`);
  return { template: lines.join('\n'), ranges };
}

/** A short, stable key for a template (FNV-1a, 32 bits, hex), to tell whether stored listeners still belong to it. */
export function templateKey(template: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < template.length; i++) {
    hash ^= template.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** The listeners to keep with a widget for the template it renders now. */
export function listenersFor(config: WidgetConfig, listeners: TemplateListeners): WidgetConfig['listeners'] | undefined {
  const wrapped = wrapBlocks(config);
  return wrapped ? { key: templateKey(wrapped.template), entities: listeners.entities, domains: listeners.domains, all: listeners.all, time: listeners.time } : undefined;
}

/** Home Assistant's error without its "Error rendering template:" lead-in. */
export function cleanError(error: string): string {
  return error.replace(/^Error rendering template:\s*/i, '').trim();
}

/** The block an error came from, when Home Assistant's message names a line of the wrapped template. */
export function errorBlock(error: string, ranges: readonly BlockRange[]): BlockId | undefined {
  const line = /\bline (\d+)/i.exec(error);
  if (!line) return undefined;
  const n = Number(line[1]);
  return ranges.find((r) => n >= r.first && n <= r.last)?.block;
}

/** The rendered blocks, block id to text; null when the answer isn't the JSON object the wrapper makes. */
export function parseBlocks(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.startsWith(WRAP_PREFIX) ? text.slice(WRAP_PREFIX.length) : text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown): string => (value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value)).trim();

/** An icon name from "mdi:door-open" or "door-open"; undefined for anything else. */
function iconName(value: string): string | undefined {
  const name = value.trim().replace(/^mdi:/, '');
  return /^[a-z0-9-]+$/.test(name) ? name : undefined;
}

/** A date and time ("2026-04-14T18:30:00+00:00"), as epoch ms; 0 for anything else. */
function moment(value: string): number {
  return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value) ? parseTime(value) : 0;
}

function tapOf(config: WidgetConfig, entityState: string | undefined): Action {
  const choice = option<string>(config, 'tap', 'refresh');
  if (choice === 'app') return { kind: 'open-app' };
  const variable = variableOf(config);
  // Without the state the template saw there is nothing to base a switch on: the tap only redraws.
  if (choice === 'action' && variable && entityState !== undefined) {
    const action = primaryAction({ entity_id: variable.entityId, state: entityState, attributes: {} }, variable.entityId);
    if (action) return action;
  }
  return { kind: 'refresh' };
}

function pick<T extends string>(value: string, allowed: readonly T[]): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : allowed[0]!;
}

/** The colour chosen in the Colour option, when it isn't the plain text colour. */
function chosenColor(config: WidgetConfig): Tone | string | undefined {
  const chosen = option<string>(config, 'color', 'text');
  if (chosen === 'custom') return textColor(option(config, 'customColor', ''));
  return chosen === 'text' ? undefined : textColor(chosen);
}

/** The whole widget as Markdown text (a widget made before blocks, or one using only the text block). */
function textView(config: WidgetConfig, base: Omit<View, 'status' | 'tone'>, rendered: Record<string, string>, color: Tone | string | undefined): View {
  const look: RichText = {
    blocks: textBlocks(rendered.template ?? '', option(config, 'markdown', true)),
    align: pick(option(config, 'align', 'start'), ['start', 'center', 'end'] as const),
    valign: pick(option(config, 'valign', 'top'), ['top', 'middle', 'bottom'] as const),
    size: pick(option(config, 'size', 'auto'), ['auto', 's', 'm', 'l', 'xl'] as const),
    ...(color ? { color } : {}),
  };
  return { ...base, layout: 'text', title: rendered.title || config.name || '', status: 'ok', tone: typeof color === 'string' && !color.startsWith('#') ? (color as Tone) : 'neutral', text: look };
}

/** One row from the rows block's JSON; null for anything without a title. */
function rowOf(raw: unknown, index: number, context: WidgetContext): Row | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title);
  if (!title) return null;
  const tone = textColor(str(r.tone));
  const picture = str(r.picture);
  const at = parseTime(str(r.since));
  const detail = str(r.detail);
  const since = at > 0 ? clockSinceText(at, context.now, context.locale) : '';
  const said = str(r.chip);
  // Home Assistant leaves some states lower case ("unknown"); a chip reads as a label.
  const chip = said ? said.charAt(0).toUpperCase() + said.slice(1) : '';
  const value = str(r.value);
  const row: Row = {
    id: str(r.id) || `${index}:${title}`,
    title,
    initials: initialsOf(title),
    tone: tone && !tone.startsWith('#') ? (tone as Tone) : 'neutral',
  };
  if (picture) row.picture = { kind: 'url', url: picture };
  if (chip) row.chip = chip;
  if (detail) row.detail = detail;
  if (since) row.since = since;
  if (value) row.value = value;
  const brief = chip || value;
  if (brief) row.brief = brief;
  return row;
}

/** Rows (people, rooms, anything a template lists): drawn as a list of faces with their chips and details. */
function listView(base: Omit<View, 'status' | 'tone'>, text: Record<string, string>, color: Tone | string | undefined, context: WidgetContext): View {
  const parsed = parseBlocks(`{"rows": ${text.rows}}`)?.rows;
  const rows = Array.isArray(parsed) ? parsed.map((raw, i) => rowOf(raw, i, context)).filter((row): row is Row => row !== null) : null;
  const tone: Tone = typeof color === 'string' && !color.startsWith('#') ? (color as Tone) : 'neutral';
  if (!rows) return { ...base, layout: 'list', status: 'unavailable', tone: 'warning', icon: 'alert-circle-outline', value: '!', message: 'Rows: not a JSON list' };
  const summary = text.value ? `${text.value}${text.unit ? ` ${text.unit}` : ''}` : undefined;
  return {
    ...base,
    layout: 'list',
    status: 'ok',
    tone,
    ...(summary ? { value: summary, subtitle: summary } : {}),
    ...(typeof color === 'string' && color.startsWith('#') ? { color } : {}),
    rows,
    ...(rows.length ? {} : { message: 'Nothing to show' }),
  };
}

/** What the widget shows from its rendered blocks. */
export function blocksView(config: WidgetConfig, rendered: Record<string, unknown>, context: WidgetContext): View {
  const text: Record<string, string> = {};
  for (const id of BLOCKS) text[id] = str(rendered[id]);
  const rule = text.colorRule ? textColor(text.colorRule) : undefined;
  const color = rule ?? chosenColor(config);
  const base: Omit<View, 'status' | 'tone'> = {
    type: 'template',
    layout: 'value',
    title: text.title || config.name || '',
    icon: iconName(text.icon ?? '') ?? 'code-braces',
    controls: [],
    tap: tapOf(config, rendered[ENTITY_STATE] === undefined ? undefined : str(rendered[ENTITY_STATE])),
  };
  const lines = [text.line1, text.line2, text.line3].filter((line): line is string => Boolean(line));
  if (text.rows) return listView(base, text, color, context);
  if (text.template && !text.value && !lines.length) return textView(config, base, text, color);
  const view: View = { ...base, status: 'ok', tone: typeof color === 'string' && !color.startsWith('#') ? (color as Tone) : 'neutral' };
  if (typeof color === 'string' && color.startsWith('#')) view.color = color;
  if (text.face) {
    const name = str(rendered[FACE_NAME]) || text.face;
    const picture = str(rendered[FACE_PICTURE]);
    const avatar: Avatar = { initials: initialsOf(name), badge: rendered[FACE_HOME] === true ? 'home' : 'map-marker', ...(picture ? { picture: { kind: 'url', url: picture } } : {}) };
    view.avatar = avatar;
  }
  const value = text.value ?? '';
  const at = moment(value);
  if (at > context.now) {
    // A moment still to come counts down on the widget by itself, between refreshes.
    view.countdown = at;
    view.value = durationText((at - context.now) / 1000);
  } else if (at > 0) {
    view.value = timeText(at, context.locale);
  } else if (value) {
    view.value = value;
  }
  if (text.unit && view.value && !view.countdown) view.unit = text.unit;
  if (lines.length) {
    view.detail = lines[0];
    view.lines = lines;
  }
  const progress = text.progress ? toNumber(text.progress) : null;
  if (progress !== null) {
    const target = targetOf(config);
    const fraction = target !== null && target > 0 ? progress / target : progress;
    view.progress = Math.min(1, Math.max(0, fraction));
  }
  return view;
}

/** The label of the one entity the widget's starter reads, while none is chosen; null when nothing is missing. */
function needsEntity(config: WidgetConfig): string | null {
  const starter = STARTERS.find((s) => s.id === option<string>(config, 'starter', 'blank'));
  if (!starter?.entity || starter.entity.many || config.entities.length) return null;
  // Only while the starter's own variable is still the one the templates use.
  return option<string>(config, 'variable', 'entity') === starter.entity.variable ? starter.entity.label.toLowerCase() : null;
}

export const template: WidgetType = {
  id: 'template',
  name: 'Template',
  description: 'Your own card from Home Assistant templates: a value, lines, a bar and a colour',
  icon: 'code-braces',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: OPTIONS,
  needs: (config): Need[] => {
    const wrapped = wrapBlocks(config);
    if (!wrapped || needsEntity(config)) return [];
    const stored = config.listeners;
    const listeners = stored && stored.key === templateKey(wrapped.template) ? { entities: stored.entities, domains: stored.domains, all: stored.all, time: stored.time } : undefined;
    return [{ kind: 'template', id: 'blocks', template: wrapped.template, ...(listeners ? { listeners } : {}) }];
  },
  build: (config: WidgetConfig, data: WidgetData, context: WidgetContext): View => {
    const fallback = {
      type: 'template',
      layout: 'value' as const,
      title: config.name ?? '',
      icon: 'code-braces',
      controls: [],
      tap: tapOf(config, undefined),
    };
    const wrapped = wrapBlocks(config);
    const wanted = needsEntity(config);
    if (wanted) return { ...fallback, status: 'missing', tone: 'neutral', tap: { kind: 'open-app' }, message: `Choose: ${wanted}` };
    if (!wrapped) return { ...fallback, status: 'missing', tone: 'neutral', tap: { kind: 'open-app' }, message: 'Add a block' };
    const result = data.responses?.blocks as TemplateResult | undefined;
    if (!result) return { ...fallback, status: 'unavailable', tone: 'unavailable', message: "Can't reach Home Assistant" };
    if ('error' in result && result.failed) {
      // Home Assistant failed, not the template: say so, show its words, and a tap tries again.
      const message = result.error.trim() || "Home Assistant couldn't answer";
      return { ...fallback, title: 'Home Assistant error', icon: 'alert-circle-outline', status: 'unavailable', tone: 'warning', value: '!', detail: message, message, tap: { kind: 'refresh' } };
    }
    if ('error' in result) {
      const error = cleanError(result.error);
      const block = errorBlock(error, wrapped.ranges);
      const message = block ? `${BLOCK_LABELS[block]}: ${error}` : error;
      return { ...fallback, icon: 'alert-circle-outline', status: 'unavailable', tone: 'warning', value: '!', detail: message, message };
    }
    const rendered = parseBlocks(result.text);
    if (!rendered) return { ...fallback, icon: 'alert-circle-outline', status: 'unavailable', tone: 'warning', value: '!', message: "Home Assistant's answer couldn't be read" };
    return blocksView(config, rendered, context);
  },
};

/** The entity a starter asks for, and the name it has in the starter's templates. */
export interface StarterEntity {
  variable: string;
  label: string;
  domains: string[];
  /** Device classes that fit best ("energy"), for picking a first entity. */
  deviceClasses?: string[];
  /** A short note under the picker (what kind of entity fits). */
  hint?: string;
  /** Several entities, as a list (empty when none are chosen, which the starter reads as "all"). */
  many?: boolean;
}

/** The chosen people, or every person when none are chosen. */
const PEOPLE = '(expand(people) if people else states.person)';

export interface Starter {
  id: string;
  name: string;
  entity?: StarterEntity;
  /** The blocks and options it sets; every other block starts empty. */
  options: Record<string, string>;
}

const OPEN_LIST = "states.binary_sensor | selectattr('state', 'eq', 'on') | selectattr('attributes.device_class', 'defined') | selectattr('attributes.device_class', 'in', ['door', 'window', 'garage_door']) | list";
const SUN_UP = "is_state('sun.sun', 'above_horizon')";
const AT = (attr: string) => `as_timestamp(state_attr('sun.sun', '${attr}'))`;
/** The timestamp of the next sunset while the sun is up, else of the next sunrise. */
const SUN_NEXT = `(${AT('next_setting')} if ${SUN_UP} else ${AT('next_rising')})`;

/** Ready-made cards: pick one, choose its entity, done. */
export const STARTERS: readonly Starter[] = [
  {
    id: 'person',
    name: 'Where someone is',
    entity: { variable: 'people', label: 'People (everyone when none are chosen)', domains: ['person'], many: true },
    options: {
      icon: 'mdi:account-group',
      title: 'People',
      value: `{{ ${PEOPLE} | selectattr('state', 'eq', 'home') | list | count }}`,
      unit: 'home',
      rows: [
        '{%- set ns = namespace(rows=[]) -%}',
        `{%- for p in ${PEOPLE} | sort(attribute='name') -%}`,
        '{%- set d = distance(p.entity_id) -%}',
        '{%- set ns.rows = ns.rows + [{',
        "  'id': p.entity_id,",
        "  'title': p.name,",
        "  'picture': p.attributes.entity_picture | default(''),",
        "  'chip': state_translated(p.entity_id),",
        "  'tone': 'good' if p.state == 'home' else 'off' if p.state == 'not_home' else 'muted' if p.state in ['unknown', 'unavailable'] else 'info',",
        "  'detail': ('%.1f UNIT' | format(d)) if p.state == 'not_home' and d is number else '',",
        "  'since': p.last_changed.isoformat()",
        '}] -%}',
        '{%- endfor -%}',
        '{{ ns.rows | tojson }}',
      ].join('\n'),
      tap: 'refresh',
    },
  },
  {
    id: 'openings',
    name: 'Open doors and windows',
    options: {
      icon: `{{ 'mdi:door-open' if (${OPEN_LIST} | count) > 0 else 'mdi:door-closed' }}`,
      title: 'Open now',
      value: `{% set n = ${OPEN_LIST} | count %}{{ n if n > 0 else 'All closed' }}`,
      unit: `{{ 'open' if (${OPEN_LIST} | count) > 0 else '' }}`,
      line1: `{{ ${OPEN_LIST} | map(attribute='name') | join(' · ') }}`,
      line2: `{{ 'Sun has set' if (${OPEN_LIST} | count) > 0 and is_state('sun.sun', 'below_horizon') else '' }}`,
      colorRule: `{% set n = ${OPEN_LIST} | count %}{{ ('danger' if is_state('sun.sun', 'below_horizon') else 'warning') if n > 0 else 'good' }}`,
      tap: 'refresh',
    },
  },
  {
    id: 'sun',
    name: 'Sunset countdown',
    options: {
      icon: `{{ 'mdi:weather-sunset-down' if ${SUN_UP} else 'mdi:weather-sunset-up' }}`,
      title: `{{ 'Sunset' if ${SUN_UP} else 'Sunrise' }}`,
      // The big value is the clock time of the next sunset or sunrise; the time left is a line in hours and minutes
      // (whole minutes, rounded up), fresh at each refresh. The other event follows on the second line.
      value: `{{ (${SUN_NEXT}) | timestamp_custom('%H:%M') }}`,
      line1: `{% set m = [((${SUN_NEXT} - now().timestamp()) / 60) | round(0, 'ceil') | int, 1] | max %}in {{ (m // 60) ~ ' h ' if m >= 60 else '' }}{{ m % 60 }} min`,
      line2: `{{ 'Sunrise' if ${SUN_UP} else 'Sunset' }} {{ (${AT('next_rising')} if ${SUN_UP} else ${AT('next_setting')}) | timestamp_custom('%H:%M') }}`,
      progress: `{% set dawn = ${AT('next_rising')} %}{% set dusk = ${AT('next_setting')} %}{% set end = dusk if ${SUN_UP} else dawn %}{% set start = (dawn if ${SUN_UP} else dusk) - 86400 %}{{ ((now().timestamp() - start) / (end - start)) | round(3) }}`,
      colorRule: `{{ 'heat' if ${SUN_UP} else 'cool' }}`,
      tap: 'refresh',
    },
  },
  {
    id: 'energy',
    name: 'Energy today',
    entity: { variable: 'sensor', label: 'Energy sensor', hint: 'Choose a daily total', domains: ['sensor'], deviceClasses: ['energy'] },
    options: {
      icon: 'mdi:lightning-bolt',
      title: "{{ state_attr(sensor, 'friendly_name') }}",
      value: '{{ states(sensor) | float(0) | round(1) }}',
      unit: "{{ state_attr(sensor, 'unit_of_measurement') }}",
      line1: "Target {{ target }} {{ state_attr(sensor, 'unit_of_measurement') }}",
      progress: '{{ states(sensor) | float(0) }}',
      target: '10',
      colorRule: "{{ 'warning' if states(sensor) | float(0) > target else 'good' }}",
      tap: 'refresh',
    },
  },
  { id: 'blank', name: 'Blank', options: { tap: 'refresh' } },
];

/** A Template widget made from a starter, for an entity when it takes one; distances in the home's unit. */
export function starterConfig(id: string, entities: string[] = [], context?: Pick<WidgetContext, 'lengthUnit'>): WidgetConfig {
  const starter = STARTERS.find((s) => s.id === id) ?? STARTERS[STARTERS.length - 1]!;
  const options: Record<string, string | boolean> = {};
  for (const spec of OPTIONS) options[spec.id] = spec.default as string | boolean;
  Object.assign(options, starter.options, { starter: starter.id, variable: starter.entity?.variable ?? 'entity', variableList: Boolean(starter.entity?.many) });
  // Home Assistant's distance() answers in the home's own length unit.
  const unit = context?.lengthUnit === 'mi' ? 'mi' : 'km';
  if (typeof options.rows === 'string') options.rows = options.rows.split('UNIT').join(unit);
  const fitting = starter.entity ? entities.filter((e) => starter.entity!.domains.includes(domainOf(e))) : [];
  return { type: 'template', entities: starter.entity?.many ? fitting : fitting.slice(0, 1), options };
}
