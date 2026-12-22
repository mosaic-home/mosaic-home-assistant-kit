import { attr, attrString, canToggle, domainOf, expecting, iconOf, isOn, isUnavailable, nameOf, OFFLINE_ICON, OFFLINE_TEXT, primaryAction, stateText, supports, toneOf } from '../entity.ts';
import { decimalsFor, durationText, numberText, parseDuration, parseTime, percentText, temperatureText, toNumber } from '../format.ts';
import type { EntityState, WidgetConfig, WidgetContext, WidgetData, WidgetType } from '../types.ts';
import type { Control, Row, View } from '../view.ts';
import { tapOption, baseView, option, service, stateNeeds, tapAction, withEntity } from './common.ts';

/** "21.5 °C" for a numeric state with its unit, or the state in words. */
export function valueOf(state: EntityState, locale: string): { value: string; unit?: string } {
  const number = toNumber(state.state);
  const unit = attrString(state, 'unit_of_measurement') ?? undefined;
  if (number !== null && !isUnavailable(state)) return { value: numberText(number, locale, decimalsFor(number)), unit };
  return { value: stateText(state) };
}

function toggleOf(entityId: string, state: EntityState): View['toggle'] {
  const action = primaryAction(state, entityId);
  return canToggle(entityId) && action && !isUnavailable(state) ? { on: isOn(state), action } : undefined;
}

const target = (entityId: string) => ({ entity_id: entityId });

/** A row for one entity in a list widget: its switch when it has one, otherwise its state. */
export function entityRow(entityId: string, state: EntityState | null, locale: string, config?: WidgetConfig): Row {
  if (!state) return { id: entityId, icon: 'help-circle-outline', title: nameOf(null, entityId), value: 'Not found', tone: 'unavailable' };
  const action = primaryAction(state, entityId);
  const toggleable = canToggle(entityId) && !isUnavailable(state);
  const value = valueOf(state, locale);
  return {
    id: entityId,
    icon: iconOf(state, entityId),
    title: nameOf(state, entityId, config && config.entities.length === 1 ? config : undefined),
    value: toggleable ? undefined : `${value.value}${value.unit ? ` ${value.unit}` : ''}`,
    tone: toneOf(state, entityId),
    ...(action && !isUnavailable(state) ? { action } : {}),
    ...(toggleable ? { on: isOn(state) } : {}),
  };
}

/**
 * Several entities of a switch-like type: a row with its own switch for each, and one switch for all of
 * them (off when any is on, otherwise on), which is what the smallest sizes show.
 */
function toggleList(type: string, icon: string, fallbackTitle: string, config: WidgetConfig, data: WidgetData, context: WidgetContext, detail?: (state: EntityState) => string | undefined): View {
  const rows = config.entities.map((entityId) => {
    const state = data.states[entityId] ?? null;
    const row = entityRow(entityId, state, context.locale);
    const extra = state && detail ? detail(state) : undefined;
    return extra ? { ...row, detail: extra } : row;
  });
  const present = config.entities.filter((id) => data.states[id] && !isUnavailable(data.states[id]));
  const on = present.filter((id) => isOn(data.states[id])).length;
  const domains = new Set(present.map(domainOf));
  const domain = domains.size === 1 ? [...domains][0]! : 'homeassistant';
  const all: View['toggle'] = present.length
    ? { on: on > 0, action: expecting(service(domain, on > 0 ? 'turn_off' : 'turn_on', { entity_id: present }), present.map((id) => data.states[id])) }
    : undefined;
  // Entities that cannot be reached are never counted as off.
  const offline = config.entities.filter((id) => data.states[id] && isUnavailable(data.states[id])).length;
  const reachable = present.length > 0;
  return {
    type,
    layout: 'list',
    status: reachable ? 'ok' : config.entities.some((id) => data.states[id]) ? 'unavailable' : 'missing',
    title: config.name || fallbackTitle,
    icon: reachable || !offline ? icon : OFFLINE_ICON,
    tone: on ? 'on' : !reachable && offline ? 'unavailable' : offline ? 'warning' : 'off',
    value: on ? `${on} on` : !reachable && offline ? OFFLINE_TEXT : offline ? 'None on' : 'All off',
    ...(reachable && offline ? { detail: `${offline} offline` } : {}),
    rows,
    controls: [],
    toggle: all,
    tap: tapAction(config, all?.action),
  };
}

