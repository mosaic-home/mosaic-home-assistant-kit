import { attr, attrString, canToggle, domainOf, iconOf, isOn, isUnavailable, nameOf, stateText, toneOf, weatherIcon } from '../entity.ts';
import {
  agoText,
  dayText,
  decimalsFor,
  numberText,
  parseTime,
  percentText,
  temperatureText,
  timeText,
  toNumber,
  whenText,
} from '../format.ts';
import { textBlocks } from '../markdown.ts';
import type { Answer, EntityState, Need, TemplateResult, WidgetConfig, WidgetData, WidgetType } from '../types.ts';
import type { Day, RichText, Row, Series, Tone } from '../view.ts';
import { baseView, option, service, stateNeeds, tapAction, tapOption, withEntity } from './common.ts';
import { entityRow, valueOf } from './controls.ts';
import { initialsOf } from './location.ts';

export const sensor: WidgetType = {
  id: 'sensor',
  name: 'Sensor',
  description: 'One reading, big: temperature, humidity, power, anything',
  icon: 'gauge',
  entities: { domains: ['sensor', 'binary_sensor', 'input_text', 'input_datetime', 'sun', 'update', 'event'], count: 'one', label: 'Sensor' },
  size: { width: 1, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    { id: 'updated', label: 'Show when it last changed', kind: 'boolean', default: false },
    tapOption('refresh'),
  ],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('sensor', 'value', config, data, (entityId, state) => {
      const view = baseView('sensor', 'value', config, entityId, state);
      const changed = parseTime(state.last_changed);
      let value = valueOf(state, context.locale);
      if (attrString(state, 'device_class') === 'timestamp') {
        const at = parseTime(state.state);
        if (at) value = { value: timeText(at, context.locale) };
      }
      // Percentages (humidity, battery, a tank's level) read best as a ring.
      const number = toNumber(state.state);
      const percent = attrString(state, 'unit_of_measurement') === '%' && number !== null && number >= 0 && number <= 100;
      return {
        ...view,
        ...value,
        ...(percent ? { gauge: { value: number, min: 0, max: 100 } } : {}),
        ...(option(config, 'updated', false) && changed ? { detail: agoText(changed, context.now) } : {}),
      };
    }),
};

/** Up to `buckets` averages over the history, for a line that fits a widget. */
export function seriesOf(history: [number, string][], now: number, hours: number, buckets = 48): number[] {
  const start = now - hours * 3_600_000;
  const width = (now - start) / buckets;
  const sums = new Array<number>(buckets).fill(0);
  const counts = new Array<number>(buckets).fill(0);
  let last: number | null = null;
  for (const [at, raw] of history) {
    const value = toNumber(raw);
    if (value === null) continue;
    if (at < start) {
      last = value;
      continue;
    }
    const index = Math.min(buckets - 1, Math.floor((at - start) / width));
    sums[index]! += value;
    counts[index]! += 1;
  }
  const points: number[] = [];
  for (let i = 0; i < buckets; i++) {
    if (counts[i]) last = sums[i]! / counts[i]!;
    if (last !== null) points.push(last);
  }
  return points;
}

