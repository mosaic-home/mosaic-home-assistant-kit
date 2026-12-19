import { describe, expect, it } from 'vitest';
import {
  cardsFromTools,
  decodeCards,
  encodeCards,
  findFacts,
  findHistory,
  findMedia,
  findProgress,
  type Card,
  type CardLookup,
} from '../src/index.ts';

const locations: Record<string, { lat: number; lon: number; accuracy: number | null; radius: number | null; name: string | null }> = {
  'person.alex': { lat: 51.5012, lon: -0.1245, accuracy: 15, radius: null, name: 'Alex' },
  'zone.work': { lat: 51.5033, lon: -0.1195, accuracy: null, radius: 150, name: 'Work' },
};

const lookup: CardLookup = {
  deviceOf: (id) => (id in locations ? null : undefined),
  entitiesNamed: () => [],
  deviceSize: () => 0,
  locationOf: (id) => locations[id] ?? null,
};

describe('progress', () => {
  it('reads a list of downloads', () => {
    const tool = { ok: true, data: { downloads: [
      { name: 'Holiday film', progress: 0.42, state: 'downloading', eta: '12 min' },
      { name: 'Album', progress: 1, state: 'seeding' },
    ] } };
    expect(findProgress(tool)).toEqual([
      { name: 'Holiday film', percent: 42, status: 'downloading', detail: '12 min' },
      { name: 'Album', percent: 1, status: 'seeding', detail: null },
    ]);
  });

  it('reads a single job named by its key', () => {
    expect(findProgress({ data: { print: { state: 'printing', percent: 63, timeLeft: '1 h 5 min' } } })).toEqual([
      { name: 'print', percent: 63, status: 'printing', detail: '1 h 5 min' },
    ]);
  });

  it('ignores a bare number with nothing to name it', () => {
    expect(findProgress({ progress: 40 })).toEqual([]);
  });
});

describe('history', () => {
  const base = Date.parse('2026-10-15T00:00:00Z');
  const hourly = (i: number) => new Date(base + i * 3600_000).toISOString();

  it('reads timed values, named and with a unit', () => {
    const tool = { data: { name: 'Living room', unit: '°C', history: [0, 1, 2, 3, 4].map((i) => ({ time: hourly(i), value: 20 + i / 2 })) } };
    expect(findHistory(tool)).toEqual([
      { name: 'Living room', unit: '°C', points: [0, 1, 2, 3, 4].map((i) => [base + i * 3600_000, 20 + i / 2]) },
    ]);
  });

  it("reads Home Assistant's compressed history, one series per entity", () => {
    const tool = {
      'sensor.power': [{ s: '120', lu: base / 1000 }, { s: '180', lu: base / 1000 + 60 }, { s: '90', lu: base / 1000 + 120 }, { s: '100', lu: base / 1000 + 180 }],
    };
    expect(findHistory(tool)).toEqual([{ name: 'sensor.power', unit: null, points: [[base, 120], [base + 60_000, 180], [base + 120_000, 90], [base + 180_000, 100]] }]);
  });

  it('thins long series and leaves weather to the forecast', () => {
    const long = Array.from({ length: 500 }, (_, i) => [base / 1000 + i * 60, i]);
    expect(findHistory({ data: long })[0]!.points).toHaveLength(96);
    expect(findHistory({ hours: [0, 1, 2, 3].map((i) => ({ time: hourly(i), temperature: 10, condition: 'Sunny' })) })).toEqual([]);
  });
});

describe('media', () => {
  it('reads tracks with artists and lengths', () => {
    const tool = { results: [
      { title: 'Lanterns', artist: 'The Paper Owls', durationMs: 222_000 },
      { title: 'Tidewater', artists: [{ name: 'Mira Vale' }, { name: 'Odd Harbour' }], duration: 185 },
    ] };
    expect(findMedia(tool)).toEqual([
      { title: 'Lanterns', subtitle: 'The Paper Owls', meta: '3:42', image: null, kind: 'music' },
      { title: 'Tidewater', subtitle: 'Mira Vale, Odd Harbour', meta: '3:05', image: null, kind: 'music' },
    ]);
  });

  it('reads films and episodes', () => {
    const tool = [
      { title: 'The Long Lighthouse', year: 2024, runtime: 112, poster: 'https://img.example/p.jpg' },
      { title: 'Pilot', show: 'Harbour Lights', season: 1, episode: 2 },
    ];
    expect(findMedia(tool)).toEqual([
      { title: 'The Long Lighthouse', subtitle: null, meta: '2024 · 1 h 52 min', image: 'https://img.example/p.jpg', kind: 'video' },
      { title: 'Pilot', subtitle: 'Harbour Lights', meta: 'S1 E2', image: null, kind: 'video' },
    ]);
  });

  it('takes the list before the links card does', () => {
    const tool = { results: [
      { title: 'A', year: 2020, url: 'https://films.example/a' },
      { title: 'B', year: 2021, url: 'https://films.example/b' },
    ] };
    expect(cardsFromTools([{ name: 'films', result: tool }], lookup).map((c) => c.kind)).toEqual(['media']);
  });
});

