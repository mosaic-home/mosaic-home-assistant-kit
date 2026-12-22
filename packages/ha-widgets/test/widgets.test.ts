import { describe, expect, it } from 'vitest';
import { WIDGET_TYPES, buildView, needsFor, newConfig, typesForEntity, widgetType, withDefaults } from '../src/index.ts';
import { iconPath } from '../src/icons.ts';
import type { EntityState, WidgetConfig, WidgetContext, WidgetData } from '../src/types.ts';

const NOW = Date.UTC(2026, 3, 14, 10, 0, 0);
const context: WidgetContext = { now: NOW, locale: 'en-GB', temperatureUnit: '°C' };

function state(entity_id: string, value: string, attributes: Record<string, unknown> = {}, last_changed?: string): EntityState {
  return { entity_id, state: value, attributes, ...(last_changed ? { last_changed } : {}) };
}

function data(...states: EntityState[]): WidgetData {
  return { states: Object.fromEntries(states.map((s) => [s.entity_id, s])) };
}

function config(type: string, entities: string[], options: WidgetConfig['options'] = {}): WidgetConfig {
  return { ...newConfig(type, entities), options: { ...newConfig(type, entities).options, ...options } };
}

describe('catalogue', () => {
  it('has unique ids, sizes within the minimum, and option defaults of the right kind', () => {
    const ids = WIDGET_TYPES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const type of WIDGET_TYPES) {
      expect(type.minSize.width).toBeLessThanOrEqual(type.size.width);
      expect(type.minSize.height).toBeLessThanOrEqual(type.size.height);
      for (const option of type.options) {
        if (option.kind === 'choice') expect(option.choices.map((c) => c.value)).toContain(option.default);
        if (option.kind === 'number') expect(option.default).toBeGreaterThanOrEqual(option.min);
      }
    }
  });

  it('offers the best-fitting types for an entity, the generic one last', () => {
    const ids = typesForEntity('climate.hall').map((t) => t.id);
    expect(ids[0]).toBe('thermostat');
    expect(ids[ids.length - 1]).toBe('entity');
    expect(typesForEntity('light.desk').map((t) => t.id)).toContain('light');
    expect(typesForEntity('light.desk').map((t) => t.id)).not.toContain('thermostat');
  });

  it('fills missing options and replaces ones of the wrong kind', () => {
    const filled = withDefaults({ type: 'light', entities: ['light.desk'], options: { step: 'lots' } });
    expect(filled.options).toEqual({ step: 20, tap: 'action' });
  });

  it('turns unknown types and failures into a view that says so', () => {
    const view = buildView({ type: 'teleporter', entities: [], options: {} }, data(), context);
    expect(view.status).toBe('unavailable');
    expect(view.message).toMatch(/newer version/);
  });

  it('shows a missing entity as not found', () => {
    const view = buildView(config('light', ['light.gone']), data(), context);
    expect(view.status).toBe('missing');
    expect(view.message).toBe('Not found in Home Assistant');
  });

  it('knows an icon for every name the widgets use by default', () => {
    expect(iconPath('lightbulb-on')).not.toBe(iconPath('no-such-icon'));
    expect(iconPath('mdi:sofa')).toBe(iconPath('sofa'));
    for (const type of WIDGET_TYPES) expect(iconPath(type.icon), type.id).not.toBe(iconPath('no-such-icon'));
  });
});