export const entity: WidgetType = {
  id: 'entity',
  name: 'Entity',
  description: 'Any entity: its state, with a switch when it has one',
  icon: 'shape-outline',
  entities: { domains: [], count: 'one', label: 'Entity' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption()],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('entity', 'tile', config, data, (entityId, state) => ({
      ...baseView('entity', 'tile', config, entityId, state),
      ...valueOf(state, context.locale),
      toggle: toggleOf(entityId, state),
    })),
};

export const toggle: WidgetType = {
  id: 'switch',
  name: 'Switch or plug',
  description: 'Turn plugs, switches and helpers on and off: one, or a list of them',
  icon: 'toggle-switch-variant',
  entities: { domains: ['switch', 'input_boolean', 'automation', 'siren', 'humidifier', 'remote'], count: 'many', label: 'Switches and plugs', max: 8, min: 1 },
  size: { width: 1, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption()],
  needs: stateNeeds,
  build: (config, data, context) =>
    config.entities.length > 1
      ? toggleList('switch', 'toggle-switch-variant', 'Switches', config, data, context)
      : withEntity('switch', 'tile', config, data, (entityId, state) => ({
      ...baseView('switch', 'tile', config, entityId, state),
      value: stateText(state),
      toggle: toggleOf(entityId, state),
    })),
};

export const light: WidgetType = {
  id: 'light',
  name: 'Light',
  description: 'On and off, brighter and dimmer; or a list of lights',
  icon: 'lightbulb',
  entities: { domains: ['light'], count: 'many', label: 'Lights', max: 8, min: 1 },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    { id: 'step', label: 'Brightness step', kind: 'number', default: 20, min: 5, max: 50, step: 5, unit: '%' },
    tapOption(),
  ],
  needs: stateNeeds,
  build: (config, data, context) =>
    config.entities.length > 1
      ? toggleList('light', 'lightbulb', 'Lights', config, data, context, (state) => {
          const brightness = toNumber(attr(state, 'brightness'));
          return state.state === 'on' && brightness !== null ? percentText(brightness / 255, context.locale) : undefined;
        })
      : withEntity('light', 'control', config, data, (entityId, state) => {
      const view = baseView('light', 'control', config, entityId, state);
      const on = state.state === 'on';
      const brightness = toNumber(attr(state, 'brightness'));
      const modes = attr(state, 'supported_color_modes');
      const dimmable = Array.isArray(modes) ? modes.some((m) => m !== 'onoff') : brightness !== null;
      const step = option(config, 'step', 20);
      const controls: Control[] = [];
      if (dimmable && !isUnavailable(state)) {
        controls.push(
          { id: 'dimmer', icon: 'brightness-5', label: 'Dimmer', action: expecting(service('light', 'turn_on', { ...target(entityId), brightness_step_pct: -step }), [state]) },
          { id: 'brighter', icon: 'brightness-7', label: 'Brighter', action: expecting(service('light', 'turn_on', { ...target(entityId), brightness_step_pct: step }), [state]) },
        );
      }
      const fraction = on && brightness !== null ? brightness / 255 : undefined;
      return {
        ...view,
        value: on ? (fraction !== undefined ? percentText(fraction, context.locale) : 'On') : stateText(state),
        ...(fraction !== undefined ? { progress: fraction } : {}),
        toggle: toggleOf(entityId, state),
        controls,
      };
    }),
};