describe('facts', () => {
  it('reads a few plain values from an envelope', () => {
    const tool = { ok: true, data: { enabled: true, blockedToday: 19.53, queriesToday: 41200 }, summary: 'On', changed: false };
    expect(findFacts(tool)).toEqual([
      { label: 'Enabled', value: 'Yes' },
      { label: 'Blocked today', value: '19.53' },
      { label: 'Queries today', value: '41200' },
    ]);
    expect(cardsFromTools([{ name: 'status', result: tool }], lookup)).toEqual([{ kind: 'facts', items: findFacts(tool) }]);
  });

  it('stays out of the way', () => {
    expect(findFacts({ ok: true, data: { only: 1 } })).toEqual([]);
    expect(findFacts({ data: { a: 1, b: { nested: true } } })).toEqual([]);
    expect(findFacts({ data: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i])) })).toEqual([]);
    // Another card from the reply wins.
    const withLinks = { a: 1, b: 2, list: [{ title: 'x', url: 'https://x.example' }, { title: 'y', url: 'https://y.example' }] };
    expect(cardsFromTools([{ name: 't', result: withLinks }], lookup).map((c) => c.kind)).toEqual(['links']);
  });
});

describe('map', () => {
  it('draws GeoJSON features of any kind', () => {
    const tool = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Park' }, geometry: { type: 'Polygon', coordinates: [[[-0.13, 51.5], [-0.12, 51.5], [-0.12, 51.51], [-0.13, 51.5]]] } },
        { type: 'Feature', properties: { name: 'Café' }, geometry: { type: 'Point', coordinates: [-0.125, 51.505] } },
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-0.13, 51.5], [-0.12, 51.51]] } },
      ],
    };
    const [map] = cardsFromTools([{ name: 'area', result: tool }], lookup);
    expect(map).toEqual({
      kind: 'map',
      points: [{ lat: 51.505, lon: -0.125, label: 'Café', accuracy: null, entityId: null }],
      shapes: [
        { name: 'Park', circle: null, rings: [[[-0.13, 51.5], [-0.12, 51.5], [-0.12, 51.51], [-0.13, 51.5]]], open: false },
        { name: null, circle: null, rings: [[[-0.13, 51.5], [-0.12, 51.51]]], open: true },
      ],
    });
  });

  it('places people and zones the tools name', () => {
    const [map] = cardsFromTools([{ name: 'where', result: { person: 'person.alex', near: 'zone.work' } }], lookup);
    expect(map).toEqual({
      kind: 'map',
      points: [{ lat: 51.5012, lon: -0.1245, label: 'Alex', accuracy: 15, entityId: 'person.alex' }],
      shapes: [{ name: 'Work', circle: { lat: 51.5033, lon: -0.1195, radius: 150 }, rings: [], open: false }],
    });
  });

  it('reads plain coordinates and circles, but not a lone place beside another card', () => {
    const places = { results: [{ name: 'Library', lat: 51.51, lng: -0.12 }, { name: 'Pool', latitude: 51.52, longitude: -0.11, radius: 80 }] };
    expect(cardsFromTools([{ name: 'p', result: places }], lookup)[0]).toMatchObject({
      kind: 'map',
      points: [{ label: 'Library' }],
      shapes: [{ name: 'Pool', circle: { radius: 80 } }],
    });
    const weather = { location: { lat: 51.5, lon: -0.1 }, now: { condition: 'Sunny', temperature: 20 } };
    expect(cardsFromTools([{ name: 'w', result: weather }], lookup).map((c) => c.kind)).toEqual(['forecast']);
  });
});

describe('storage of every kind', () => {
  it('round-trips', () => {
    const cards: Card[] = [
      { kind: 'progress', items: [{ name: 'Print', percent: 63, status: 'printing', detail: null }] },
      { kind: 'history', series: [{ name: 'Power', unit: 'W', points: [[1_760_000_000_000, 120], [1_760_000_060_000, 95.5]] }] },
      { kind: 'media', items: [{ title: 'Lanterns', subtitle: 'The Paper Owls', meta: '3:42', image: null, kind: 'music' }] },
      { kind: 'facts', items: [{ label: 'Enabled', value: 'Yes' }] },
      {
        kind: 'map',
        points: [{ lat: 51.5, lon: -0.12, label: 'Alex', accuracy: 15, entityId: 'person.alex' }],
        shapes: [
          { name: 'Work', circle: { lat: 51.5, lon: -0.11, radius: 150 }, rings: [], open: false },
          { name: null, circle: null, rings: [[[-0.13, 51.5], [-0.12, 51.51]]], open: true },
        ],
      },
    ];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });
});
