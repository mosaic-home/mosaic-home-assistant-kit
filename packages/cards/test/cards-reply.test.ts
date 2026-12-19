import { describe, expect, it } from 'vitest';
import {
  cardsFromTools,
  decodeCards,
  encodeCards,
  findChecklist,
  findHistory,
  findMedia,
  findPlainChecklist,
  overviewEntities,
  type Card,
  type CardLookup,
} from '../src/index.ts';

const lights = ['kitchen', 'hall', 'porch', 'attic', 'study', 'landing', 'garden', 'garage', 'lounge'].map((room) => `light.${room}`);

const devices: Record<string, string | null> = {
  ...Object.fromEntries(lights.map((id) => [id, `dev-${id}`])),
  'camera.study': 'dev-study-cam',
  'sensor.study_cam_motion': 'dev-study-cam',
  'sensor.study_cam_people': 'dev-study-cam',
  'climate.hallway': 'dev-thermostat',
  'person.alex': null,
  'person.sam': null,
  'device_tracker.alex_phone': null,
};

const states: Record<string, string> = {
  'light.kitchen': 'on',
  'light.hall': 'unavailable',
  'camera.study': 'unavailable',
  'sensor.study_cam_motion': 'unavailable',
  'sensor.study_cam_people': 'unknown',
};

const places: Record<string, { lat: number; lon: number; accuracy: number | null; radius: number | null; name: string | null }> = {
  'person.alex': { lat: 51.5, lon: -0.12, accuracy: 10, radius: null, name: 'Alex' },
  'person.sam': { lat: 51.50005, lon: -0.12005, accuracy: 10, radius: null, name: 'Sam' },
  'device_tracker.alex_phone': { lat: 51.50003, lon: -0.12, accuracy: 40, radius: null, name: 'alexphone 12' },
};

const lookup: CardLookup = {
  deviceOf: (id) => devices[id],
  entitiesNamed: () => [],
  deviceSize: (device) => Object.values(devices).filter((d) => d === device).length,
  locationOf: (id) => places[id] ?? null,
  stateOf: (id) => states[id],
};

describe('overviews', () => {
  const overview = { name: 'live', result: `Overview:\n${lights.map((id) => `- ${id}: on`).join('\n')}` };

  it('gives no cards for the entities of a whole-home overview', () => {
    expect(cardsFromTools([overview], lookup)).toEqual([]);
  });

  it('lists the entities an overview names, for the app to pick from', () => {
    expect(overviewEntities([overview], lookup)).toEqual(lights);
    expect(overviewEntities([{ name: 'one', result: 'light.kitchen' }], lookup)).toEqual([]);
  });

  it('still gives cards for a call about a few entities beside an overview', () => {
    expect(cardsFromTools([overview, { name: 'set', args: { entity_id: 'climate.hallway' } }], lookup)).toEqual([
      { kind: 'entity', entityId: 'climate.hallway' },
    ]);
  });
});

describe('unavailable entities', () => {
  it('drops entity cards for unavailable entities', () => {
    expect(cardsFromTools([{ name: 't', result: 'light.kitchen and light.hall' }], lookup)).toEqual([
      { kind: 'entity', entityId: 'light.kitchen' },
    ]);
  });

  it('drops a device card whose named entities are all unavailable', () => {
    const result = 'sensor.study_cam_motion and sensor.study_cam_people';
    expect(cardsFromTools([{ name: 't', result }], lookup)).toEqual([]);
  });
});

describe('steady history', () => {
  const t0 = Date.parse('2026-10-15T00:00:00Z');
  const now = t0 + 24 * 3_600_000;

  it('draws one HA record as a flat line up to now', () => {
    const tool = { 'sensor.lounge_temperature': [{ s: '22.2', lu: t0 / 1000 + 600 }] };
    expect(findHistory(tool, new Set(), now)).toEqual([
      { name: 'sensor.lounge_temperature', unit: null, points: [[t0 + 600_000, 22.2], [now, 22.2]] },
    ]);
  });

  it('spans the window the tool states', () => {
    const tool = { name: 'Lounge', unit: '°C', start: '2026-10-15T00:00:00Z', end: '2026-10-15T12:00:00Z', history: [{ time: '2026-10-15T03:00:00Z', value: 21 }] };
    expect(findHistory(tool, new Set(), now)).toEqual([
      { name: 'Lounge', unit: '°C', points: [[t0, 21], [t0 + 3 * 3_600_000, 21], [t0 + 12 * 3_600_000, 21]] },
    ]);
  });

  it('reads a window given in hours', () => {
    const tool = { hours: 24, history: [{ time: '2026-10-15T06:00:00Z', value: 50 }] };
    expect(findHistory(tool, new Set(), now)[0]!.points).toEqual([[t0, 50], [t0 + 6 * 3_600_000, 50], [now, 50]]);
  });

  it('leaves a lone timed number alone when nothing says it is a history', () => {
    expect(findHistory({ reading: [{ time: '2026-10-15T06:00:00Z', value: 50 }] }, new Set(), now)).toEqual([]);
    expect(findHistory({ event: { time: '2026-10-15T06:00:00Z', value: 50 } }, new Set(), now)).toEqual([]);
  });
});