export const thermostat: WidgetType = {
  id: 'thermostat',
  name: 'Thermostat',
  description: 'Room temperature and target, warmer and cooler',
  icon: 'thermostat',
  entities: { domains: ['climate', 'water_heater'], count: 'one', label: 'Thermostat' },
  size: { width: 2, height: 2 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    {
      id: 'big',
      label: 'Big number',
      kind: 'choice',
      default: 'current',
      choices: [
        { value: 'current', label: 'Room temperature' },
        { value: 'target', label: 'Target temperature' },
      ],
    },
    { id: 'power', label: 'On and off button', kind: 'boolean', default: true },
    tapOption('app'),
  ],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('thermostat', 'control', config, data, (entityId, state) => {
      const domain = domainOf(entityId);
      const view = baseView('thermostat', 'control', config, entityId, state);
      const unit = attrString(state, 'temperature_unit') ?? context.temperatureUnit;
      const current = toNumber(attr(state, 'current_temperature'));
      const targetTemp = toNumber(attr(state, 'temperature'));
      const low = toNumber(attr(state, 'target_temp_low'));
      const high = toNumber(attr(state, 'target_temp_high'));
      const step = toNumber(attr(state, 'target_temp_step')) ?? (unit.includes('F') ? 1 : 0.5);
      const min = toNumber(attr(state, 'min_temp')) ?? -Infinity;
      const max = toNumber(attr(state, 'max_temp')) ?? Infinity;
      const clamp = (value: number) => Math.min(max, Math.max(min, Math.round(value / step) * step));
      const off = state.state === 'off';
      const controls: Control[] = [];
      let targetText: string | null = null;
      if (targetTemp !== null) {
        targetText = temperatureText(targetTemp, unit, context.locale);
        if (!isUnavailable(state)) {
          controls.push(
            { id: 'cooler', icon: 'minus', label: 'Cooler', action: service(domain, 'set_temperature', { ...target(entityId), temperature: clamp(targetTemp - step) }) },
            { id: 'warmer', icon: 'plus', label: 'Warmer', action: service(domain, 'set_temperature', { ...target(entityId), temperature: clamp(targetTemp + step) }) },
          );
        }
      } else if (low !== null && high !== null) {
        targetText = `${temperatureText(low, unit, context.locale)}–${temperatureText(high, unit, context.locale)}`;
        if (!isUnavailable(state)) {
          controls.push(
            { id: 'cooler', icon: 'minus', label: 'Cooler', action: service(domain, 'set_temperature', { ...target(entityId), target_temp_low: clamp(low - step), target_temp_high: clamp(high - step) }) },
            { id: 'warmer', icon: 'plus', label: 'Warmer', action: service(domain, 'set_temperature', { ...target(entityId), target_temp_low: clamp(low + step), target_temp_high: clamp(high + step) }) },
          );
        }
      }
      if (option(config, 'power', true) && !isUnavailable(state)) {
        controls.push({ id: 'power', icon: 'power', label: off ? 'Turn on' : 'Turn off', active: !off, action: expecting(service(domain, off ? 'turn_on' : 'turn_off', target(entityId)), [state]) });
      }
      const hvacAction = attrString(state, 'hvac_action');
      const doing = hvacAction && hvacAction !== 'idle' && hvacAction !== 'off' ? stateText({ ...state, state: hvacAction }) : stateText(state);
      const big = option<string>(config, 'big', 'current');
      const showTarget = big === 'target' || current === null;
      const dialTarget = targetTemp ?? (low !== null && high !== null ? (low + high) / 2 : null);
      const dialMin = Number.isFinite(min) ? min : Math.min(dialTarget ?? 15, current ?? 15) - 10;
      const dialMax = Number.isFinite(max) ? max : Math.max(dialTarget ?? 25, current ?? 25) + 10;
      const gauge = dialTarget !== null && dialMax > dialMin ? { value: dialTarget, min: dialMin, max: dialMax, ...(current !== null ? { marker: current } : {}) } : undefined;
      // An offline thermostat shows only that: no old target, reading or dial.
      if (isUnavailable(state)) return { ...view, value: stateText(state), controls: [] };
      return {
        ...view,
        ...(gauge ? { gauge } : {}),
        subtitle: doing,
        value: showTarget ? (targetText ?? '–') : temperatureText(current, unit, context.locale),
        detail: off ? 'Off' : showTarget ? (current !== null ? `Now ${temperatureText(current, unit, context.locale)}` : undefined) : targetText ? `Target ${targetText}` : undefined,
        controls,
      };
    }),
};

