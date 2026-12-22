import { words } from './format.ts';
import type { EntityState, WidgetConfig } from './types.ts';
import type { Action, Tone, View } from './view.ts';

export function domainOf(entityId: string): string {
  const dot = entityId.indexOf('.');
  return dot === -1 ? entityId : entityId.slice(0, dot);
}

/**
 * Domains whose entities rest at `unknown` until they are first used (a button before it is pressed, a scene before
 * it is activated): `unknown` there is a normal state, not a device that is out of reach.
 */
const RESTS_UNKNOWN = new Set(['button', 'input_button', 'scene', 'event']);

/** Whether the entity cannot be reached: missing, `unavailable`, or `unknown` (shown as "Offline", never as a state). */
export function isUnavailable(state: EntityState | null | undefined): boolean {
  if (!state) return true;
  if (state.state === 'unavailable') return true;
  return state.state === 'unknown' && !RESTS_UNKNOWN.has(domainOf(state.entity_id));
}

/** The icon of an entity that cannot be reached. */
export const OFFLINE_ICON = 'lan-disconnect';

/** What a widget says for an entity that cannot be reached. */
export const OFFLINE_TEXT = 'Offline';

/** The name to show: the widget's own, the entity's friendly name, or its id in words. */
export function nameOf(state: EntityState | null | undefined, entityId: string, config?: WidgetConfig): string {
  if (config?.name) return config.name;
  const friendly = state?.attributes.friendly_name;
  if (typeof friendly === 'string' && friendly.trim()) return friendly.trim();
  return words(entityId.slice(entityId.indexOf('.') + 1));
}

export function attr(state: EntityState | null | undefined, key: string): unknown {
  return state?.attributes[key];
}

