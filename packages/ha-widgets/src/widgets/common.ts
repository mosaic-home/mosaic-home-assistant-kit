import { iconOf, missingView, nameOf, primaryAction, statusOf, toneOf } from '../entity.ts';
import type { EntityState, Need, OptionSpec, WidgetConfig, WidgetData } from '../types.ts';
import type { Action, View } from '../view.ts';

/** The widget's one entity and its state (null when missing). */
export function first(config: WidgetConfig, data: WidgetData): { entityId: string | undefined; state: EntityState | null } {
  const entityId = config.entities[0];
  return { entityId, state: entityId ? (data.states[entityId] ?? null) : null };
}

/** Each configured entity's state. */
export function stateNeeds(config: WidgetConfig): Need[] {
  return config.entities.map((entityId) => ({ kind: 'state', entityId }));
}

export function option<T extends string | number | boolean>(config: WidgetConfig, id: string, fallback: T): T {
  const value = config.options[id];
  return typeof value === typeof fallback ? (value as T) : fallback;
}

/** What tapping the widget does, as the person chose. */
export function tapOption(defaultChoice: 'action' | 'refresh' | 'app' = 'action'): OptionSpec {
  return {
    id: 'tap',
    label: 'Tapping the widget',
    kind: 'choice',
    default: defaultChoice,
    choices: [
      { value: 'action', label: 'Switches it (or runs it)' },
      { value: 'refresh', label: 'Updates the widget' },
      { value: 'app', label: 'Opens the app' },
    ],
  };
}

export function tapAction(config: WidgetConfig, primary: Action | undefined): Action {
  const choice = option<string>(config, 'tap', 'action');
  if (choice === 'refresh') return { kind: 'refresh' };
  if (choice === 'app') return { kind: 'open-app' };
  return primary ?? { kind: 'refresh' };
}

/** The parts every single-entity view starts from. */
export function baseView(type: string, layout: View['layout'], config: WidgetConfig, entityId: string, state: EntityState): View {
  return {
    type,
    layout,
    status: statusOf(state),
    title: nameOf(state, entityId, config),
    icon: iconOf(state, entityId),
    tone: toneOf(state, entityId),
    controls: [],
    tap: tapAction(config, primaryAction(state, entityId)),
  };
}

/** A single-entity widget whose entity is missing gets the standard "not found" view. */
export function withEntity(
  type: string,
  layout: View['layout'],
  config: WidgetConfig,
  data: WidgetData,
  draw: (entityId: string, state: EntityState) => View,
): View {
  const { entityId, state } = first(config, data);
  if (!entityId || !state) return missingView(type, layout, entityId, config);
  return draw(entityId, state);
}

export function service(domain: string, name: string, data: Record<string, unknown>): Action {
  return { kind: 'service', domain, service: name, data };
}