export const cover: WidgetType = {
  id: 'cover',
  name: 'Blinds and doors',
  description: 'Open, stop and close blinds, shutters, garage doors and gates',
  icon: 'window-shutter',
  entities: { domains: ['cover', 'valve'], count: 'one', label: 'Cover' },
  size: { width: 3, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('action')],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('cover', 'control', config, data, (entityId, state) => {
      const domain = domainOf(entityId);
      const view = baseView('cover', 'control', config, entityId, state);
      const position = toNumber(attr(state, 'current_position'));
      // Open 1, close 2, stop 8 for covers and valves alike.
      const all = typeof attr(state, 'supported_features') !== 'number';
      const controls: Control[] = [];
      if (!isUnavailable(state)) {
        if (all || supports(state, 1)) controls.push({ id: 'open', icon: 'arrow-up', label: 'Open', action: service(domain, domain === 'valve' ? 'open_valve' : 'open_cover', target(entityId)) });
        if (all || supports(state, 8)) controls.push({ id: 'stop', icon: 'stop', label: 'Stop', action: service(domain, domain === 'valve' ? 'stop_valve' : 'stop_cover', target(entityId)) });
        if (all || supports(state, 2)) controls.push({ id: 'close', icon: 'arrow-down', label: 'Close', action: service(domain, domain === 'valve' ? 'close_valve' : 'close_cover', target(entityId)) });
      }
      const open = position !== null && position > 0 && position < 100;
      return {
        ...view,
        value: open ? `${stateText(state)} ${percentText(position / 100, context.locale)}` : stateText(state),
        ...(position !== null ? { progress: position / 100 } : {}),
        controls,
      };
    }),
};

export const lock: WidgetType = {
  id: 'lock',
  name: 'Lock',
  description: 'See whether a door is locked, and lock or unlock it',
  icon: 'lock',
  entities: { domains: ['lock'], count: 'one', label: 'Lock' },
  size: { width: 1, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [
    { id: 'unlock', label: 'Allow unlocking from the home screen', kind: 'boolean', default: false, help: 'Off: the widget only locks.' },
    tapOption('refresh'),
  ],
  needs: stateNeeds,
  build: (config, data) =>
    withEntity('lock', 'tile', config, data, (entityId, state) => {
      const view = baseView('lock', 'tile', config, entityId, state);
      const locked = state.state === 'locked';
      const controls: Control[] = [];
      if (!isUnavailable(state)) {
        if (!locked) controls.push({ id: 'lock', icon: 'lock', label: 'Lock', action: expecting(service('lock', 'lock', target(entityId)), [state]) });
        else if (option(config, 'unlock', false)) controls.push({ id: 'unlock', icon: 'lock-open-variant', label: 'Unlock', action: expecting(service('lock', 'unlock', target(entityId)), [state]) });
      }
      // Tapping does what the button does, so it never unlocks unless the person allowed it.
      const tap = option<string>(config, 'tap', 'refresh') === 'action' ? (controls[0]?.action ?? { kind: 'refresh' as const }) : view.tap;
      return { ...view, value: stateText(state), controls, ...(tap ? { tap } : {}) };
    }),
};

export const fan: WidgetType = {
  id: 'fan',
  name: 'Fan',
  description: 'On and off, faster and slower',
  icon: 'fan',
  entities: { domains: ['fan'], count: 'many', label: 'Fans', max: 6, min: 1 },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption()],
  needs: stateNeeds,
  build: (config, data, context) =>
    config.entities.length > 1
      ? toggleList('fan', 'fan', 'Fans', config, data, context, (state) => {
          const percentage = toNumber(attr(state, 'percentage'));
          return state.state === 'on' && percentage !== null ? percentText(percentage / 100, context.locale) : undefined;
        })
      : withEntity('fan', 'control', config, data, (entityId, state) => {
      const view = baseView('fan', 'control', config, entityId, state);
      const percentage = toNumber(attr(state, 'percentage'));
      const controls: Control[] = [];
      // Set speed is feature 1.
      if (supports(state, 1) && !isUnavailable(state)) {
        controls.push(
          { id: 'slower', icon: 'minus', label: 'Slower', action: service('fan', 'decrease_speed', target(entityId)) },
          { id: 'faster', icon: 'plus', label: 'Faster', action: service('fan', 'increase_speed', target(entityId)) },
        );
      }
      const on = state.state === 'on';
      return {
        ...view,
        value: on && percentage !== null ? percentText(percentage / 100, context.locale) : stateText(state),
        ...(on && percentage !== null ? { progress: percentage / 100 } : {}),
        toggle: toggleOf(entityId, state),
        controls,
      };
    }),
};

