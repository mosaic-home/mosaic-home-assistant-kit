import { domainOf } from './entity.ts';
import type { Need, OptionValue, WidgetConfig, WidgetContext, WidgetData, WidgetType } from './types.ts';
import type { View } from './view.ts';
import { alarm, button, cover, entity, fan, light, lock, media, numberControl, select, thermostat, timer, toggle, vacuum } from './widgets/controls.ts';
import { location } from './widgets/location.ts';
import { assist, batteries, calendar, camera, graph, group, lightsOn, openings, people, sensor, todo, weather } from './widgets/values.ts';
import { template } from './widgets/template.ts';

/** Every widget type, in the order a gallery shows them. */
export const WIDGET_TYPES: readonly WidgetType[] = [
  light,
  toggle,
  thermostat,
  sensor,
  graph,
  weather,
  media,
  button,
  cover,
  lock,
  fan,
  camera,
  group,
  people,
  location,
  todo,
  calendar,
  assist,
  template,
  lightsOn,
  openings,
  batteries,
  numberControl,
  select,
  timer,
  vacuum,
  alarm,
  entity,
];

export function widgetType(id: string): WidgetType | undefined {
  return WIDGET_TYPES.find((type) => type.id === id);
}

/** The types that can show an entity, best fit first (the generic Entity type last). */
export function typesForEntity(entityId: string): WidgetType[] {
  const domain = domainOf(entityId);
  return WIDGET_TYPES.filter((type) => type.entities.count !== 'none' && (type.entities.domains.length === 0 || type.entities.domains.includes(domain)));
}

/** The config with every option the type has, missing ones at their defaults. */
export function withDefaults(config: WidgetConfig): WidgetConfig {
  const type = widgetType(config.type);
  if (!type) return config;
  const options: Record<string, OptionValue> = {};
  for (const spec of type.options) {
    const value = config.options[spec.id];
    options[spec.id] = value !== undefined && typeof value === typeof spec.default ? value : spec.default;
  }
  return { ...config, options: { ...config.options, ...options } };
}

/** A new widget of a type, for an entity when it takes one. */
export function newConfig(typeId: string, entities: string[] = []): WidgetConfig {
  return withDefaults({ type: typeId, entities, options: {} });
}

export function needsFor(config: WidgetConfig, context: WidgetContext): Need[] {
  const type = widgetType(config.type);
  if (!type) return [];
  try {
    return type.needs(withDefaults(config), context);
  } catch {
    return [];
  }
}

/** What the widget shows. Unknown types and failures become a view that says so, never an exception. */
export function buildView(config: WidgetConfig, data: WidgetData, context: WidgetContext): View {
  const type = widgetType(config.type);
  if (!type) return errorView(config, 'This widget needs a newer version of the app');
  try {
    return type.build(withDefaults(config), data, context);
  } catch (error) {
    return errorView(config, error instanceof Error ? error.message : 'Could not draw this widget');
  }
}

function errorView(config: WidgetConfig, message: string): View {
  return {
    type: config.type,
    layout: 'tile',
    status: 'unavailable',
    title: config.name || 'Widget',
    icon: 'alert-circle-outline',
    tone: 'warning',
    value: '!',
    message,
    controls: [],
    tap: { kind: 'open-app' },
  };
}

/** A type as plain data (no functions), for native code and app pickers. */
export type WidgetTypeInfo = Omit<WidgetType, 'needs' | 'build'>;

export function typeInfo(type: WidgetType): WidgetTypeInfo {
  const { needs: _needs, build: _build, ...info } = type;
  return info;
}
