import { describe, expect, it } from 'vitest';
import { OFFLINE_ICON, OFFLINE_TEXT, WIDGET_TYPES, buildView, expecting, isUnavailable, newConfig, primaryAction, stateText } from '../src/index.ts';
import type { EntityState, WidgetContext, WidgetData } from '../src/types.ts';
import type { Action, View } from '../src/view.ts';

const context: WidgetContext = { now: Date.UTC(2026, 3, 14, 10, 0, 0), locale: 'en-GB', temperatureUnit: '°C' };

function state(entity_id: string, value: string, attributes: Record<string, unknown> = {}): EntityState {
  return { entity_id, state: value, attributes };
}

function data(...states: EntityState[]): WidgetData {
  return { states: Object.fromEntries(states.map((s) => [s.entity_id, s])), domains: {}, history: {}, responses: {} };
}

/** Every service action a view offers: its tap, switch, buttons and rows. */
function services(view: View): Extract<Action, { kind: 'service' }>[] {
  const all = [view.tap, view.toggle?.action, ...view.controls.map((c) => c.action), ...(view.rows ?? []).map((r) => r.action)];
  return all.filter((a): a is Extract<Action, { kind: 'service' }> => a?.kind === 'service');
}

describe('offline entities', () => {
  it('says Offline for unavailable and Unknown for unknown, never a state', () => {
    expect(stateText(state('switch.desk_plug', 'unavailable'))).toBe('Offline');
    expect(OFFLINE_TEXT).toBe('Offline');
    expect(stateText(state('switch.desk_plug', 'unknown'))).toBe('Unknown');
    expect(isUnavailable(state('switch.desk_plug', 'unavailable'))).toBe(true);
    expect(isUnavailable(state('switch.desk_plug', 'unknown'))).toBe(true);
    expect(isUnavailable(state('switch.desk_plug', 'off'))).toBe(false);
  });

  it('treats the resting unknown of a button or scene as an ordinary state', () => {
    expect(isUnavailable(state('button.doorbell', 'unknown'))).toBe(false);
    expect(isUnavailable(state('scene.evening', 'unknown'))).toBe(false);
    expect(isUnavailable(state('button.doorbell', 'unavailable'))).toBe(true);
    const view = buildView(newConfig('button', ['button.doorbell']), data(state('button.doorbell', 'unknown')), context);
    expect(view).toMatchObject({ status: 'ok', tap: { kind: 'service', service: 'press' } });
  });

  // Types that do not show one entity's state in words or whose domain is not a device state.
  const KNOWN_OTHER = new Set(['location', 'people', 'group', 'calendar', 'assist', 'template', 'lights-on', 'openings', 'batteries']);

  for (const word of ['unavailable', 'unknown'] as const) {
    it(`draws every widget type with a ${word} entity as offline: its own look, no switch, nothing to run`, () => {
      for (const type of WIDGET_TYPES) {
        if (type.entities.count === 'none' || KNOWN_OTHER.has(type.id)) continue;
        // A button rests at unknown until it is pressed (see the test above).
        if (type.id === 'button' && word === 'unknown') continue;
        const id = `${type.entities.domains[0] ?? 'sensor'}.desk_plug`;
        const view = buildView(newConfig(type.id, [id]), data(state(id, word)), context);
        const label = `${type.id} ${word}`;
        expect(view.status, label).toBe('unavailable');
        expect(view.tone, label).toBe('unavailable');
        expect(view.icon, label).toBe(OFFLINE_ICON);
        expect(view.toggle, label).toBeUndefined();
        expect(view.controls, label).toEqual([]);
        expect(services(view), label).toEqual([]);
        if (view.value !== undefined) expect(view.value, label).toBe(word === 'unavailable' ? 'Offline' : 'Unknown');
        expect(view.value ?? '', label).not.toMatch(/^(off|on|0 items|–)$/i);
      }
    });
  }

  it('shows an offline switch as Offline, not Off, with no switch to tap', () => {
    const view = buildView(newConfig('switch', ['switch.desk_plug']), data(state('switch.desk_plug', 'unavailable', { friendly_name: 'Desk plug' })), context);
    expect(view).toMatchObject({ title: 'Desk plug', value: 'Offline', tone: 'unavailable', icon: OFFLINE_ICON, status: 'unavailable' });
    expect(view.toggle).toBeUndefined();
    expect(view.tap).toEqual({ kind: 'refresh' });
  });

  it('shows offline rows as Offline with no switch and no action, in a switch list and an entity list', () => {
    const plug = state('switch.desk_plug', 'unavailable', { friendly_name: 'Desk plug' });
    const heater = state('switch.heater', 'on', { friendly_name: 'Heater' });
    const list = buildView(newConfig('switch', ['switch.desk_plug', 'switch.heater']), data(plug, heater), context);
    expect(list.rows?.[0]).toEqual({ id: 'switch.desk_plug', icon: OFFLINE_ICON, title: 'Desk plug', value: 'Offline', tone: 'unavailable' });
    expect(list.rows?.[1]).toMatchObject({ on: true, tone: 'on' });
    const group = buildView(newConfig('group', ['switch.desk_plug', 'switch.heater']), data(plug, heater), context);
    expect(group.rows?.[0]).toMatchObject({ value: 'Offline', tone: 'unavailable' });
    expect(group.rows?.[0]?.on).toBeUndefined();
    expect(group.rows?.[0]?.action).toBeUndefined();
    const unknown = buildView(newConfig('group', ['switch.desk_plug']), data(state('switch.desk_plug', 'unknown', { friendly_name: 'Desk plug' })), context);
    expect(unknown.rows?.[0]).toMatchObject({ value: 'Unknown', tone: 'unavailable' });
  });

  it('never calls a list Off while its entities are offline', () => {
    const a = state('switch.desk_plug', 'unavailable', { friendly_name: 'Desk plug' });
    const b = state('switch.fan_plug', 'unavailable', { friendly_name: 'Fan plug' });
    const heater = state('switch.heater', 'off', { friendly_name: 'Heater' });
    const gone = buildView(newConfig('switch', ['switch.desk_plug', 'switch.fan_plug']), data(a, b), context);
    expect(gone).toMatchObject({ status: 'unavailable', value: 'Offline', tone: 'unavailable', icon: OFFLINE_ICON });
    expect(gone.toggle).toBeUndefined();
    const mixed = buildView(newConfig('switch', ['switch.desk_plug', 'switch.heater']), data(a, heater), context);
    expect(mixed).toMatchObject({ status: 'ok', value: 'None on', detail: '1 offline', tone: 'warning' });
    expect(mixed.toggle?.action).toMatchObject({ service: 'turn_on', data: { entity_id: ['switch.heater'] }, expect: [{ entity_id: 'switch.heater', state: 'off' }] });
  });
});