export const media: WidgetType = {
  id: 'media',
  name: 'Media player',
  description: 'What is playing, with play, pause, skip and volume',
  icon: 'play-circle-outline',
  entities: { domains: ['media_player'], count: 'one', label: 'Media player' },
  size: { width: 4, height: 2 },
  minSize: { width: 2, height: 1 },
  resizable: true,
  options: [
    { id: 'artwork', label: 'Artwork', kind: 'boolean', default: true },
    { id: 'volume', label: 'Volume buttons', kind: 'boolean', default: false },
    tapOption('refresh'),
  ],
  needs: stateNeeds,
  build: (config, data) =>
    withEntity('media', 'media', config, data, (entityId, state) => {
      const view = baseView('media', 'media', config, entityId, state);
      const playing = state.state === 'playing';
      const controls: Control[] = [];
      const t = target(entityId);
      if (!isUnavailable(state) && state.state !== 'off') {
        // Previous 16, next 32, pause 1, play 16384, volume step 1024, volume set 4.
        if (supports(state, 16)) controls.push({ id: 'previous', icon: 'skip-previous', label: 'Previous', action: service('media_player', 'media_previous_track', t) });
        controls.push({ id: 'play', icon: playing ? 'pause' : 'play', label: playing ? 'Pause' : 'Play', active: playing, action: expecting(service('media_player', playing ? 'media_pause' : 'media_play', t), [state]) });
        if (supports(state, 32)) controls.push({ id: 'next', icon: 'skip-next', label: 'Next', action: service('media_player', 'media_next_track', t) });
        if (option(config, 'volume', false) && (supports(state, 1024) || supports(state, 4))) {
          controls.unshift({ id: 'quieter', icon: 'volume-minus', label: 'Quieter', action: service('media_player', 'volume_down', t) });
          controls.push({ id: 'louder', icon: 'volume-plus', label: 'Louder', action: service('media_player', 'volume_up', t) });
        }
      } else if (state.state === 'off' && supports(state, 128)) {
        // Turn on is feature 128.
        controls.push({ id: 'power', icon: 'power', label: 'Turn on', action: service('media_player', 'turn_on', t) });
      }
      const title = attrString(state, 'media_title');
      const artist = attrString(state, 'media_artist') ?? attrString(state, 'media_album_artist') ?? attrString(state, 'media_series_title') ?? attrString(state, 'app_name');
      const picture = attrString(state, 'entity_picture');
      const volume = toNumber(attr(state, 'volume_level'));
      return {
        ...view,
        subtitle: view.title,
        title: title ?? view.title,
        value: title ?? stateText(state),
        detail: title ? (artist ?? stateText(state)) : undefined,
        ...(volume !== null && option(config, 'volume', false) ? { progress: volume } : {}),
        ...(picture && option(config, 'artwork', true) ? { picture: { kind: 'url' as const, url: picture } } : {}),
        controls,
      };
    }),
};

