import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildView, needsFor, newConfig, typesForEntity, widgetType } from '../src/index.ts';
import { iconPath } from '../src/icons.ts';
import { WidgetView, peopleGrid, personLayout, pileSize } from '../src/react/index.ts';
import type { CellSize, EntityState, WidgetConfig, WidgetContext, WidgetData } from '../src/types.ts';
import type { View } from '../src/view.ts';
import { distanceBetween, distanceText, initialsOf, lengthUnitFor, positionOf, sinceText, whereabouts } from '../src/widgets/location.ts';

// Local times, so "since 11:12" reads the same in any time zone.
const NOW = new Date(2026, 3, 14, 15, 0).getTime();
const SINCE = new Date(2026, 3, 14, 11, 12).toISOString();
const context: WidgetContext = { now: NOW, locale: 'en-GB', temperatureUnit: '°C' };

/** Metres in a degree along a meridian of the sphere the widget measures on. */
const DEGREE = (Math.PI / 180) * 6_371_008.8;
const north = (metres: number) => ({ latitude: 10 + metres / DEGREE, longitude: 20 });

const home: EntityState = { entity_id: 'zone.home', state: '1', attributes: { latitude: 10, longitude: 20, radius: 100 } };

function person(id: string, name: string, state: string, attributes: Record<string, unknown> = {}): EntityState {
  return { entity_id: `person.${id}`, state, last_changed: SINCE, attributes: { friendly_name: name, ...attributes } };
}

function data(...states: (EntityState | null)[]): WidgetData {
  return { states: Object.fromEntries(states.filter((s) => s !== null).map((s) => [s.entity_id, s])) };
}

function config(ids: string[], options: WidgetConfig['options'] = {}, name?: string): WidgetConfig {
  const base = newConfig('location', ids.map((id) => `person.${id}`));
  return { ...base, options: { ...base.options, ...options }, ...(name ? { name } : {}) };
}

/** The view with its no-break spaces as plain ones. */
const detail = (view: View) => view.detail?.split(String.fromCharCode(0xa0)).join(' ');