describe('media kinds', () => {
  it('tells films and shows from music', () => {
    const items = findMedia({ results: [
      { title: 'Harbour Nights', type: 'movie', year: 2021 },
      { title: 'Quiet Fields', year: 2019, duration: 6_240 },
      { title: 'Lanterns', album: 'Paper Owls', duration: 222 },
      { title: 'Something', year: 2020 },
    ] });
    expect(items.map((i) => i.kind)).toEqual(['video', 'video', 'music', null]);
  });

  it('keeps the kind in storage and reads older cards without one', () => {
    const cards: Card[] = [{ kind: 'media', items: [{ title: 'Harbour Nights', subtitle: null, meta: '2021', image: null, kind: 'video' }] }];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
    expect(decodeCards([['m', [['Old', null, null, null]]]])).toEqual([
      { kind: 'media', items: [{ title: 'Old', subtitle: null, meta: null, image: null, kind: null }] },
    ]);
  });
});

describe('media details', () => {
  it('keeps the plot, score, genres and a page about each film', () => {
    const [film] = findMedia({ films: [
      { title: 'Harbour Nights', year: 2021, runtimeMin: 118, rating: 7.8, genres: ['Drama', 'Mystery'], overview: 'A keeper finds a letter.', trailer: 'https://video.example/watch?v=1' },
      { title: 'Quiet Fields', year: 2019, runtimeMin: 96, rating: 64 },
    ] });
    expect(film).toEqual({
      title: 'Harbour Nights',
      subtitle: null,
      meta: '2021 · 1 h 58 min',
      image: null,
      kind: 'video',
      text: 'A keeper finds a letter.',
      rating: 7.8,
      genres: 'Drama, Mystery',
      url: 'https://video.example/watch?v=1',
    });
    const cards: Card[] = [{ kind: 'media', items: [film!] }];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });

  it('notes whether the library has it and where else it streams', () => {
    const [a, b, c] = findMedia({ films: [
      { title: 'A', year: 2020, inLibrary: true, streaming: [] },
      { title: 'B', year: 2021, inMediaServer: false, streaming: ['Stream One', 'Stream Two'] },
      { title: 'C', year: 2022 },
    ] });
    expect(a!.available).toBe(true);
    expect(b).toMatchObject({ available: false, elsewhere: 'Stream One, Stream Two' });
    expect(c).not.toHaveProperty('available');
    const cards: Card[] = [{ kind: 'media', items: [a!, b!, c!] }];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });

  it('shows the films the reply recommends, not a history read alongside', () => {
    const lookup = { deviceOf: () => undefined, entitiesNamed: () => [], deviceSize: () => 0, locationOf: () => null };
    const history = { name: 'history', result: { items: [1, 2, 3, 4].map((n) => ({ title: `Seen ${n}`, year: 2000 + n, type: 'movie' })) } };
    const picks = { name: 'discover', result: { films: [{ title: 'Harbour Nights', year: 2025 }, { title: 'Quiet Fields', year: 2025 }] } };
    const cards = cardsFromTools([history, picks], lookup, 'Try **Harbour Nights** or Quiet Fields.');
    expect(cards.find((c) => c.kind === 'media')).toMatchObject({ items: [{ title: 'Harbour Nights' }, { title: 'Quiet Fields' }] });
    const longest = cardsFromTools([history, picks], lookup).find((c) => c.kind === 'media');
    expect(longest?.kind === 'media' && longest.items[0]!.title).toBe('Seen 1');
  });

  it('notes how far into an episode the person got', () => {
    const [ep] = findMedia({ continueWatching: [
      { title: 'Pilot', show: 'Harbour Lights', season: 1, episode: 1, durationMs: 2_700_000, viewOffsetMs: 900_000 },
      { title: 'Second', show: 'Harbour Lights', season: 1, episode: 2, durationMs: 2_700_000 },
    ] });
    expect(ep).toMatchObject({ progress: 33, left: '30 min left' });
  });

  it('reads scores out of 100 as out of 10', () => {
    const items = findMedia({ films: [{ title: 'A', year: 2020, score: 82 }, { title: 'B', year: 2021 }] });
    expect(items[0]!.rating).toBe(8.2);
    expect(items[1]).not.toHaveProperty('rating');
  });
});

