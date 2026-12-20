import { describe, expect, it } from 'vitest';
import { cardsFromTools, entitiesInTools, findForecast, findLinks, findTimeline, findTimelineCard, decodeCards, encodeCards, findStatuses, type Card, type CardLookup } from '../src/index.ts';

const entities: Record<string, { device: string | null; name: string }> = {
  'camera.workshop_printer': { device: 'dev-printer', name: 'Workshop printer' },
  'sensor.workshop_printer_progress': { device: 'dev-printer', name: 'Workshop printer progress' },
  'sensor.workshop_printer_nozzle': { device: 'dev-printer', name: 'Workshop printer nozzle' },
  'sensor.garage_charger_power': { device: 'dev-charger', name: 'Charger power' },
  'sensor.garage_charger_status': { device: 'dev-charger', name: 'Charger status' },
  'light.kitchen': { device: 'dev-kitchen', name: 'Kitchen light' },
  'light.hall': { device: 'dev-hall', name: 'Hall light' },
  'light.porch': { device: 'dev-porch', name: 'Porch light' },
  'light.attic': { device: 'dev-attic', name: 'Attic light' },
  'sun.sun': { device: null, name: 'Sun' },
  'climate.hallway': { device: 'dev-thermostat', name: 'Hallway thermostat' },
  'sensor.hallway_humidity': { device: 'dev-thermostat', name: 'Hallway humidity' },
  'camera.example_porch': { device: 'dev-doorbell-cam', name: 'Front door' },
  'person.alex': { device: null, name: 'Alex' },
  'zone.work': { device: null, name: 'Work' },
};

const locations: Record<string, { lat: number; lon: number; accuracy: number | null; radius: number | null; name: string | null }> = {
  'person.alex': { lat: 51.5012, lon: -0.1245, accuracy: 15, radius: null, name: 'Alex' },
  'zone.work': { lat: 51.5033, lon: -0.1195, accuracy: null, radius: 150, name: 'Work' },
};

const lookup: CardLookup = {
  deviceOf: (id) => entities[id]?.device,
  entitiesNamed: (name) =>
    Object.entries(entities)
      .filter(([, e]) => e.name.toLowerCase() === name.toLowerCase())
      .map(([id]) => id),
  deviceSize: (device) => Object.values(entities).filter((e) => e.device === device).length,
  locationOf: (id) => locations[id] ?? null,
};

const headlines = {
  ok: true,
  data: {
    articles: [
      { title: 'Town opens a floating library', url: 'https://news.example/library', source: { name: 'Example Daily' }, publishedAt: '2026-10-13T08:00:00Z', description: 'Books on a barge.' },
      { title: 'Record crop of giant marrows', url: 'https://news.example/marrows', source: 'Example Gazette', image: 'https://img.example/marrow.jpg' },
      { title: 'Not a link at all' },
    ],
  },
};

describe('links', () => {
  it('finds titled, linked items wherever the list is', () => {
    const items = findLinks(headlines);
    expect(items.map((i) => i.title)).toEqual(['Town opens a floating library', 'Record crop of giant marrows']);
    expect(items[0]).toMatchObject({ source: 'Example Daily', at: '2026-10-13T08:00:00Z', text: 'Books on a barge.', image: null });
    expect(items[1]!.image).toBe('https://img.example/marrow.jpg');
  });

  it('ignores lists of plain records and single items', () => {
    expect(findLinks({ rows: [{ name: 'a', value: 1 }, { name: 'b', value: 2 }] })).toEqual([]);
    expect(findLinks({ results: [{ title: 'Only one', url: 'https://x.example/' }] })).toEqual([]);
  });

  it('rejects links that are not web addresses', () => {
    expect(findLinks([{ title: 'a', url: 'javascript:alert(1)' }, { title: 'b', url: 'file:///etc' }])).toEqual([]);
  });
});