export const numberControl: WidgetType = {
  id: 'number',
  name: 'Number',
  description: 'A number helper or setting, up and down',
  icon: 'ray-vertex',
  entities: { domains: ['input_number', 'number', 'counter'], count: 'one', label: 'Number' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('refresh')],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('number', 'control', config, data, (entityId, state) => {
      const domain = domainOf(entityId);
      const view = baseView('number', 'control', config, entityId, state);
      const value = toNumber(state.state);
      const step = toNumber(attr(state, 'step')) ?? 1;
      const min = toNumber(attr(state, 'min')) ?? toNumber(attr(state, 'minimum'));
      const max = toNumber(attr(state, 'max')) ?? toNumber(attr(state, 'maximum'));
      const controls: Control[] = [];
      if (value !== null && !isUnavailable(state)) {
        if (domain === 'counter') {
          controls.push(
            { id: 'down', icon: 'minus', label: 'Down', action: service('counter', 'decrement', target(entityId)) },
            { id: 'up', icon: 'plus', label: 'Up', action: service('counter', 'increment', target(entityId)) },
          );
        } else {
          const set = (next: number) => service(domain, 'set_value', { ...target(entityId), value: Number(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)).toFixed(6)) });
          controls.push(
            { id: 'down', icon: 'minus', label: 'Down', action: set(value - step) },
            { id: 'up', icon: 'plus', label: 'Up', action: set(value + step) },
          );
        }
      }
      const progress = value !== null && min !== null && max !== null && max > min ? (value - min) / (max - min) : undefined;
      return { ...view, ...valueOf(state, context.locale), ...(progress !== undefined ? { progress } : {}), controls };
    }),
};

export const select: WidgetType = {
  id: 'select',
  name: 'Choice',
  description: 'A list helper or setting: step through its options',
  icon: 'format-list-bulleted',
  entities: { domains: ['input_select', 'select'], count: 'one', label: 'Choice' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('action')],
  needs: stateNeeds,
  build: (config, data) =>
    withEntity('select', 'control', config, data, (entityId, state) => {
      const domain = domainOf(entityId);
      const view = baseView('select', 'control', config, entityId, state);
      const next = service(domain, 'select_next', { ...target(entityId), cycle: true });
      const controls: Control[] = isUnavailable(state)
        ? []
        : [
            { id: 'previous', icon: 'chevron-left', label: 'Previous', action: service(domain, 'select_previous', { ...target(entityId), cycle: true }) },
            { id: 'next', icon: 'chevron-right', label: 'Next', action: next },
          ];
      const choice = option<string>(config, 'tap', 'action');
      // An option is shown as written; only the unavailable states get Home Assistant's words.
      return { ...view, value: isUnavailable(state) ? stateText(state) : state.state, controls, tap: choice === 'action' && !isUnavailable(state) ? next : view.tap };
    }),
};