describe('a tap never guesses', () => {
  it('turns on what shows off and off what shows on, never toggles', () => {
    expect(primaryAction(state('switch.heater', 'off'), 'switch.heater')).toEqual({
      kind: 'service',
      domain: 'switch',
      service: 'turn_on',
      data: { entity_id: 'switch.heater' },
      expect: [{ entity_id: 'switch.heater', state: 'off' }],
    });
    expect(primaryAction(state('switch.heater', 'on'), 'switch.heater')).toMatchObject({ service: 'turn_off', expect: [{ entity_id: 'switch.heater', state: 'on' }] });
    expect(primaryAction(state('input_boolean.guests', 'off'), 'input_boolean.guests')).toMatchObject({ service: 'turn_on' });
    expect(primaryAction(state('climate.hall', 'heat'), 'climate.hall')).toMatchObject({ service: 'turn_off' });
    expect(primaryAction(state('climate.hall', 'off'), 'climate.hall')).toMatchObject({ service: 'turn_on' });
    expect(primaryAction(state('fan.bedroom', 'on'), 'fan.bedroom')).toMatchObject({ service: 'turn_off' });
  });

  it('plays or pauses by the shown state, never play_pause', () => {
    expect(primaryAction(state('media_player.den', 'playing'), 'media_player.den')).toMatchObject({ service: 'media_pause', expect: [{ entity_id: 'media_player.den', state: 'playing' }] });
    expect(primaryAction(state('media_player.den', 'paused'), 'media_player.den')).toMatchObject({ service: 'media_play' });
    expect(primaryAction(state('media_player.den', 'idle'), 'media_player.den')).toMatchObject({ service: 'media_play' });
    expect(primaryAction(state('media_player.den', 'off'), 'media_player.den')).toMatchObject({ service: 'turn_on' });
  });

  it('opens or closes covers and valves by the shown state', () => {
    expect(primaryAction(state('cover.garage', 'closed'), 'cover.garage')).toMatchObject({ service: 'open_cover' });
    expect(primaryAction(state('cover.garage', 'open'), 'cover.garage')).toMatchObject({ service: 'close_cover' });
    expect(primaryAction(state('valve.water', 'open'), 'valve.water')).toMatchObject({ service: 'close_valve' });
  });

  it('keeps lock and vacuum by the shown state, and carries what was shown', () => {
    expect(primaryAction(state('lock.door', 'locked'), 'lock.door')).toMatchObject({ service: 'unlock', expect: [{ entity_id: 'lock.door', state: 'locked' }] });
    expect(primaryAction(state('vacuum.hall', 'cleaning'), 'vacuum.hall')).toMatchObject({ service: 'return_to_base', expect: [{ entity_id: 'vacuum.hall', state: 'cleaning' }] });
    expect(primaryAction(state('vacuum.hall', 'docked'), 'vacuum.hall')).toMatchObject({ service: 'start' });
  });

  it('has nothing to compare for scenes, scripts, buttons and automations', () => {
    expect(primaryAction(state('scene.evening', 'scening'), 'scene.evening')).toEqual({ kind: 'service', domain: 'scene', service: 'turn_on', data: { entity_id: 'scene.evening' } });
    expect(primaryAction(state('button.doorbell', 'unknown'), 'button.doorbell')).toEqual({ kind: 'service', domain: 'button', service: 'press', data: { entity_id: 'button.doorbell' } });
  });

  it('offers no action for an offline or missing entity', () => {
    for (const word of ['unavailable', 'unknown']) {
      for (const id of ['switch.heater', 'light.desk', 'lock.door', 'media_player.den', 'cover.garage', 'vacuum.hall', 'climate.hall']) {
        expect(primaryAction(state(id, word), id), `${id} ${word}`).toBeUndefined();
      }
    }
    expect(primaryAction(null, 'switch.heater')).toBeUndefined();
  });

  it('never sends toggle or play_pause from any widget, in any state', () => {
    const samples: [string, string[]][] = [
      ['on', ['on']],
      ['off', ['off']],
      ['playing', ['playing']],
      ['closed', ['closed']],
    ];
    for (const type of WIDGET_TYPES) {
      if (type.entities.count === 'none') continue;
      const domain = type.entities.domains[0] ?? 'sensor';
      for (const [value] of samples) {
        const ids = [`${domain}.one`, `${domain}.two`];
        const view: View = buildView(newConfig(type.id, ids), data(...ids.map((id) => state(id, value, { supported_features: 255 }))), context);
        for (const action of services(view)) {
          expect(action.service, `${type.id} ${value}`).not.toMatch(/(^toggle$|play_pause)/);
        }
      }
    }
  });

  it('carries what each entity showed on the switch for all', () => {
    const heater = state('switch.heater', 'on');
    const kettle = state('switch.kettle', 'off');
    const view = buildView(newConfig('switch', ['switch.heater', 'switch.kettle']), data(heater, kettle), context);
    expect(view.toggle?.action).toEqual({
      kind: 'service',
      domain: 'switch',
      service: 'turn_off',
      data: { entity_id: ['switch.heater', 'switch.kettle'] },
      expect: [
        { entity_id: 'switch.heater', state: 'on' },
        { entity_id: 'switch.kettle', state: 'off' },
      ],
    });
  });

  it('carries what was shown on the controls that depend on it', () => {
    const lamp = state('light.desk', 'on', { brightness: 100, supported_color_modes: ['brightness'] });
    expect(buildView(newConfig('light', ['light.desk']), data(lamp), context).controls[0]?.action).toMatchObject({ expect: [{ entity_id: 'light.desk', state: 'on' }] });
    const player = state('media_player.den', 'playing', { supported_features: 0 });
    const play = buildView(newConfig('media', ['media_player.den']), data(player), context).controls.find((c) => c.id === 'play');
    expect(play?.action).toMatchObject({ service: 'media_pause', expect: [{ entity_id: 'media_player.den', state: 'playing' }] });
    const lock = state('lock.door', 'unlocked');
    expect(buildView(newConfig('lock', ['lock.door']), data(lock), context).controls[0]?.action).toMatchObject({ service: 'lock', expect: [{ entity_id: 'lock.door', state: 'unlocked' }] });
  });

  it('adds expectations only to service actions', () => {
    expect(expecting({ kind: 'refresh' }, [state('switch.heater', 'on')])).toEqual({ kind: 'refresh' });
    const service: Action = { kind: 'service', domain: 'switch', service: 'turn_off' };
    expect(expecting(service, [])).toEqual(service);
    expect(expecting(service, [null, undefined])).toEqual(service);
  });
});