describe('devices', () => {
  it('finds a device from an entity id inside a path', () => {
    const cards = cardsFromTools(
      [{ name: 'printer_snapshot', result: { data: { summary: 'Idle', image: '/api/camera_proxy/camera.workshop_printer' } } }],
      lookup,
    );
    expect(cards).toEqual([{ kind: 'device', deviceId: 'dev-printer', entities: ['camera.workshop_printer'] }]);
  });

  it('finds entities by the names in a live context answer', () => {
    const live = 'Live Context: An overview:\n- names: Charger power\n  domain: sensor\n  state: \'7.2\'\n- names: Charger status, Charging\n  state: charging\n';
    expect(entitiesInTools([{ name: 'GetLiveContext', args: { area: 'Garage' }, result: live }], lookup)).toEqual([
      'sensor.garage_charger_power',
      'sensor.garage_charger_status',
    ]);
    expect(cardsFromTools([{ name: 'GetLiveContext', result: live }], lookup)).toEqual([
      { kind: 'device', deviceId: 'dev-charger', entities: ['sensor.garage_charger_power', 'sensor.garage_charger_status'] },
    ]);
  });

  it('gives no device cards for an overview of many devices', () => {
    const result = { lights: ['light.kitchen', 'light.hall', 'light.porch', 'light.attic'] };
    expect(cardsFromTools([{ name: 'overview', result }], lookup)).toEqual([]);
  });

  it('skips unknown ids, domains of web addresses and entities without a device', () => {
    const result = 'See https://www.example.com/x and sun.sun and light.missing';
    expect(cardsFromTools([{ name: 't', result }], lookup)).toEqual([]);
  });
});

describe('forecast', () => {
  const tool = {
    ok: true,
    data: {
      now: { condition: 'Partly cloudy', temperature: 11, rainChance: 5 },
      hours: [
        { time: '14:00', condition: 'Sunny', temperature: 15.2, rainChance: 0 },
        { time: '15:00', condition: 'Cloudy', temperature: 14.8, rainChance: 20 },
      ],
      days: [
        { date: '2026-10-14', condition: 'Sunny', max: 18, min: 8, rainChance: 40 },
        { date: '2026-10-15', condition: 'Rain', max: 15, min: 9, rainChance: 80 },
      ],
    },
  };

  it('reads now, hours and days', () => {
    expect(findForecast(tool)).toEqual({
      kind: 'forecast',
      now: { label: '', condition: 'Partly cloudy', temp: 11, low: null, rain: 5 },
      hours: [
        { label: '14:00', condition: 'Sunny', temp: 15.2, low: null, rain: 0 },
        { label: '15:00', condition: 'Cloudy', temp: 14.8, low: null, rain: 20 },
      ],
      days: [
        { label: '2026-10-14', condition: 'Sunny', temp: 18, low: 8, rain: 40 },
        { label: '2026-10-15', condition: 'Rain', temp: 15, low: 9, rain: 80 },
      ],
    });
  });

  it("reads Home Assistant's own forecast", () => {
    const ha = { 'weather.example': { forecast: [
      { datetime: '2026-10-14T12:00:00Z', condition: 'partlycloudy', temperature: 17, templow: 6, precipitation_probability: 10 },
      { datetime: '2026-10-15T12:00:00Z', condition: 'rainy', temperature: 13, templow: 7, precipitation_probability: 70 },
    ] } };
    expect(findForecast(ha)?.days.map((d) => [d.condition, d.temp, d.low, d.rain])).toEqual([
      ['partlycloudy', 17, 6, 10],
      ['rainy', 13, 7, 70],
    ]);
  });

  it('is not fooled by a single number', () => {
    expect(findForecast({ temperature: 21 })).toBeNull();
  });
});

describe('timeline', () => {
  it('finds departures', () => {
    const tool = { departures: [
      { scheduled: '08:12', destination: 'Riverside', platform: '2', status: 'On time' },
      { scheduled: '08:27', destination: 'Hilltop', platform: '1', status: 'Delayed' },
    ] };
    expect(findTimeline(tool)).toEqual([
      { time: '08:12', title: 'Riverside', detail: 'Platform 2', status: 'On time', tone: 'good' },
      { time: '08:27', title: 'Hilltop', detail: 'Platform 1', status: 'Delayed', tone: 'warn' },
    ]);
  });

  it('works out lateness, cancellations, whose list it is and a notice about it all', () => {
    const tool = {
      station: 'Riverside',
      messages: ['Engineering works between Riverside and Hilltop.'],
      departures: [
        { scheduled: '09:55', expected: '10:01', platform: '4', destination: 'Hilltop', operator: 'Valley Rail' },
        { scheduled: '10:00', expected: 'On time', platform: '3', destination: 'Lakeside' },
        { scheduled: '10:10', expected: 'Cancelled', destination: 'Old Town', cancelled: true, reason: 'A broken-down train' },
      ],
    };
    expect(findTimelineCard(tool)).toEqual({
      title: 'Riverside',
      notice: 'Engineering works between Riverside and Hilltop.',
      items: [
        { time: '09:55', title: 'Hilltop', detail: 'Platform 4 · Valley Rail', status: '+6 min', tone: 'warn', expected: '10:01' },
        { time: '10:00', title: 'Lakeside', detail: 'Platform 3', status: 'On time', tone: 'good' },
        { time: '10:10', title: 'Old Town', detail: 'A broken-down train', status: 'Cancelled', tone: 'bad' },
      ],
    });
    const cards = cardsFromTools([{ name: 'departures', result: tool }], lookup);
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });

  it('leaves weather and links to their own cards', () => {
    expect(findTimeline({ hours: [{ time: '1', temperature: 3, condition: 'x' }, { time: '2', temperature: 4, condition: 'y' }] })).toEqual([]);
    expect(findTimeline(headlines)).toEqual([]);
  });
});