export const button: WidgetType = {
  id: 'button',
  name: 'Button',
  description: 'Run a scene, script or automation, or press a button, with one tap',
  icon: 'gesture-tap-button',
  entities: { domains: ['scene', 'script', 'button', 'input_button', 'automation'], count: 'one', label: 'Scene or script' },
  size: { width: 1, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [],
  needs: stateNeeds,
  build: (config, data) =>
    withEntity('button', 'button', config, data, (entityId, state) => {
      const view = baseView('button', 'button', config, entityId, state);
      const action = primaryAction(state, entityId);
      return { ...view, tone: isUnavailable(state) ? 'unavailable' : 'accent', ...(action ? { tap: action } : {}) };
    }),
};

export const vacuum: WidgetType = {
  id: 'vacuum',
  name: 'Vacuum and mower',
  description: 'Start, pause and send home a robot vacuum or mower',
  icon: 'robot-vacuum',
  entities: { domains: ['vacuum', 'lawn_mower'], count: 'one', label: 'Robot' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('refresh')],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('vacuum', 'control', config, data, (entityId, state) => {
      const domain = domainOf(entityId);
      const view = baseView('vacuum', 'control', config, entityId, state);
      const busy = state.state === 'cleaning' || state.state === 'mowing';
      const t = target(entityId);
      const controls: Control[] = isUnavailable(state)
        ? []
        : [
            busy
              ? { id: 'pause', icon: 'pause', label: 'Pause', action: expecting(service(domain, 'pause', t), [state]) }
              : { id: 'start', icon: 'play', label: 'Start', action: expecting(service(domain, domain === 'lawn_mower' ? 'start_mowing' : 'start', t), [state]) },
            { id: 'dock', icon: 'home-import-outline', label: 'Go home', action: service(domain, domain === 'lawn_mower' ? 'dock' : 'return_to_base', t) },
          ];
      const battery = toNumber(attr(state, 'battery_level'));
      return {
        ...view,
        value: stateText(state),
        ...(battery !== null ? { detail: `Battery ${percentText(battery / 100, context.locale)}` } : {}),
        controls,
      };
    }),
};

export const alarm: WidgetType = {
  id: 'alarm',
  name: 'Alarm',
  description: 'The alarm’s state, with arming when no code is needed',
  icon: 'shield-home',
  entities: { domains: ['alarm_control_panel'], count: 'one', label: 'Alarm panel' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('refresh')],
  needs: stateNeeds,
  build: (config, data) =>
    withEntity('alarm', 'control', config, data, (entityId, state) => {
      const view = baseView('alarm', 'control', config, entityId, state);
      const t = target(entityId);
      const codeToArm = attr(state, 'code_arm_required') !== false;
      const codeToDisarm = attrString(state, 'code_format') !== null;
      const controls: Control[] = [];
      if (!isUnavailable(state)) {
        if (state.state === 'disarmed' && !codeToArm) {
          // Arm home 1, arm away 2.
          if (supports(state, 1)) controls.push({ id: 'home', icon: 'shield-home', label: 'Arm home', action: service('alarm_control_panel', 'alarm_arm_home', t) });
          if (supports(state, 2)) controls.push({ id: 'away', icon: 'shield-lock', label: 'Arm away', action: service('alarm_control_panel', 'alarm_arm_away', t) });
        } else if (state.state !== 'disarmed' && !codeToDisarm) {
          controls.push({ id: 'disarm', icon: 'shield-off', label: 'Disarm', action: service('alarm_control_panel', 'alarm_disarm', t) });
        }
      }
      return { ...view, value: stateText(state), controls, tap: view.tap?.kind === 'service' ? { kind: 'refresh' } : view.tap };
    }),
};

export const timer: WidgetType = {
  id: 'timer',
  name: 'Timer',
  description: 'A timer helper counting down, with start, pause and cancel',
  icon: 'timer-outline',
  entities: { domains: ['timer'], count: 'one', label: 'Timer' },
  size: { width: 2, height: 1 },
  minSize: { width: 1, height: 1 },
  resizable: true,
  options: [tapOption('action')],
  needs: stateNeeds,
  build: (config, data, context) =>
    withEntity('timer', 'control', config, data, (entityId, state) => {
      const view = baseView('timer', 'control', config, entityId, state);
      const t = target(entityId);
      const active = state.state === 'active';
      const finishes = parseTime(attr(state, 'finishes_at'));
      const remaining = parseDuration(attr(state, 'remaining')) ?? parseDuration(attr(state, 'duration'));
      const controls: Control[] = isUnavailable(state)
        ? []
        : [
            active
              ? { id: 'pause', icon: 'pause', label: 'Pause', action: service('timer', 'pause', t) }
              : { id: 'start', icon: 'play', label: state.state === 'paused' ? 'Resume' : 'Start', action: service('timer', 'start', t) },
            { id: 'cancel', icon: 'stop', label: 'Cancel', action: service('timer', 'cancel', t) },
          ];
      const running = active && finishes > context.now;
      return {
        ...view,
        value: running ? durationText((finishes - context.now) / 1000) : remaining !== null && state.state === 'paused' ? durationText(remaining) : stateText(state),
        ...(running ? { countdown: finishes } : {}),
        detail: state.state === 'paused' ? 'Paused' : undefined,
        tone: active ? 'on' : view.tone,
        controls,
        tap: option<string>(config, 'tap', 'action') === 'action' ? controls[0]?.action : view.tap,
      };
    }),
};