export function attrString(state: EntityState | null | undefined, key: string): string | null {
  const value = state?.attributes[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Bits of `supported_features`. */
export function supports(state: EntityState | null | undefined, feature: number): boolean {
  const value = state?.attributes.supported_features;
  return typeof value === 'number' && (value & feature) !== 0;
}

const STATE_WORDS: Record<string, string> = {
  on: 'On',
  off: 'Off',
  open: 'Open',
  opening: 'Opening',
  closed: 'Closed',
  closing: 'Closing',
  locked: 'Locked',
  unlocked: 'Unlocked',
  locking: 'Locking',
  unlocking: 'Unlocking',
  jammed: 'Jammed',
  home: 'Home',
  not_home: 'Away',
  playing: 'Playing',
  paused: 'Paused',
  idle: 'Idle',
  standby: 'Standby',
  buffering: 'Buffering',
  unavailable: OFFLINE_TEXT,
  unknown: 'Unknown',
  heat: 'Heat',
  cool: 'Cool',
  heat_cool: 'Heat/cool',
  auto: 'Auto',
  dry: 'Dry',
  fan_only: 'Fan',
  heating: 'Heating',
  cooling: 'Cooling',
  drying: 'Drying',
  fan: 'Fan',
  preheating: 'Preheating',
  defrosting: 'Defrosting',
  armed_away: 'Armed away',
  armed_home: 'Armed home',
  armed_night: 'Armed night',
  armed_vacation: 'Armed vacation',
  armed_custom_bypass: 'Armed',
  disarmed: 'Disarmed',
  triggered: 'Triggered',
  pending: 'Pending',
  arming: 'Arming',
  disarming: 'Disarming',
  cleaning: 'Cleaning',
  docked: 'Docked',
  returning: 'Returning',
  error: 'Error',
  active: 'Running',
  above_horizon: 'Above horizon',
  below_horizon: 'Below horizon',
  // Weather conditions written as one word or joined with a dash, in Home Assistant's own English.
  'clear-night': 'Clear, night',
  partlycloudy: 'Partly cloudy',
  'lightning-rainy': 'Lightning, rainy',
  'snowy-rainy': 'Snowy, rainy',
  'windy-variant': 'Windy, cloudy',
};

/** A state in words ("not_home" → "Away"). */
export function stateText(state: EntityState | null | undefined): string {
  if (!state) return 'Not found';
  return STATE_WORDS[state.state] ?? words(state.state);
}

/** Icons by domain when the entity has none of its own. */
const DOMAIN_ICONS: Record<string, string> = {
  light: 'lightbulb',
  switch: 'toggle-switch-variant',
  input_boolean: 'toggle-switch-variant',
  fan: 'fan',
  climate: 'thermostat',
  water_heater: 'water-boiler',
  cover: 'window-shutter',
  lock: 'lock',
  media_player: 'speaker',
  camera: 'cctv',
  person: 'account',
  device_tracker: 'account',
  sensor: 'eye',
  binary_sensor: 'checkbox-blank-circle-outline',
  weather: 'weather-partly-cloudy',
  scene: 'palette',
  script: 'script-text',
  automation: 'robot',
  button: 'gesture-tap-button',
  input_button: 'gesture-tap-button',
  vacuum: 'robot-vacuum',
  alarm_control_panel: 'shield-home',
  timer: 'timer-outline',
  counter: 'counter',
  input_number: 'ray-vertex',
  number: 'ray-vertex',
  input_select: 'format-list-bulleted',
  select: 'format-list-bulleted',
  todo: 'clipboard-list',
  calendar: 'calendar',
  sun: 'white-balance-sunny',
  zone: 'map-marker-radius',
  update: 'package-up',
  siren: 'bullhorn',
  humidifier: 'air-humidifier',
  valve: 'valve',
  lawn_mower: 'robot-mower',
  remote: 'remote',
  event: 'eye-check',
  image: 'image',
  input_text: 'form-textbox',
  input_datetime: 'calendar-clock',
};

const SENSOR_ICONS: Record<string, string> = {
  temperature: 'thermometer',
  humidity: 'water-percent',
  pressure: 'gauge',
  illuminance: 'brightness-5',
  battery: 'battery',
  power: 'flash',
  energy: 'lightning-bolt',
  current: 'current-ac',
  voltage: 'sine-wave',
  carbon_dioxide: 'molecule-co2',
  carbon_monoxide: 'molecule-co',
  pm25: 'blur',
  pm10: 'blur',
  volatile_organic_compounds: 'air-filter',
  gas: 'meter-gas',
  water: 'water',
  moisture: 'water-percent',
  signal_strength: 'wifi',
  speed: 'speedometer',
  wind_speed: 'weather-windy',
  precipitation: 'weather-rainy',
  distance: 'arrow-left-right',
  duration: 'timer-outline',
  timestamp: 'clock-outline',
  monetary: 'cash',
  frequency: 'sine-wave',
  aqi: 'air-filter',
  weight: 'weight',
  volume: 'cup-water',
};

const BINARY_ICONS: Record<string, [string, string]> = {
  door: ['door-open', 'door-closed'],
  garage_door: ['garage-open', 'garage'],
  window: ['window-open', 'window-closed'],
  opening: ['square-outline', 'square'],
  motion: ['motion-sensor', 'motion-sensor-off'],
  occupancy: ['home-account', 'home-outline'],
  presence: ['home-account', 'home-outline'],
  moisture: ['water-alert', 'water-off'],
  smoke: ['smoke-detector-alert', 'smoke-detector'],
  gas: ['alert-circle', 'check-circle'],
  problem: ['alert-circle', 'check-circle'],
  safety: ['alert-circle', 'check-circle'],
  battery: ['battery-alert', 'battery'],
  connectivity: ['lan-connect', 'lan-disconnect'],
  plug: ['power-plug', 'power-plug-off'],
  power: ['flash', 'flash-off'],
  lock: ['lock-open', 'lock'],
  light: ['brightness-7', 'brightness-5'],
  sound: ['music-note', 'music-note-off'],
  vibration: ['vibrate', 'crop-portrait'],
  running: ['play', 'stop'],
  heat: ['fire', 'thermometer'],
  cold: ['snowflake', 'thermometer'],
};

const WEATHER_ICONS: Record<string, string> = {
  'clear-night': 'weather-night',
  cloudy: 'weather-cloudy',
  exceptional: 'alert-circle-outline',
  fog: 'weather-fog',
  hail: 'weather-hail',
  lightning: 'weather-lightning',
  'lightning-rainy': 'weather-lightning-rainy',
  partlycloudy: 'weather-partly-cloudy',
  pouring: 'weather-pouring',
  rainy: 'weather-rainy',
  snowy: 'weather-snowy',
  'snowy-rainy': 'weather-snowy-rainy',
  sunny: 'weather-sunny',
  windy: 'weather-windy',
  'windy-variant': 'weather-windy-variant',
};

export function weatherIcon(condition: string | null | undefined): string {
  return (condition && WEATHER_ICONS[condition]) || 'weather-partly-cloudy';
}

/** The entity's own icon ("mdi:sofa" → "sofa"), or one that suits its domain, class and state. */
export function iconOf(state: EntityState | null | undefined, entityId: string): string {
  if (state && isUnavailable(state)) return OFFLINE_ICON;
  const own = attrString(state, 'icon');
  if (own?.startsWith('mdi:')) return own.slice(4);
  const domain = domainOf(entityId);
  const deviceClass = attrString(state, 'device_class') ?? '';
  const value = state?.state ?? '';
  switch (domain) {
    case 'light':
      return value === 'on' ? 'lightbulb-on' : 'lightbulb-outline';
    case 'switch':
      if (deviceClass === 'outlet') return value === 'on' ? 'power-plug' : 'power-plug-off';
      return value === 'on' ? 'toggle-switch-variant' : 'toggle-switch-variant-off';
    case 'input_boolean':
      return value === 'on' ? 'toggle-switch-variant' : 'toggle-switch-variant-off';
    case 'lock':
      return value === 'unlocked' || value === 'open' ? 'lock-open-variant' : value === 'jammed' ? 'lock-alert' : 'lock';
    case 'cover': {
      const open = value === 'open' || value === 'opening';
      if (deviceClass === 'garage') return open ? 'garage-open' : 'garage';
      if (deviceClass === 'door' || deviceClass === 'gate') return open ? 'door-open' : 'door-closed';
      if (deviceClass === 'window') return open ? 'window-open' : 'window-closed';
      if (deviceClass === 'curtain') return open ? 'curtains' : 'curtains-closed';
      if (deviceClass === 'blind' || deviceClass === 'shade') return open ? 'blinds-open' : 'blinds';
      return open ? 'window-shutter-open' : 'window-shutter';
    }
    case 'binary_sensor': {
      const pair = BINARY_ICONS[deviceClass];
      if (pair) return value === 'on' ? pair[0] : pair[1];
      return value === 'on' ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline';
    }
    case 'sensor':
      return SENSOR_ICONS[deviceClass] ?? (attrString(state, 'unit_of_measurement') === '%' ? 'percent' : 'eye');
    case 'person':
    case 'device_tracker':
      return value === 'home' ? 'home-account' : 'account';
    case 'media_player':
      if (deviceClass === 'tv') return 'television';
      return value === 'playing' ? 'speaker-play' : 'speaker';
    case 'weather':
      return weatherIcon(value);
    case 'fan':
      return value === 'on' ? 'fan' : 'fan-off';
    case 'alarm_control_panel':
      if (value === 'disarmed') return 'shield-off';
      if (value === 'triggered') return 'bell-ring';
      return value.startsWith('armed') ? 'shield-lock' : 'shield-home';
    case 'sun':
      return value === 'above_horizon' ? 'white-balance-sunny' : 'weather-night';
    default:
      return DOMAIN_ICONS[domain] ?? 'help-circle-outline';
  }
}

/** The colour role for an entity's state. */
export function toneOf(state: EntityState | null | undefined, entityId: string): Tone {
  if (isUnavailable(state)) return 'unavailable';
  const domain = domainOf(entityId);
  const value = state!.state;
  switch (domain) {
    case 'climate': {
      const action = attrString(state, 'hvac_action');
      if (action === 'heating' || action === 'preheating' || (!action && value === 'heat')) return 'heat';
      if (action === 'cooling' || (!action && value === 'cool')) return 'cool';
      return value === 'off' ? 'off' : 'neutral';
    }
    case 'lock':
      return value === 'locked' ? 'success' : value === 'jammed' ? 'danger' : 'warning';
    case 'alarm_control_panel':
      if (value === 'triggered') return 'danger';
      if (value === 'pending' || value === 'arming') return 'warning';
      return value === 'disarmed' ? 'off' : 'success';
    case 'binary_sensor': {
      const deviceClass = attrString(state, 'device_class') ?? '';
      if (value !== 'on') return 'off';
      return ['smoke', 'gas', 'problem', 'safety', 'moisture', 'carbon_monoxide', 'tamper'].includes(deviceClass) ? 'danger' : 'on';
    }
    case 'cover':
    case 'valve':
      return value === 'open' || value === 'opening' ? 'on' : 'off';
    case 'person':
    case 'device_tracker':
      return value === 'home' ? 'success' : 'off';
    case 'media_player':
      return value === 'playing' ? 'on' : value === 'off' ? 'off' : 'neutral';
    case 'vacuum':
    case 'lawn_mower':
      return value === 'error' ? 'danger' : value === 'cleaning' || value === 'mowing' ? 'on' : 'neutral';
    case 'update':
      return value === 'on' ? 'info' : 'off';
    case 'sensor':
    case 'weather':
    case 'counter':
    case 'input_number':
    case 'number':
    case 'select':
    case 'input_select':
    case 'todo':
    case 'calendar':
      return 'neutral';
    default:
      return value === 'on' || value === 'open' || value === 'playing' || value === 'active' ? 'on' : value === 'off' ? 'off' : 'neutral';
  }
}

/** Domains whose state flips between on and off (or open and closed) when tapped. */
const TOGGLES = new Set(['light', 'switch', 'input_boolean', 'fan', 'automation', 'humidifier', 'siren', 'cover', 'media_player', 'climate', 'water_heater', 'remote', 'valve']);

export function canToggle(entityId: string): boolean {
  return TOGGLES.has(domainOf(entityId));
}

/**
 * The action with what the tile showed when it was drawn. A tap that changes an entity according to its state is
 * sent only while the entity still has that state (the phone checks with Home Assistant first), so a tile that is
 * out of date never switches the wrong way.
 */
export function expecting(action: Action, states: readonly (EntityState | null | undefined)[]): Action {
  if (action.kind !== 'service') return action;
  const expect = states.filter((s): s is EntityState => Boolean(s)).map((s) => ({ entity_id: s.entity_id, state: s.state }));
  return expect.length ? { ...action, expect } : action;
}

/**
 * What tapping an entity's switch does, worked out from the state the tile shows: lock or unlock, run, press, or
 * turn it on when it shows off and off when it shows on. Never `toggle`, which flips whatever the state is by then.
 * Nothing for an entity that cannot be reached.
 */
export function primaryAction(state: EntityState | null | undefined, entityId: string): Action | undefined {
  if (!state || isUnavailable(state)) return undefined;
  const domain = domainOf(entityId);
  const target = { entity_id: entityId };
  const call = (service: string): Action => ({ kind: 'service', domain, service, data: target });
  switch (domain) {
    case 'lock':
      return expecting(call(state.state === 'locked' ? 'unlock' : 'lock'), [state]);
    case 'scene':
    case 'script':
      return call('turn_on');
    case 'button':
    case 'input_button':
      return call('press');
    case 'automation':
      return call('trigger');
    case 'vacuum':
      return expecting(call(state.state === 'cleaning' ? 'return_to_base' : 'start'), [state]);
    case 'media_player':
      return expecting(call(state.state === 'playing' || state.state === 'buffering' ? 'media_pause' : state.state === 'off' ? 'turn_on' : 'media_play'), [state]);
    case 'cover':
      return expecting(call(isOn(state) ? 'close_cover' : 'open_cover'), [state]);
    case 'valve':
      return expecting(call(isOn(state) ? 'close_valve' : 'open_valve'), [state]);
    default:
      return canToggle(entityId) ? expecting(call(isOn(state) ? 'turn_off' : 'turn_on'), [state]) : undefined;
  }
}

export function isOn(state: EntityState | null | undefined): boolean {
  if (!state) return false;
  return ['on', 'open', 'opening', 'unlocked', 'playing', 'home', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only', 'active', 'cleaning'].includes(
    state.state,
  );
}

/** A widget whose entity no longer exists or isn't set. */
export function missingView(type: string, layout: View['layout'], entityId: string | undefined, config: WidgetConfig): View {
  return {
    type,
    layout,
    status: 'missing',
    title: config.name || (entityId ? words(entityId.slice(entityId.indexOf('.') + 1)) : 'Widget'),
    icon: 'help-circle-outline',
    tone: 'unavailable',
    value: '–',
    message: entityId ? 'Not found in Home Assistant' : 'Choose what to show',
    controls: [],
    tap: { kind: 'open-app' },
  };
}

/** The view's status from its entity. */
export function statusOf(state: EntityState | null | undefined): View['status'] {
  if (!state) return 'missing';
  return isUnavailable(state) ? 'unavailable' : 'ok';
}