describe('light', () => {
  const desk = state('light.desk', 'on', { friendly_name: 'Desk lamp', brightness: 153, supported_color_modes: ['brightness'] });

  it('shows brightness, a switch and steps', () => {
    const view = buildView(config('light', ['light.desk']), data(desk), context);
    expect(view).toMatchObject({ title: 'Desk lamp', value: '60%', progress: 0.6, tone: 'on', icon: 'lightbulb-on' });
    const expect_ = [{ entity_id: 'light.desk', state: 'on' }];
    expect(view.toggle).toEqual({ on: true, action: { kind: 'service', domain: 'light', service: 'turn_off', data: { entity_id: 'light.desk' }, expect: expect_ } });
    expect(view.controls.map((c) => c.action)).toEqual([
      { kind: 'service', domain: 'light', service: 'turn_on', data: { entity_id: 'light.desk', brightness_step_pct: -20 }, expect: expect_ },
      { kind: 'service', domain: 'light', service: 'turn_on', data: { entity_id: 'light.desk', brightness_step_pct: 20 }, expect: expect_ },
    ]);
  });

  it('has no steps for an on/off light, and uses the widget name', () => {
    const plain = state('light.porch', 'off', { supported_color_modes: ['onoff'] });
    const view = buildView({ ...config('light', ['light.porch']), name: 'Porch' }, data(plain), context);
    expect(view).toMatchObject({ title: 'Porch', value: 'Off', tone: 'off' });
    expect(view.controls).toEqual([]);
  });

  it('does what the person chose on tap', () => {
    expect(buildView(config('light', ['light.desk'], { tap: 'app' }), data(desk), context).tap).toEqual({ kind: 'open-app' });
    expect(buildView(config('light', ['light.desk'], { tap: 'refresh' }), data(desk), context).tap).toEqual({ kind: 'refresh' });
  });
});