describe('checklist', () => {
  it("reads Home Assistant's to-do items", () => {
    const tool = { 'todo.shopping_list': { items: [
      { summary: 'Milk', uid: '1', status: 'needs_action' },
      { summary: 'Bread', uid: '2', status: 'completed' },
    ] } };
    expect(findChecklist(tool)).toEqual([{ name: 'Milk', done: false }, { name: 'Bread', done: true }]);
    expect(cardsFromTools([{ name: 'items', result: tool }], lookup)).toEqual([
      { kind: 'checklist', items: [{ name: 'Milk', done: false }, { name: 'Bread', done: true }] },
    ]);
  });

  it('reads plain names under a list key, only when nothing else matched', () => {
    expect(cardsFromTools([{ name: 'list', result: { list: 'Shopping', items: ['Milk', 'Pesto', 'Rice'] } }], lookup)).toEqual([
      { kind: 'checklist', title: 'Shopping', items: [{ name: 'Milk', done: false }, { name: 'Pesto', done: false }, { name: 'Rice', done: false }] },
    ]);
    const withLinks = { items: ['a', 'b'], news: [{ title: 'x', url: 'https://x.example' }, { title: 'y', url: 'https://y.example' }] };
    expect(cardsFromTools([{ name: 't', result: withLinks }], lookup).map((c) => c.kind)).toEqual(['links']);
  });

  it('reads a list split into open and done names, with its name', () => {
    const tool = { ok: true, data: { list: 'Shopping list', open: ['milk', 'rice'], done: ['bread'] }, summary: 'Shopping list: milk, rice' };
    expect(cardsFromTools([{ name: 'list', result: tool }], lookup)).toEqual([
      {
        kind: 'checklist',
        title: 'Shopping list',
        items: [{ name: 'milk', done: false }, { name: 'rice', done: false }, { name: 'bread', done: true }],
      },
    ]);
    expect(findPlainChecklist({ open: [], done: [] }).items).toEqual([]);
  });

  it('ignores long sentences and lists under other keys', () => {
    expect(findPlainChecklist({ items: ['This is a whole sentence that is far too long to be an item on a list'] }).items).toEqual([]);
    expect(findPlainChecklist({ names: ['Milk', 'Bread'] }).items).toEqual([]);
    expect(findChecklist({ rows: [{ name: 'a', value: 1 }] })).toEqual([]);
  });

  it('round-trips through storage', () => {
    const cards: Card[] = [
      { kind: 'checklist', items: [{ name: 'Milk', done: false }, { name: 'Bread', done: true }] },
      { kind: 'checklist', title: 'Shopping', items: [{ name: 'Rice', done: false }] },
    ];
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(cards))))).toEqual(cards);
  });
});

describe('people on the map', () => {
  it("merges people at the same place and drops a person's own tracker", () => {
    const [map] = cardsFromTools([{ name: 'where', result: 'person.alex person.sam device_tracker.alex_phone' }], lookup);
    expect(map).toEqual({
      kind: 'map',
      points: [{ lat: 51.5, lon: -0.12, label: 'Alex, Sam', accuracy: 10, entityId: 'person.alex' }],
      shapes: [],
    });
  });

  it('prefers the person over a tool record at the same spot', () => {
    const result = { people: [{ name: 'raw-tracker-7', lat: 51.50001, lon: -0.12 }], who: 'person.alex' };
    const [map] = cardsFromTools([{ name: 'where', result }], lookup);
    expect(map).toMatchObject({ kind: 'map', points: [{ label: 'Alex', entityId: 'person.alex' }] });
  });

  it('keeps people apart when they are apart', () => {
    const far: CardLookup = { ...lookup, locationOf: (id) => (id === 'person.sam' ? { ...places['person.sam']!, lat: 51.6 } : (places[id] ?? null)) };
    const [map] = cardsFromTools([{ name: 'where', result: 'person.alex person.sam' }], far);
    expect(map?.kind === 'map' ? map.points.map((p) => p.label) : []).toEqual(['Alex', 'Sam']);
  });
});