describe('location: distance', () => {
  it('measures great-circle distances', () => {
    expect(distanceBetween({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(DEGREE, 3);
    expect(distanceBetween({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }) / DEGREE).toBeCloseTo(0.5, 3);
    expect(distanceBetween({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(DEGREE, 3);
    expect(distanceBetween({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(180 * DEGREE, 0);
    expect(distanceBetween({ lat: 10, lon: 20 }, { lat: 10, lon: 20 })).toBe(0);
  });

  it('takes only a complete position that is on the earth', () => {
    expect(positionOf(person('a', 'Ada', 'home', { latitude: 1, longitude: 2 }))).toEqual({ lat: 1, lon: 2 });
    expect(positionOf(person('a', 'Ada', 'home', { latitude: 0, longitude: 0 }))).toEqual({ lat: 0, lon: 0 });
    expect(positionOf(person('a', 'Ada', 'home', { latitude: 1 }))).toBeNull();
    expect(positionOf(person('a', 'Ada', 'home', { latitude: 91, longitude: 0 }))).toBeNull();
    expect(positionOf(null)).toBeNull();
  });

  it('rounds as people say it', () => {
    const say = (metres: number, unit: 'km' | 'mi') => {
      const { value, unit: u } = distanceText(metres, unit, 'en-GB');
      return `${value} ${u}`;
    };
    expect([4, 44, 340, 999].map((m) => say(m, 'km'))).toEqual(['10 m', '40 m', '350 m', '1,000 m']);
    expect([1000, 2437, 9960, 38_400, 1_234_567].map((m) => say(m, 'km'))).toEqual(['1 km', '2.4 km', '10 km', '38 km', '1,235 km']);
    expect([50, 500, 3862, 19_312].map((m) => say(m, 'mi'))).toEqual(['0.1 mi', '0.3 mi', '2.4 mi', '12 mi']);
  });

  it('uses the chosen unit, then Home Assistant’s, then miles with °F', () => {
    expect(lengthUnitFor(config(['ada']), context)).toBe('km');
    expect(lengthUnitFor(config(['ada']), { ...context, temperatureUnit: '°F' })).toBe('mi');
    expect(lengthUnitFor(config(['ada']), { ...context, temperatureUnit: '°F', lengthUnit: 'km' })).toBe('km');
    expect(lengthUnitFor(config(['ada']), { ...context, lengthUnit: 'mi' })).toBe('mi');
    expect(lengthUnitFor(config(['ada'], { units: 'km' }), { ...context, lengthUnit: 'mi' })).toBe('km');
  });

  it('says since when', () => {
    const hour = 3_600_000;
    expect(sinceText(NOW - 20_000, NOW, 'en-GB')).toBe('just now');
    expect(sinceText(new Date(2026, 3, 14, 11, 12).getTime(), NOW, 'en-GB')).toBe('since 11:12');
    expect(sinceText(NOW - 26 * hour, NOW, 'en-GB')).toBe('since yesterday');
    expect(sinceText(NOW - 72 * hour, NOW, 'en-GB')).toBe('for 3 days');
  });
});

describe('location: initials', () => {
  it('takes the first and last names’ first letters', () => {
    expect(initialsOf('Ada')).toBe('A');
    expect(initialsOf('ada lovelace')).toBe('AL');
    expect(initialsOf('Ada de la Cruz')).toBe('AC');
    expect(initialsOf('  Žofie   Ångström ')).toBe('ŽÅ');
    expect(initialsOf('(Ada) "Bee"')).toBe('AB');
    expect(initialsOf('🙂')).toBe('?');
    expect(initialsOf('')).toBe('?');
  });
});

describe('location: one person', () => {
  it('asks for the person and the home zone', () => {
    expect(needsFor(config(['ada']), context)).toEqual([
      { kind: 'state', entityId: 'person.ada' },
      { kind: 'state', entityId: 'zone.home' },
    ]);
    expect(needsFor(config([]), context)).toEqual([]);
  });

  it('shows how far away they are, with their photo', () => {
    const ada = person('ada', 'Ada Lovelace', 'not_home', { ...north(2437), entity_picture: '/api/image/serve/1/512x512' });
    const view = buildView(config(['ada']), data(ada, home), context);
    expect(view).toMatchObject({ layout: 'tile', status: 'ok', title: 'Ada Lovelace', subtitle: 'Away', value: '2.4', unit: 'km', tone: 'neutral' });
    expect(detail(view)).toBe('from home · since 11:12');
    expect(view.avatar).toEqual({ initials: 'AL', badge: 'map-marker', picture: { kind: 'url', url: '/api/image/serve/1/512x512' } });
    expect(buildView(config(['ada'], { units: 'mi' }), data(ada, home), context)).toMatchObject({ value: '1.5', unit: 'mi' });
  });

  it('shows home without a distance', () => {
    const view = buildView(config(['ada']), data(person('ada', 'Ada', 'home', north(12)), home), context);
    expect(view).toMatchObject({ value: 'Home', tone: 'success', avatar: { initials: 'A', badge: 'home' } });
    expect(view.unit).toBeUndefined();
    expect(detail(view)).toBe('since 11:12');
  });

  it('names the zone they are in, with the distance under it', () => {
    const view = buildView(config(['ada']), data(person('ada', 'Ada', 'Office', north(38_400)), home), context);
    expect(view).toMatchObject({ value: 'Office', tone: 'accent' });
    expect(detail(view)).toBe('38 km from home · since 11:12');
    const unplaced = buildView(config(['ada']), data(person('ada', 'Ada', 'Office'), home), context);
    expect(detail(unplaced)).toBe('since 11:12');
  });

  it('says near home inside the zone’s edge or the fix’s accuracy, but no further than 500 m past it', () => {
    const kind = (metres: number, gps_accuracy?: number, zone: EntityState | null = home) =>
      whereabouts(person('ada', 'Ada', 'not_home', { ...north(metres), ...(gps_accuracy ? { gps_accuracy } : {}) }), zone).kind;
    expect(kind(90)).toBe('near');
    expect(kind(150)).toBe('away');
    expect(kind(150, 60)).toBe('near');
    expect(kind(599, 5000)).toBe('near');
    expect(kind(650, 5000)).toBe('away');
    const bare = { ...home, attributes: { latitude: 10, longitude: 20 } };
    expect(kind(90, undefined, bare)).toBe('near');
    expect(buildView(config(['ada']), data(person('ada', 'Ada', 'not_home', north(90)), home), context)).toMatchObject({ value: 'Near home', tone: 'success' });
  });

  it('says away when there is no position, or no home to measure from', () => {
    for (const states of [data(person('ada', 'Ada', 'not_home'), home), data(person('ada', 'Ada', 'not_home', north(5000)))]) {
      const view = buildView(config(['ada']), states, context);
      expect(view).toMatchObject({ status: 'ok', value: 'Away' });
      expect(view.unit).toBeUndefined();
      expect(detail(view)).toBe('since 11:12');
    }
  });

  it('says so when Home Assistant does not know, or no longer has the person', () => {
    const unknown = buildView(config(['ada']), data(person('ada', 'Ada', 'unknown'), home), context);
    expect(unknown).toMatchObject({ status: 'unavailable', value: 'Unknown', tone: 'unavailable', avatar: { badge: 'help' } });
    expect(unknown.detail).toBeUndefined();
    const gone = buildView(config(['ada']), data(home), context);
    expect(gone).toMatchObject({ status: 'missing', title: 'Ada', message: 'Not found in Home Assistant' });
    expect(gone.avatar).toBeUndefined();
  });

  it('uses the widget’s name, keeps the person’s initials, and taps as chosen', () => {
    const states = data(person('ada', 'Ada Lovelace', 'home'), home);
    expect(buildView(config(['ada'], {}, 'Mum'), states, context)).toMatchObject({ title: 'Mum', avatar: { initials: 'AL' }, tap: { kind: 'refresh' } });
    expect(buildView(config(['ada'], { tap: 'app' }), states, context).tap).toEqual({ kind: 'open-app' });
  });
});

const family = [
  person('ada', 'Ada Lovelace', 'not_home', { ...north(2437), entity_picture: '/ada.jpg' }),
  person('ben', 'Ben', 'home'),
  person('cleo', 'Cleo', 'Office', north(38_400)),
  person('dan', 'Dan', 'not_home'),
];

describe('location: several people', () => {
  it('has a line for each, in the chosen order', () => {
    const view = buildView(config(['ben', 'ada', 'cleo', 'dan', 'zed']), data(...family, home), context);
    expect(view).toMatchObject({ layout: 'list', title: 'Location', value: '1 home', subtitle: '1 home', tone: 'success' });
    expect(view.rows?.map((r) => [r.title, r.value, r.detail, r.brief, r.initials])).toEqual([
      ['Ben', 'Home', 'since 11:12', 'Home', 'B'],
      ['Ada Lovelace', '2.4 km', 'Away · since 11:12', '2.4 km away', 'AL'],
      ['Cleo', '38 km', 'Office · since 11:12', '38 km · Office', 'C'],
      ['Dan', 'Away', 'since 11:12', 'Away', 'D'],
      ['Zed', 'Not found', undefined, 'Not found', 'Z'],
    ]);
    expect(view.rows?.[1]?.picture).toEqual({ kind: 'url', url: '/ada.jpg' });
  });

  it('sums up who is home, and claims all or none only when everyone is known', () => {
    const sum = (...states: EntityState[]) => buildView(config(states.map((s) => s.entity_id.slice(7))), data(...states, home), context).value;
    const [ada, ben] = family as [EntityState, EntityState];
    const lost = person('fay', 'Fay', 'unavailable');
    expect(sum(ben, person('eve', 'Eve', 'home'))).toBe('All home');
    expect(sum(ada, family[3]!)).toBe('All away');
    expect(sum(ben, lost)).toBe('1 home');
    expect(sum(ada, lost)).toBe('0 home');
    expect(sum(lost, person('gil', 'Gil', 'unknown'))).toBe('–');
  });

  it('asks to choose people when there are none', () => {
    expect(buildView(config([]), data(home), context)).toMatchObject({ status: 'missing', message: 'Choose people', rows: [] });
  });

  it('is offered for a person, for one to eight of them', () => {
    expect(typesForEntity('person.ada').map((t) => t.id)).toContain('location');
    expect(widgetType('location')?.entities).toMatchObject({ domains: ['person'], count: 'many', min: 1, max: 8 });
  });
});

describe('location: layout', () => {
  it('leads with a large face where there is room', () => {
    expect(personLayout(148, 140, '2.4', 'km')).toEqual({ kind: 'header', face: 44, value: 30 });
    expect(personLayout(296, 140, '2.4', 'km')).toEqual({ kind: 'side', face: 98, value: 36 });
    expect(personLayout(148, 214, 'Home', '')).toEqual({ kind: 'stack', face: 90, value: 36 });
  });

  it('shrinks a long place name to fit, down to a readable size', () => {
    expect(personLayout(148, 140, 'Near home', '').value).toBe(23);
    expect(personLayout(148, 140, 'The allotment by the river', '').value).toBe(16);
  });

  it('keeps the header while everyone fits, then uses two columns, then drops it', () => {
    expect(peopleGrid(2, 148, 140)).toEqual({ columns: 1, lines: 2, header: true, brief: true, level: 'brief' });
    expect(peopleGrid(3, 148, 140)).toEqual({ columns: 1, lines: 3, header: false, brief: true, level: 'brief' });
    expect(peopleGrid(2, 296, 140)).toEqual({ columns: 1, lines: 2, header: true, brief: false, level: 'full' });
    expect(peopleGrid(4, 296, 140)).toEqual({ columns: 2, lines: 2, header: true, brief: true, level: 'brief' });
    expect(peopleGrid(8, 296, 140)).toEqual({ columns: 2, lines: 3, header: false, brief: true, level: 'brief' });
  });

  it('counts the faces a pile has no room for', () => {
    expect(pileSize(3, 3)).toEqual({ shown: 3, more: 0 });
    expect(pileSize(8, 5)).toEqual({ shown: 4, more: 4 });
  });
});

describe('location: React renderer', () => {
  const draw = (view: View, size: CellSize, photos = true) =>
    renderToStaticMarkup(createElement(WidgetView, { view, size, icon: iconPath, picture: (p) => (photos && p.kind === 'url' ? `http://homeassistant.local${p.url}` : null) }));
  const sizes: CellSize[] = [1, 2, 3, 4].map((width) => ({ width, height: 1 })).concat([2, 3, 4].map((width) => ({ width, height: 2 })), [{ width: 2, height: 3 }]);

  it('draws the photo, or the initials without one, at every size', () => {
    const view = buildView(config(['ada']), data(...family, home), context);
    for (const size of sizes) {
      const name = `${size.width}x${size.height}`;
      expect(draw(view, size), name).toContain('<img src="http://homeassistant.local/ada.jpg"');
      expect(draw(view, size), name).not.toContain('mhw-initials');
      expect(draw(view, size, false), name).toContain('<span class="mhw-initials">AL</span>');
      expect(draw(view, size), name).toContain('Ada Lovelace');
      expect(draw(view, size), name).toContain('2.4');
    }
  });

  it('accounts for everyone at every size: named, as a face, or in the "+n"', () => {
    const everyone = [...family, person('eve', 'Eve', 'home'), person('fay', 'Fay', 'unknown')];
    const view = buildView(config(everyone.map((s) => s.entity_id.slice(7))), data(...everyone, home), context);
    for (const size of sizes.filter((s) => s.width !== 2 || s.height !== 1)) {
      const html = draw(view, size, false);
      const faces = [...html.matchAll(/mhw-initials">([^<]*)</g)].map((m) => m[1]!);
      const people = faces.reduce((sum, text) => sum + (text.startsWith('+') ? Number(text) : 1), 0);
      expect(people, `${size.width}x${size.height}: ${faces.join(' ')}`).toBe(everyone.length);
    }
  });
});