export const graph: WidgetType = {
  id: 'graph',
  name: 'Graph',
  description: 'A sensor over the last hours or days',
  icon: 'chart-line',
  entities: { domains: ['sensor', 'input_number', 'number', 'counter'], count: 'one', label: 'Sensor' },
  size: { width: 2, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [
    {
      id: 'hours',
      label: 'Period',
      kind: 'choice',
      default: '24',
      choices: [
        { value: '3', label: '3 hours' },
        { value: '12', label: '12 hours' },
        { value: '24', label: '24 hours' },
        { value: '72', label: '3 days' },
        { value: '168', label: 'A week' },
      ],
    },
    tapOption('refresh'),
  ],
  needs: (config) => {
    const entityId = config.entities[0];
    if (!entityId) return [];
    return [
      { kind: 'state', entityId },
      { kind: 'history', entityId, hours: Number(option(config, 'hours', '24')) || 24 },
    ];
  },
  build: (config, data, context) =>
    withEntity('graph', 'chart', config, data, (entityId, state) => {
      const view = baseView('graph', 'chart', config, entityId, state);
      const hours = Number(option(config, 'hours', '24')) || 24;
      let points = seriesOf(data.history?.[entityId] ?? [], context.now, hours);
      const label = hours >= 48 && hours % 24 === 0 ? `${hours / 24} days` : `${hours} h`;
      // No changes recorded in the period: the reading held steady at its current value.
      const current = toNumber(state.state);
      const steady = points.length <= 1 && current !== null;
      if (steady) points = [current, current];
      let series: Series | undefined;
      let detail: string | undefined;
      if (steady) {
        series = { points, min: current - 1, max: current + 1, label };
        detail = `Steady · ${label}`;
      } else if (points.length > 1) {
        const min = Math.min(...points);
        const max = Math.max(...points);
        series = { points, min, max, label };
        const unit = attrString(state, 'unit_of_measurement') ?? '';
        const decimals = decimalsFor(max - min || max);
        detail = `${numberText(min, context.locale, decimals)}–${numberText(max, context.locale, decimals)}${unit ? ` ${unit}` : ''} · ${label}`;
      }
      return { ...view, ...valueOf(state, context.locale), ...(series ? { series } : {}), ...(detail ? { detail } : {}) };
    }),
};

interface ForecastEntry {
  datetime?: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  precipitation_probability?: number;
}

function forecastOf(response: unknown, entityId: string): ForecastEntry[] {
  if (!response || typeof response !== 'object') return [];
  const byEntity = (response as Record<string, unknown>)[entityId];
  const forecast = byEntity && typeof byEntity === 'object' ? (byEntity as { forecast?: unknown }).forecast : undefined;
  return Array.isArray(forecast) ? (forecast as ForecastEntry[]) : [];
}

const SKY: Record<string, string> = {
  sunny: '#ffc857',
  'clear-night': '#7d8cff',
  partlycloudy: '#ffd98a',
  cloudy: '#9fb0c8',
  fog: '#b8c2cc',
  rainy: '#4fa8f7',
  pouring: '#3d7fe0',
  'lightning-rainy': '#a083ff',
  lightning: '#b388ff',
  snowy: '#d6ecff',
  'snowy-rainy': '#a9d4f5',
  hail: '#c5d8ea',
  windy: '#8fd3c7',
  'windy-variant': '#8fd3c7',
  exceptional: '#ff8a65',
};

/** The colour of the sky for a weather condition, for the widget's glow. */
export function skyColour(condition: string): string {
  return SKY[condition] ?? '#9fb0c8';
}

export const weather: WidgetType = {
  id: 'weather',
  name: 'Weather',
  description: 'Now and the coming days or hours',
  icon: 'weather-partly-cloudy',
  entities: { domains: ['weather'], count: 'one', label: 'Weather' },
  size: { width: 4, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    {
      id: 'forecast',
      label: 'Forecast',
      kind: 'choice',
      default: 'daily',
      choices: [
        { value: 'daily', label: 'Days' },
        { value: 'hourly', label: 'Hours' },
        { value: 'none', label: 'None' },
      ],
    },
    tapOption('refresh'),
  ],
  needs: (config) => {
    const entityId = config.entities[0];
    if (!entityId) return [];
    const kind = option<string>(config, 'forecast', 'daily');
    return [
      { kind: 'state', entityId },
      ...(kind === 'none' ? [] : [{ kind: 'service' as const, id: 'forecast', domain: 'weather', service: 'get_forecasts', data: { entity_id: entityId, type: kind } }]),
    ];
  },
  build: (config, data, context) =>
    withEntity('weather', 'forecast', config, data, (entityId, state) => {
      const view = baseView('weather', 'forecast', config, entityId, state);
      const unit = attrString(state, 'temperature_unit') ?? context.temperatureUnit;
      const temperature = toNumber(attr(state, 'temperature'));
      const humidity = toNumber(attr(state, 'humidity'));
      const hourly = option<string>(config, 'forecast', 'daily') === 'hourly';
      const days: Day[] = forecastOf(data.responses?.forecast, entityId)
        .slice(0, 6)
        .map((entry) => {
          const at = parseTime(entry.datetime);
          return {
            label: hourly ? timeText(at, context.locale) : dayText(at, context.now, context.locale),
            icon: weatherIcon(entry.condition),
            high: temperatureText(toNumber(entry.temperature), unit, context.locale),
            low: entry.templow !== undefined ? temperatureText(toNumber(entry.templow), unit, context.locale) : '',
            ...(typeof entry.precipitation_probability === 'number' && entry.precipitation_probability > 0
              ? { precipitation: percentText(entry.precipitation_probability / 100, context.locale) }
              : {}),
          };
        });
      return {
        ...view,
        glow: skyColour(state.state),
        subtitle: stateText(state),
        value: temperatureText(temperature, unit, context.locale),
        ...(humidity !== null ? { detail: `Humidity ${percentText(humidity / 100, context.locale)}` } : {}),
        tone: 'neutral',
        days,
      };
    }),
};

export const camera: WidgetType = {
  id: 'camera',
  name: 'Camera',
  description: 'A camera’s picture, updated with the widget',
  icon: 'cctv',
  entities: { domains: ['camera', 'image'], count: 'one', label: 'Camera' },
  size: { width: 3, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [
    { id: 'name', label: 'Show the name', kind: 'boolean', default: true },
    tapOption('refresh'),
  ],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('camera', 'picture', config, data, (entityId, state) => {
      const view = baseView('camera', 'picture', config, entityId, state);
      const image = domainOf(entityId) === 'image' ? attrString(state, 'entity_picture') : null;
      return {
        ...view,
        ...(option(config, 'name', true) ? {} : { title: '' }),
        detail: timeText(context.now, context.locale),
        picture: image ? { kind: 'url', url: image } : { kind: 'camera', entityId },
        tap: tapAction(config, undefined),
      };
    }),
};

export const group: WidgetType = {
  id: 'group',
  name: 'Several entities',
  description: 'A list of entities with their states and switches: a room, a floor, a set',
  icon: 'view-list',
  entities: { domains: [], count: 'many', label: 'Entities', max: 12 },
  size: { width: 3, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [{ id: 'title', label: 'Title', kind: 'text', default: '', placeholder: 'Living room' }],
  needs: stateNeeds,
  build: (config, data, context) => {
    const rows = config.entities.map((entityId) => entityRow(entityId, data.states[entityId] ?? null, context.locale));
    const on = config.entities.filter((id) => canToggle(id) && isOn(data.states[id])).length;
    return {
      type: 'group',
      layout: 'list',
      status: rows.length ? 'ok' : 'missing',
      title: config.name || option(config, 'title', '') || 'Entities',
      icon: 'view-list',
      tone: on ? 'on' : 'neutral',
      value: on ? `${on} on` : undefined,
      rows,
      controls: [],
      tap: { kind: 'refresh' },
      ...(rows.length ? {} : { message: 'Choose what to show' }),
    };
  },
};

export const people: WidgetType = {
  id: 'people',
  name: 'People',
  description: 'Who is home, and where everyone else is',
  icon: 'account-group',
  entities: { domains: ['person'], count: 'many', label: 'People (all when none are chosen)', max: 12 },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [{ id: 'title', label: 'Title', kind: 'text', default: '', placeholder: 'Family' }],
  needs: (config) => (config.entities.length ? stateNeeds(config) : [{ kind: 'domain', domain: 'person' }]),
  build: (config, data) => {
    const states = config.entities.length
      ? config.entities.map((id) => data.states[id] ?? null).filter((s): s is EntityState => s !== null)
      : (data.domains?.person ?? []);
    const rows: Row[] = states.map((state) => {
      const picture = attrString(state, 'entity_picture');
      return {
        id: state.entity_id,
        icon: iconOf(state, state.entity_id),
        title: nameOf(state, state.entity_id),
        value: stateText(state),
        brief: stateText(state),
        tone: toneOf(state, state.entity_id),
        // Drawn as faces: the photo, or the initials without one.
        initials: initialsOf(nameOf(state, state.entity_id)),
        ...(picture ? { picture: { kind: 'url' as const, url: picture } } : {}),
      };
    });
    const home = states.filter((s) => s.state === 'home').length;
    return {
      type: 'people',
      layout: 'list',
      status: rows.length ? 'ok' : 'missing',
      title: config.name || option(config, 'title', '') || 'People',
      icon: home ? 'home-account' : 'account-group',
      tone: home ? 'success' : 'off',
      value: states.length ? `${home} home` : '–',
      rows,
      controls: [],
      tap: { kind: 'refresh' },
      ...(rows.length ? {} : { message: 'No people in Home Assistant' }),
    };
  },
};

interface TodoItem {
  uid?: string;
  summary?: string;
  status?: string;
  due?: string;
}

export const todo: WidgetType = {
  id: 'todo',
  name: 'To-do list',
  description: 'A shopping or to-do list: tick items off from the home screen',
  icon: 'clipboard-list',
  entities: { domains: ['todo'], count: 'one', label: 'List' },
  size: { width: 2, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [tapOption('app')],
  needs: (config) => {
    const entityId = config.entities[0];
    if (!entityId) return [];
    return [
      { kind: 'state', entityId },
      { kind: 'service', id: 'items', domain: 'todo', service: 'get_items', data: { entity_id: entityId, status: 'needs_action' } },
    ];
  },
  build: (config, data, context) =>
    withEntity('todo', 'list', config, data, (entityId, state) => {
      const view = baseView('todo', 'list', config, entityId, state);
      const response = data.responses?.items as Record<string, { items?: TodoItem[] }> | undefined;
      const items = response?.[entityId]?.items ?? [];
      const rows: Row[] = items.map((item, i) => {
        const due = parseTime(item.due);
        return {
          id: item.uid ?? String(i),
          icon: 'checkbox-blank-circle-outline',
          title: item.summary ?? '',
          ...(due ? { detail: whenText(due, context.now, context.locale, item.due?.length === 10) } : {}),
          ...(item.uid ? { action: service('todo', 'update_item', { entity_id: entityId, item: item.uid, status: 'completed' }) } : {}),
        };
      });
      const count = toNumber(state.state) ?? rows.length;
      return {
        ...view,
        value: count === 1 ? '1 item' : `${count} items`,
        tone: count ? 'accent' : 'off',
        rows,
        ...(rows.length || isUnavailable(state) ? {} : { message: 'Nothing to do' }),
      };
    }),
};

interface CalendarEvent {
  start?: string;
  end?: string;
  summary?: string;
  location?: string;
}

export const calendar: WidgetType = {
  id: 'calendar',
  name: 'Calendar',
  description: 'What’s coming up in one or more calendars',
  icon: 'calendar',
  entities: { domains: ['calendar'], count: 'many', label: 'Calendars', max: 8 },
  size: { width: 3, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [
    {
      id: 'days',
      label: 'Look ahead',
      kind: 'choice',
      default: '7',
      choices: [
        { value: '1', label: 'Today' },
        { value: '3', label: '3 days' },
        { value: '7', label: 'A week' },
        { value: '30', label: 'A month' },
      ],
    },
    tapOption('refresh'),
  ],
  needs: (config) =>
    config.entities.length
      ? [
          {
            kind: 'service',
            id: 'events',
            domain: 'calendar',
            service: 'get_events',
            data: { entity_id: config.entities, duration: { hours: (Number(option(config, 'days', '7')) || 7) * 24 } },
          },
        ]
      : [],
  build: (config, data, context) => {
    const response = (data.responses?.events ?? {}) as Record<string, { events?: CalendarEvent[] }>;
    const events = config.entities
      .flatMap((id) => (response[id]?.events ?? []).map((event) => ({ event, calendar: id })))
      .map(({ event, calendar: id }) => ({ event, id, start: parseTime(event.start) }))
      .filter((e) => e.start > 0)
      .sort((a, b) => a.start - b.start);
    const rows: Row[] = events.slice(0, 12).map(({ event, start }, i) => {
      const allDay = (event.start ?? '').length === 10;
      return {
        id: `${start}-${i}`,
        icon: 'calendar',
        title: event.summary ?? 'Event',
        detail: [whenText(start, context.now, context.locale, allDay), event.location].filter(Boolean).join(' · '),
      };
    });
    const next = events[0];
    return {
      type: 'calendar',
      layout: 'list',
      status: config.entities.length ? 'ok' : 'missing',
      title: config.name || (config.entities.length === 1 ? nameOf(null, config.entities[0]!) : 'Calendar'),
      icon: 'calendar',
      tone: next ? 'accent' : 'off',
      value: next ? (next.event.summary ?? 'Event') : 'Nothing planned',
      ...(next ? { detail: whenText(next.start, context.now, context.locale, (next.event.start ?? '').length === 10) } : {}),
      rows,
      controls: [],
      tap: tapAction(config, undefined),
      ...(config.entities.length ? (rows.length ? {} : { message: 'Nothing planned' }) : { message: 'Choose calendars' }),
    };
  },
};

export const assist: WidgetType = {
  id: 'assist',
  name: 'Ask the assistant',
  description: 'A question or command of your own; tap to ask, the answer shows on the widget',
  icon: 'message-text-outline',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [{ id: 'prompt', label: 'What to ask', kind: 'text', default: '', placeholder: 'Which lights are on?', multiline: true }],
  needs: () => [{ kind: 'answer' }],
  build: (config, data, context) => {
    const prompt = option(config, 'prompt', '').trim();
    const answer = data.responses?.answer as Answer | undefined;
    return {
      type: 'assist',
      layout: 'answer',
      status: prompt ? 'ok' : 'missing',
      title: config.name || prompt || 'Ask the assistant',
      icon: 'message-text-outline',
      tone: answer?.failed ? 'warning' : 'accent',
      ...(answer ? { value: answer.text, detail: agoText(answer.at, context.now) } : {}),
      controls: [],
      ...(prompt ? { tap: { kind: 'assist' as const, text: prompt } } : { tap: { kind: 'open-app' as const }, message: 'Write what to ask' }),
    };
  },
};

/** Entities of a domain that match, as rows, for the summary widgets. */
function matching(data: WidgetData, domain: string, keep: (state: EntityState) => boolean): EntityState[] {
  return (data.domains?.[domain] ?? []).filter(keep);
}

export const batteries: WidgetType = {
  id: 'batteries',
  name: 'Batteries',
  description: 'Devices running low, lowest first',
  icon: 'battery-alert',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [{ id: 'below', label: 'Show below', kind: 'number', default: 30, min: 5, max: 100, step: 5, unit: '%' }],
  needs: () => [{ kind: 'domain', domain: 'sensor' }],
  build: (config, data, context) => {
    const below = option(config, 'below', 30);
    const low = matching(data, 'sensor', (s) => attrString(s, 'device_class') === 'battery' && (toNumber(s.state) ?? 101) < below).sort(
      (a, b) => (toNumber(a.state) ?? 0) - (toNumber(b.state) ?? 0),
    );
    const rows: Row[] = low.map((state) => {
      const level = toNumber(state.state) ?? 0;
      return {
        id: state.entity_id,
        icon: level < 10 ? 'battery-alert-variant-outline' : 'battery-low',
        title: nameOf(state, state.entity_id),
        value: percentText(level / 100, context.locale),
        tone: level < 10 ? 'danger' : 'warning',
      };
    });
    return {
      type: 'batteries',
      layout: 'list',
      status: 'ok',
      title: config.name || 'Batteries',
      icon: rows.length ? 'battery-alert' : 'battery-check',
      tone: rows.length ? 'warning' : 'success',
      value: rows.length ? `${rows.length} low` : 'All fine',
      rows,
      controls: [],
      tap: { kind: 'refresh' },
      ...(rows.length ? {} : { message: `Every battery is above ${below}%` }),
    };
  },
};

export const lightsOn: WidgetType = {
  id: 'lights-on',
  name: 'Lights on',
  description: 'Which lights are on, with one button to turn them all off',
  icon: 'lightbulb-group',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [],
  needs: () => [{ kind: 'domain', domain: 'light' }],
  build: (config, data, context) => {
    const on = matching(data, 'light', (s) => s.state === 'on');
    const rows = on.map((state) => entityRow(state.entity_id, state, context.locale));
    return {
      type: 'lights-on',
      layout: 'list',
      status: 'ok',
      title: config.name || 'Lights on',
      icon: on.length ? 'lightbulb-group' : 'lightbulb-group-off',
      tone: on.length ? 'on' : 'off',
      value: on.length ? String(on.length) : 'None',
      rows,
      controls: on.length
        ? [{ id: 'all-off', icon: 'lightbulb-group-off', label: 'All off', action: service('light', 'turn_off', { entity_id: on.map((s) => s.entity_id) }) }]
        : [],
      tap: { kind: 'refresh' },
      ...(on.length ? {} : { message: 'Every light is off' }),
    };
  },
};

const OPENINGS = new Set(['door', 'window', 'garage_door', 'opening']);

export const openings: WidgetType = {
  id: 'openings',
  name: 'Doors and windows',
  description: 'Which doors and windows are open',
  icon: 'door-open',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [],
  needs: () => [{ kind: 'domain', domain: 'binary_sensor' }],
  build: (config, data, context) => {
    const open = matching(data, 'binary_sensor', (s) => OPENINGS.has(attrString(s, 'device_class') ?? '') && s.state === 'on');
    const rows: Row[] = open.map((state) => {
      const changed = parseTime(state.last_changed);
      return {
        id: state.entity_id,
        icon: iconOf(state, state.entity_id),
        title: nameOf(state, state.entity_id),
        value: changed ? agoText(changed, context.now) : 'Open',
        tone: 'warning',
      };
    });
    return {
      type: 'openings',
      layout: 'list',
      status: 'ok',
      title: config.name || 'Doors and windows',
      icon: open.length ? 'door-open' : 'door-closed-lock',
      tone: open.length ? 'warning' : 'success',
      value: open.length ? `${open.length} open` : 'All closed',
      rows,
      controls: [],
      tap: { kind: 'refresh' },
      ...(open.length ? {} : { message: 'Everything is closed' }),
    };
  },
};

/** Tones a template's colour can name, besides "#rrggbb". */
const TEXT_TONES: readonly Tone[] = ['accent', 'on', 'off', 'heat', 'cool', 'success', 'warning', 'danger', 'info', 'neutral'];

/** A colour from a choice or a colour rule's result: a tone name, "#rgb"/"#rrggbb", or nothing usable. */
export function textColor(value: string): Tone | string | undefined {
  const v = value.trim().toLowerCase();
  if ((TEXT_TONES as readonly string[]).includes(v)) return v;
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (!hex) return undefined;
  const h = hex[1]!;
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
}

const templateOf = (config: WidgetConfig): string => option(config, 'template', '');
const colorRuleOf = (config: WidgetConfig): string => option(config, 'colorRule', '').trim();

export const template: WidgetType = {
  id: 'template',
  name: 'Template',
  description: 'Your own text from a Home Assistant template, with Markdown, alignment and colour',
  icon: 'code-braces',
  entities: { domains: [], count: 'none', label: '' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    { id: 'template', label: 'Template', kind: 'text', default: '', placeholder: "{{ states('sensor.outside_temperature') }} °C", multiline: true, format: 'jinja' },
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
    {
      id: 'colorRule',
      label: 'Colour rule',
      kind: 'text',
      default: '',
      placeholder: "{{ 'danger' if states('sensor.outside_temperature') | float(0) > 25 else 'success' }}",
      multiline: true,
      format: 'jinja',
      help: 'A colour name or #rrggbb; empty uses Colour',
    },
    {
      id: 'tap',
      label: 'Tapping the widget',
      kind: 'choice',
      default: 'refresh',
      choices: [
        { value: 'refresh', label: 'Updates the widget' },
        { value: 'app', label: 'Opens the app' },
      ],
    },
  ],
  needs: (config) => {
    const needs: Need[] = [];
    if (templateOf(config).trim()) needs.push({ kind: 'template', id: 'text', template: templateOf(config) });
    if (colorRuleOf(config)) needs.push({ kind: 'template', id: 'color', template: colorRuleOf(config) });
    return needs;
  },
  build: (config, data) => {
    const base = {
      type: 'template',
      layout: 'text' as const,
      title: config.name ?? '',
      icon: 'code-braces',
      controls: [],
      tap: option<string>(config, 'tap', 'refresh') === 'app' ? ({ kind: 'open-app' } as const) : ({ kind: 'refresh' } as const),
    };
    if (!templateOf(config).trim()) return { ...base, status: 'missing', tone: 'neutral', tap: { kind: 'open-app' }, message: 'Write a template' };
    const result = data.responses?.text as TemplateResult | undefined;
    if (!result) return { ...base, status: 'unavailable', tone: 'unavailable', message: "Can't reach Home Assistant" };
    const look = (blocks: RichText['blocks'], color: RichText['color']): RichText => ({
      blocks,
      align: pick(option(config, 'align', 'start'), ['start', 'center', 'end'] as const),
      valign: pick(option(config, 'valign', 'top'), ['top', 'middle', 'bottom'] as const),
      size: pick(option(config, 'size', 'auto'), ['auto', 's', 'm', 'l', 'xl'] as const),
      ...(color ? { color } : {}),
    });
    if ('error' in result) {
      return { ...base, status: 'ok', tone: 'warning', text: look(textBlocks(result.error, false), 'warning'), message: result.error };
    }
    const rule = data.responses?.color as TemplateResult | undefined;
    const chosen = option<string>(config, 'color', 'text');
    const color = (rule && 'text' in rule ? textColor(rule.text) : undefined) ?? (chosen === 'custom' ? textColor(option(config, 'customColor', '')) : chosen === 'text' ? undefined : textColor(chosen));
    return { ...base, status: 'ok', tone: typeof color === 'string' && !color.startsWith('#') ? (color as Tone) : 'neutral', text: look(textBlocks(result.text, option(config, 'markdown', true)), color) };
  },
};

function pick<T extends string>(value: string, allowed: readonly T[]): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : allowed[0]!;
}