describe('entity cards', () => {
  const withWeather: CardLookup = {
    ...lookup,
    deviceOf: (id) => (id === 'weather.example' ? 'dev-weather' : lookup.deviceOf(id)),
  };

  it('gives a thermostat its own card and its humidity sensor a device card', () => {
    const cards = cardsFromTools([{ name: 'state', result: 'climate.hallway is heating; sensor.hallway_humidity is 48' }], lookup);
    expect(cards).toEqual([
      { kind: 'entity', entityId: 'climate.hallway' },
      { kind: 'device', deviceId: 'dev-thermostat', entities: ['sensor.hallway_humidity'] },
    ]);
  });

  it('gives a camera on a small device its own card', () => {
    expect(cardsFromTools([{ name: 'snap', result: { image: '/api/camera_proxy/camera.example_porch' } }], lookup)).toEqual([
      { kind: 'entity', entityId: 'camera.example_porch' },
    ]);
  });

  it('gives a weather entity its own card rather than a device card', () => {
    expect(cardsFromTools([{ name: 'HassGetWeather', args: { name: 'weather.example' } }], withWeather)).toEqual([
      { kind: 'entity', entityId: 'weather.example' },
    ]);
  });

  it('prefers a forecast from a tool over the weather entity', () => {
    const cards = cardsFromTools(
      [{ name: 'forecast', args: { entity: 'weather.example' }, result: { now: { condition: 'Sunny', temperature: 20 } } }],
      withWeather,
    );
    expect(cards.map((c) => c.kind)).toEqual(['forecast']);
  });
});

describe('storage', () => {
  it('round-trips every kind', () => {
    const cards: Card[] = [
      { kind: 'forecast', now: { label: '', condition: 'Sunny', temp: 20, low: null, rain: null }, hours: [], days: [{ label: 'Mon', condition: null, temp: 3, low: -2, rain: 10 }] },
      { kind: 'timeline', items: [{ time: '08:00', title: 'Bins', detail: null }] },
      { kind: 'entity', entityId: 'weather.example' },
    ];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });

  it('round-trips links and device cards', () => {
    const cards: Card[] = [
      { kind: 'links', items: findLinks(headlines) },
      { kind: 'device', deviceId: 'dev-printer', entities: ['camera.workshop_printer'] },
    ];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });

  it('drops malformed cards', () => {
    const raw = [['l', [[null]]], ['d'], 'junk', ['d', 'dev', ['a', 3]]];
    expect(decodeCards(raw)).toEqual([{ kind: 'device', deviceId: 'dev', entities: ['a'] }]);
  });
});

describe('status lists', () => {
  it('reads lines and services with their status, problems first', () => {
    const tool = { lines: [
      { line: 'Blue line', status: 'Good service', reason: null },
      { line: 'Red line', status: 'Part suspended', reason: 'Signal failure near Hilltop' },
      { line: 'Green line', status: 'Minor delays' },
    ] };
    expect(findStatuses(tool)).toEqual([
      { name: 'Red line', status: 'Part suspended', tone: 'bad', reason: 'Signal failure near Hilltop' },
      { name: 'Green line', status: 'Minor delays', tone: 'warn', reason: null },
      { name: 'Blue line', status: 'Good service', tone: 'good', reason: null },
    ]);
  });

  it('takes one item only when its status clearly reads one way', () => {
    expect(findStatuses({ lines: [{ line: 'Blue line', status: 'Reduced service' }] })).toHaveLength(1);
    expect(findStatuses({ items: [{ name: 'Report', status: 'draft' }] })).toEqual([]);
  });

  it('leaves Home Assistant entities to their own cards', () => {
    expect(findStatuses({ e: [{ entity_id: 'light.a', name: 'A', state: 'on' }, { entity_id: 'light.b', name: 'B', state: 'off' }] })).toEqual([]);
  });
});