describe('switch-like types with several entities', () => {
  const kettle = state('switch.kettle', 'on', { friendly_name: 'Kettle plug' });
  const heater = state('switch.heater', 'off', { friendly_name: 'Heater plug' });
  const guests = state('input_boolean.guests', 'off', { friendly_name: 'Guests' });

  it('lists each one with its own switch, in the chosen order', () => {
    const view = buildView(config('switch', ['switch.heater', 'switch.kettle']), data(kettle, heater), context);
    expect(view).toMatchObject({ layout: 'list', status: 'ok', title: 'Switches', value: '1 on', tone: 'on' });
    expect(view.rows?.map((r) => [r.title, r.on])).toEqual([
      ['Heater plug', false],
      ['Kettle plug', true],
    ]);
    expect(view.rows?.[0]?.action).toEqual({ kind: 'service', domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.heater' }, expect: [{ entity_id: 'switch.heater', state: 'off' }] });
  });

  it('switches them all off while any is on, and all on when none is', () => {
    const some = buildView(config('switch', ['switch.heater', 'switch.kettle']), data(kettle, heater), context);
    expect(some.toggle).toEqual({
      on: true,
      action: {
        kind: 'service',
        domain: 'switch',
        service: 'turn_off',
        data: { entity_id: ['switch.heater', 'switch.kettle'] },
        expect: [
          { entity_id: 'switch.heater', state: 'off' },
          { entity_id: 'switch.kettle', state: 'on' },
        ],
      },
    });
    expect(some.tap).toEqual(some.toggle?.action);
    const none = buildView(config('switch', ['switch.heater', 'input_boolean.guests']), data(heater, guests), context);
    expect(none).toMatchObject({ value: 'All off', tone: 'off' });
    expect(none.toggle?.action).toEqual({
      kind: 'service',
      domain: 'homeassistant',
      service: 'turn_on',
      data: { entity_id: ['switch.heater', 'input_boolean.guests'] },
      expect: [
        { entity_id: 'switch.heater', state: 'off' },
        { entity_id: 'input_boolean.guests', state: 'off' },
      ],
    });
  });

  it('leaves out missing ones from the switch for all, and says when none are there', () => {
    const view = buildView(config('switch', ['switch.heater', 'switch.gone']), data(heater), context);
    expect(view.rows?.[1]).toMatchObject({ value: 'Not found', tone: 'unavailable' });
    expect(view.toggle?.action).toMatchObject({ data: { entity_id: ['switch.heater'] } });
    expect(buildView(config('switch', ['switch.gone', 'switch.lost']), data(), context)).toMatchObject({ status: 'missing' });
  });

  it('shows brightness and speed on the rows of lights and fans, and keeps one entity as before', () => {
    const desk = state('light.desk', 'on', { friendly_name: 'Desk lamp', brightness: 153 });
    const porch = state('light.porch', 'off', {});
    expect(buildView(config('light', ['light.desk', 'light.porch']), data(desk, porch), context).rows?.map((r) => r.detail)).toEqual(['60%', undefined]);
    const ceiling = state('fan.ceiling', 'on', { percentage: 50 });
    const desk2 = state('fan.desk', 'off', {});
    expect(buildView(config('fan', ['fan.ceiling', 'fan.desk']), data(ceiling, desk2), context)).toMatchObject({ layout: 'list', title: 'Fans', value: '1 on' });
    expect(buildView(config('switch', ['switch.kettle']), data(kettle), context)).toMatchObject({ layout: 'tile', title: 'Kettle plug' });
  });

  it('needs at least one and takes a few', () => {
    for (const id of ['switch', 'light', 'fan']) expect(widgetType(id)?.entities).toMatchObject({ count: 'many', min: 1 });
    expect(widgetType('switch')?.name).toBe('Switch or plug');
  });
});

describe('thermostat', () => {
  const hall = state('climate.hall', 'heat', {
    friendly_name: 'Hall',
    current_temperature: 19.5,
    temperature: 21,
    min_temp: 7,
    max_temp: 21.5,
    target_temp_step: 0.5,
    hvac_action: 'heating',
  });

  it('shows the room temperature, the target and what it is doing', () => {
    const view = buildView(config('thermostat', ['climate.hall']), data(hall), context);
    expect(view).toMatchObject({ value: '19.5°', detail: 'Target 21°', subtitle: 'Heating', tone: 'heat' });
  });

  it('steps the target within its limits', () => {
    const view = buildView(config('thermostat', ['climate.hall']), data(hall), context);
    const [cooler, warmer, power] = view.controls;
    expect(cooler!.action).toMatchObject({ service: 'set_temperature', data: { temperature: 20.5 } });
    expect(warmer!.action).toMatchObject({ data: { temperature: 21.5 } });
    expect(power!.action).toMatchObject({ service: 'turn_off' });
  });

  it('can put the target in the big number', () => {
    const view = buildView(config('thermostat', ['climate.hall'], { big: 'target' }), data(hall), context);
    expect(view).toMatchObject({ value: '21°', detail: 'Now 19.5°' });
  });

  it('handles a heat/cool range', () => {
    const range = state('climate.flat', 'heat_cool', { current_temperature: 22, target_temp_low: 20, target_temp_high: 24, target_temp_step: 1 });
    const view = buildView(config('thermostat', ['climate.flat']), data(range), context);
    expect(view.detail).toBe('Target 20°–24°');
    expect(view.controls[1]!.action).toMatchObject({ data: { target_temp_low: 21, target_temp_high: 25 } });
  });
});

describe('lock', () => {
  it('only locks unless unlocking is allowed', () => {
    const front = state('lock.front', 'locked', { friendly_name: 'Front door' });
    expect(buildView(config('lock', ['lock.front'], { tap: 'action' }), data(front), context)).toMatchObject({ controls: [], tap: { kind: 'refresh' }, tone: 'success' });
    const allowed = buildView(config('lock', ['lock.front'], { unlock: true, tap: 'action' }), data(front), context);
    expect(allowed.tap).toMatchObject({ service: 'unlock' });
    const open = buildView(config('lock', ['lock.front'], { tap: 'action' }), data(state('lock.front', 'unlocked')), context);
    expect(open.tap).toMatchObject({ service: 'lock' });
    expect(open.tone).toBe('warning');
  });
});

describe('media', () => {
  it('shows what is playing with the controls the player supports', () => {
    const player = state('media_player.lounge', 'playing', {
      friendly_name: 'Lounge',
      media_title: 'Northern Static',
      media_artist: 'The Quiet Hours',
      entity_picture: '/api/media_player_proxy/media_player.lounge?token=x',
      supported_features: 16 | 32 | 1 | 16384,
    });
    const view = buildView(config('media', ['media_player.lounge']), data(player), context);
    expect(view).toMatchObject({ title: 'Northern Static', detail: 'The Quiet Hours', subtitle: 'Lounge', picture: { kind: 'url' } });
    expect(view.controls.map((c) => c.id)).toEqual(['previous', 'play', 'next']);
    expect(view.controls[1]!.icon).toBe('pause');
  });
});

describe('timer', () => {
  it('counts down to when it finishes', () => {
    const tea = state('timer.tea', 'active', { finishes_at: new Date(NOW + 185_000).toISOString(), remaining: '0:03:05' });
    const view = buildView(config('timer', ['timer.tea']), data(tea), context);
    expect(view).toMatchObject({ value: '3:05', countdown: NOW + 185_000, tone: 'on' });
    expect(view.tap).toMatchObject({ service: 'pause' });
  });
});

describe('graph', () => {
  it('needs history and draws a series with its range', () => {
    const cfg = config('graph', ['sensor.outside'], { hours: '24' });
    expect(needsFor(cfg, context)).toEqual([
      { kind: 'state', entityId: 'sensor.outside' },
      { kind: 'history', entityId: 'sensor.outside', hours: 24 },
    ]);
    const history: [number, string][] = [
      [NOW - 30 * 3_600_000, '9'],
      [NOW - 20 * 3_600_000, '10'],
      [NOW - 10 * 3_600_000, 'unavailable'],
      [NOW - 2 * 3_600_000, '14'],
    ];
    const view = buildView(
      cfg,
      { ...data(state('sensor.outside', '14', { unit_of_measurement: '°C', device_class: 'temperature' })), history: { 'sensor.outside': history } },
      context,
    );
    expect(view.series!.min).toBe(9);
    expect(view.series!.max).toBe(14);
    expect(view.series!.points.length).toBe(48);
    expect(view).toMatchObject({ value: '14', unit: '°C', icon: 'thermometer', detail: '9–14 °C · 24 h' });
  });
});

describe('graph without changes', () => {
  it('draws a steady line at the current value', () => {
    const view = buildView(config('graph', ['sensor.cellar']), { ...data(state('sensor.cellar', '12', { unit_of_measurement: '°C' })), history: {} }, context);
    expect(view.series).toMatchObject({ points: [12, 12], min: 11, max: 13 });
    expect(view.detail).toBe('Steady · 24 h');
  });
});

describe('weather', () => {
  it('shows now and the forecast days', () => {
    const cfg = config('weather', ['weather.example']);
    expect(needsFor(cfg, context)[1]).toEqual({ kind: 'service', id: 'forecast', domain: 'weather', service: 'get_forecasts', data: { entity_id: 'weather.example', type: 'daily' } });
    const view = buildView(
      cfg,
      {
        ...data(state('weather.example', 'rainy', { temperature: 12.4, humidity: 81, temperature_unit: '°C' })),
        responses: {
          forecast: {
            'weather.example': {
              forecast: [
                { datetime: new Date(NOW).toISOString(), condition: 'rainy', temperature: 13, templow: 8, precipitation_probability: 70 },
                { datetime: new Date(NOW + 86_400_000).toISOString(), condition: 'sunny', temperature: 16, templow: 7 },
              ],
            },
          },
        },
      },
      context,
    );
    expect(view).toMatchObject({ value: '12.4°', subtitle: 'Rainy', detail: 'Humidity 81%', icon: 'weather-rainy' });
    expect(view.days).toEqual([
      { label: 'Today', icon: 'weather-rainy', high: '13°', low: '8°', precipitation: '70%' },
      { label: 'Wed', icon: 'weather-sunny', high: '16°', low: '7°' },
    ]);
  });
});

describe('lists', () => {
  it('lists people, everyone when none are chosen', () => {
    const cfg = config('people', []);
    expect(needsFor(cfg, context)).toEqual([{ kind: 'domain', domain: 'person' }]);
    const view = buildView(
      cfg,
      { states: {}, domains: { person: [state('person.ann', 'home', { friendly_name: 'Ann' }), state('person.bo', 'not_home', { friendly_name: 'Bo' })] } },
      context,
    );
    expect(view.value).toBe('1 home');
    expect(view.rows!.map((r) => [r.title, r.value, r.tone])).toEqual([
      ['Ann', 'Home', 'success'],
      ['Bo', 'Away', 'off'],
    ]);
    // Drawn as faces, as the Location widget's people are.
    expect(view.rows!.map((r) => [r.initials, r.brief])).toEqual([
      ['A', 'Home'],
      ['B', 'Away'],
    ]);
  });

  it('ticks to-do items off', () => {
    const cfg = config('todo', ['todo.shopping']);
    const view = buildView(
      cfg,
      {
        ...data(state('todo.shopping', '2', { friendly_name: 'Shopping' })),
        responses: { items: { 'todo.shopping': { items: [{ uid: 'a1', summary: 'Oat milk', status: 'needs_action' }, { uid: 'b2', summary: 'Bread', status: 'needs_action' }] } } },
      },
      context,
    );
    expect(view.value).toBe('2 items');
    expect(view.rows![0]).toMatchObject({ title: 'Oat milk', action: { service: 'update_item', data: { entity_id: 'todo.shopping', item: 'a1', status: 'completed' } } });
  });

  it('turns all lights off at once', () => {
    const view = buildView(
      config('lights-on', []),
      { states: {}, domains: { light: [state('light.a', 'on'), state('light.b', 'off'), state('light.c', 'on')] } },
      context,
    );
    expect(view.value).toBe('2');
    expect(view.controls[0]!.action).toEqual({ kind: 'service', domain: 'light', service: 'turn_off', data: { entity_id: ['light.a', 'light.c'] } });
  });

  it('lists low batteries lowest first', () => {
    const view = buildView(
      config('batteries', [], { below: 30 }),
      {
        states: {},
        domains: {
          sensor: [
            state('sensor.door_battery', '25', { device_class: 'battery' }),
            state('sensor.remote_battery', '5', { device_class: 'battery' }),
            state('sensor.phone_battery', '90', { device_class: 'battery' }),
            state('sensor.outside', '4', { device_class: 'temperature' }),
          ],
        },
      },
      context,
    );
    expect(view.rows!.map((r) => [r.id, r.tone])).toEqual([
      ['sensor.remote_battery', 'danger'],
      ['sensor.door_battery', 'warning'],
    ]);
  });

  it('sorts calendar events across calendars', () => {
    const cfg = config('calendar', ['calendar.work', 'calendar.home']);
    const view = buildView(
      cfg,
      {
        states: {},
        responses: {
          events: {
            'calendar.work': { events: [{ start: new Date(NOW + 7_200_000).toISOString(), summary: 'Review' }] },
            'calendar.home': { events: [{ start: new Date(NOW + 3_600_000).toISOString(), summary: 'Dentist', location: 'High Street' }] },
          },
        },
      },
      context,
    );
    expect(view.rows!.map((r) => r.title)).toEqual(['Dentist', 'Review']);
    expect(view.value).toBe('Dentist');
  });
});

describe('assist', () => {
  it('asks on tap and shows the last answer', () => {
    const cfg = config('assist', [], { prompt: 'Is the garage open?' });
    expect(buildView(cfg, { states: {} }, context)).toMatchObject({ title: 'Is the garage open?', tap: { kind: 'assist', text: 'Is the garage open?' } });
    const answered = buildView(cfg, { states: {}, responses: { answer: { text: 'It is closed.', at: NOW - 120_000 } } }, context);
    expect(answered).toMatchObject({ value: 'It is closed.', detail: '2 min ago' });
  });
});

describe('every type', () => {
  it('builds without throwing, with and without data', () => {
    for (const type of WIDGET_TYPES) {
      const cfg = config(type.id, type.entities.count === 'none' ? [] : [`${type.entities.domains[0] ?? 'sensor'}.sample`]);
      expect(() => type.build(cfg, { states: {} }, context), type.id).not.toThrow();
      const sample = state(cfg.entities[0] ?? 'sensor.sample', 'unavailable');
      const view = buildView(cfg, data(sample), context);
      expect(view.type, type.id).toBe(type.id);
      expect(widgetType(type.id)).toBe(type);
    }
  });
});

describe('React renderer', () => {
  it('draws a view for each size without a DOM', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { WidgetView } = await import('../src/react/index.ts');
    const desk = state('light.desk', 'on', { friendly_name: 'Desk lamp', brightness: 255, supported_color_modes: ['brightness'] });
    const view = buildView(config('light', ['light.desk']), data(desk), context);
    for (const size of [{ width: 1, height: 1 }, { width: 2, height: 1 }, { width: 2, height: 2 }, { width: 4, height: 2 }]) {
      const html = renderToStaticMarkup(createElement(WidgetView, { view, size, icon: iconPath }));
      expect(html).toContain('Desk lamp');
      expect(html).toContain('mhw-tone-on');
    }
    const small = renderToStaticMarkup(createElement(WidgetView, { view, size: { width: 1, height: 1 }, icon: iconPath }));
    expect(small).toContain('mhw-small');
    expect(small).not.toContain('mhw-controls');
  });
});