describe('React renderer, offline', () => {
  it('draws an offline widget at every size with the word Offline, the disconnected icon and no faint class', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { WidgetView } = await import('../src/react/index.ts');
    const { iconPath } = await import('../src/icons.ts');
    const plug = state('switch.desk_plug', 'unavailable', { friendly_name: 'Desk plug' });
    const view = buildView(newConfig('switch', ['switch.desk_plug']), data(plug), context);
    for (const size of [{ width: 1, height: 1 }, { width: 2, height: 1 }, { width: 2, height: 2 }, { width: 4, height: 2 }]) {
      const html = renderToStaticMarkup(createElement(WidgetView, { view, size, icon: iconPath }));
      expect(html, `${size.width}x${size.height}`).toContain('Offline');
      expect(html).toContain('mhw-offline');
      expect(html).toContain('mhw-tone-unavailable');
      expect(html).toContain(iconPath(OFFLINE_ICON));
      expect(html).not.toContain('mhw-dim');
      expect(html).not.toContain('role="switch"');
    }
  });

  it('keeps a missing entity faint, apart from an offline one', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { WidgetView } = await import('../src/react/index.ts');
    const { iconPath } = await import('../src/icons.ts');
    const view = buildView(newConfig('switch', ['switch.gone']), data(), context);
    const html = renderToStaticMarkup(createElement(WidgetView, { view, size: { width: 2, height: 2 }, icon: iconPath }));
    expect(html).toContain('mhw-dim');
    expect(html).not.toContain('mhw-offline');
  });
});
