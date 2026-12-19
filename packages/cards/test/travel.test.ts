import { describe, expect, it } from 'vitest';
import { cardsFromTools, decodeCards, encodeCards, findTravel, journeyTone, mergeJourneys, parseMinutes, type Card, type CardLookup, type Journey } from '../src/index.ts';

const lookup: CardLookup = {
  deviceOf: (id) => (id === 'sensor.office_travel_time' ? 'dev-travel' : undefined),
  entitiesNamed: () => [],
  deviceSize: () => 1,
  locationOf: () => null,
};

const drive = (to: string, best: Record<string, unknown>, alternatives: Record<string, unknown>[] = []) => ({
  ok: true,
  data: { from: 'home', to, mode: 'drive', best: { departs: null, arrives: null, transit: [], walkMinutesBefore: null, ...best }, alternatives },
  changed: false,
  summary: `By car to ${to}`,
});

const market = drive(
  'Riverside Market',
  { minutes: 26, usualMinutes: 26, delayMinutes: 0, km: 27.5, via: 'Ring Road' },
  [{ minutes: 28, usualMinutes: 23, delayMinutes: 5, km: 25.9, via: 'Mill Lane and Ring Road', transit: [] }],
);

const station = {
  ok: true,
  data: {
    from: 'home',
    to: 'Northgate Station',
    mode: 'transit',
    best: {
      minutes: 48,
      usualMinutes: null,
      delayMinutes: null,
      km: 39.5,
      via: null,
      departs: '2026-11-08T14:11:00Z',
      arrives: '2026-11-08T14:53:00Z',
      transit: [
        { line: 'Bayline', vehicle: 'Train', headsign: 'Harbour Point', from: 'Elm Street', departs: '2026-11-08T14:11:00Z', to: 'Northgate', arrives: '2026-11-08T14:53:00Z', stops: 9 },
      ],
      walkMinutesBefore: 3,
    },
    alternatives: [],
  },
  summary: 'By public transport to Northgate Station: 48 min',
};

const cards = (results: unknown[], reply = 'Here you go.'): Card[] =>
  cardsFromTools(results.map((result) => ({ name: 'travel_time', result })), lookup, reply);

const travelOf = (list: Card[]): Journey[] => {
  const card = list.find((c) => c.kind === 'travel');
  return card && card.kind === 'travel' ? card.items : [];
};

describe('travel', () => {
  it('reads a drive with the usual time, roads and a different alternative', () => {
    expect(findTravel(market).items).toEqual([
      {
        to: 'Riverside Market',
        from: 'home',
        mode: 'drive',
        minutes: 26,
        usualMinutes: 26,
        delayMinutes: 0,
        km: 27.5,
        via: 'Ring Road',
        departs: null,
        arrives: null,
        legs: [],
        walkMinutesBefore: null,
        tone: 'good',
        alternative: { minutes: 28, via: 'Mill Lane and Ring Road', delayMinutes: 5, departs: null, lines: [] },
      },
    ]);
  });

  it('reads public transport: rides, times and the walk to the stop', () => {
    const [j] = findTravel(station).items;
    expect(j).toMatchObject({ to: 'Northgate Station', mode: 'transit', minutes: 48, usualMinutes: null, tone: null, walkMinutesBefore: 3, departs: '2026-11-08T14:11:00Z', alternative: null });
    expect(j!.legs).toEqual([
      { line: 'Bayline', vehicle: 'Train', from: 'Elm Street', to: 'Northgate', departs: '2026-11-08T14:11:00Z', arrives: '2026-11-08T14:53:00Z', headsign: 'Harbour Point', stops: 9 },
    ]);
  });

  it('puts the journeys of several calls in one card, in the order they were asked', () => {
    const school = drive('Hillside School', { minutes: 14, usualMinutes: 9, delayMinutes: 5, km: 6.2, via: 'Station Road' });
    const list = cards([market, station, school], 'Traffic is light, except on Station Road.');
    expect(list.map((c) => c.kind)).toEqual(['travel']);
    expect(travelOf(list).map((j) => [j.to, j.tone])).toEqual([
      ['Riverside Market', 'good'],
      ['Northgate Station', null],
      ['Hillside School', 'bad'],
    ]);
  });

  it('keeps the later answer when the same journey is asked twice', () => {
    const later = drive('Riverside Market', { minutes: 31, usualMinutes: 26, km: 27.5, via: 'Ring Road' });
    const merged = mergeJourneys([findTravel(market).items, findTravel(later).items]);
    expect(merged.map((j) => [j.to, j.minutes, j.delayMinutes])).toEqual([['Riverside Market', 31, 5]]);
  });

  it('reads flat results with missing fields and other units', () => {
    expect(findTravel({ destination: 'Lakeside Park', duration: '1 hour 5 mins', distance: '12 mi', travelMode: 'cycling' }).items[0]).toMatchObject({
      to: 'Lakeside Park',
      mode: 'cycle',
      minutes: 65,
      km: 19.3,
      via: null,
      usualMinutes: null,
      tone: null,
    });
    expect(findTravel({ to: 'Elm Street Bakery', durationSeconds: 540, distanceMeters: 750, mode: 'walking' }).items[0]).toMatchObject({ minutes: 9, km: 0.8, mode: 'walk' });
    // A delay without a usual time gives the usual time.
    expect(findTravel({ to: 'Willow Lane Depot', minutes: 40, delayMinutes: 12, via: 'Estuary Bridge', mode: 'car' }).items[0]).toMatchObject({ usualMinutes: 28, tone: 'warn' });
  });

  it('reads a list of journeys under a key, and routes without a best one', () => {
    const many = { journeys: [{ to: 'Elm Street', minutes: 12, km: 4 }, { to: 'Mill Lane', minutes: 20, km: 9 }] };
    expect(findTravel(many).items.map((j) => j.to)).toEqual(['Elm Street', 'Mill Lane']);
    const routes = { destination: 'Harbour Point', routes: [{ minutes: 33, km: 30, via: 'Coast Road' }, { minutes: 35, km: 28, via: 'Hill Road' }] };
    expect(findTravel(routes).items[0]).toMatchObject({ to: 'Harbour Point', minutes: 33, via: 'Coast Road', alternative: { minutes: 35, via: 'Hill Road' } });
  });

  it('leaves out an alternative that goes the same way or takes much longer', () => {
    const same = drive('Elm Street', { minutes: 20, km: 10, via: 'Ring Road' }, [{ minutes: 22, km: 10, via: 'Ring Road' }]);
    expect(findTravel(same).items[0]!.alternative).toBeNull();
    const slow = drive('Elm Street', { minutes: 20, km: 10, via: 'Ring Road' }, [{ minutes: 45, km: 30, via: 'Coast Road' }]);
    expect(findTravel(slow).items[0]!.alternative).toBeNull();
  });

  it('reads Home Assistant travel time sensors, and gives their entity no card of its own', () => {
    const sensor = {
      entity_id: 'sensor.office_travel_time',
      state: '32',
      attributes: { duration_in_traffic: '32 mins', duration: '25 mins', distance: '18.4 km', origin: 'zone.home', destination: '30.0123,-40.0567', unit_of_measurement: 'min', friendly_name: 'Office travel time' },
    };
    const list = cards([sensor]);
    expect(list.map((c) => c.kind)).toEqual(['travel']);
    expect(travelOf(list)[0]).toMatchObject({ to: 'Office', from: null, minutes: 32, usualMinutes: 25, delayMinutes: 7, km: 18.4, tone: 'warn' });
    const plain = { entity_id: 'sensor.gym_travel_time', state: 17.4, attributes: { duration: 17.4, distance: 9.1, route: 'Park Avenue', origin: 'Home', destination: 'Riverside Gym', unit_of_measurement: 'min' } };
    expect(findTravel(plain).items[0]).toMatchObject({ to: 'Riverside Gym', from: 'Home', minutes: 17, km: 9.1, via: 'Park Avenue' });
  });

  it('takes the rides, so they are not also a timeline', () => {
    const twoRides = structuredClone(station);
    twoRides.data.best.transit.push({ line: 'Coastal 12', vehicle: 'Bus', headsign: 'Mill Lane', from: 'Northgate', departs: '2026-11-08T15:00:00Z', to: 'Mill Lane', arrives: '2026-11-08T15:12:00Z', stops: 4 });
    expect(cards([twoRides]).map((c) => c.kind)).toEqual(['travel']);
  });

  it('skips walking steps between rides', () => {
    const steps = { to: 'Mill Lane', minutes: 30, legs: [{ mode: 'walk', minutes: 4, name: 'Walk to Elm Street' }, { line: 'Coastal 12', vehicle: 'Bus' }] };
    expect(findTravel(steps).items[0]).toMatchObject({ mode: 'transit', walkMinutesBefore: 4, legs: [{ line: 'Coastal 12' }] });
  });

  it('encodes and decodes', () => {
    const list = cards([market, station]);
    expect(decodeCards(JSON.parse(JSON.stringify(encodeCards(list))))).toEqual(list);
  });
});

describe('travel: not journeys', () => {
  const none = (data: unknown) => expect(findTravel(data).items).toEqual([]);

  it('ignores timers, cooking times and countdowns', () => {
    none({ ok: true, data: { name: 'Pasta', minutes: 12, remaining: '11:40' } });
    none({ timers: [{ name: 'Tea', minutes: 4 }, { name: 'Oven', minutes: 35 }] });
    none({ to: 'Sam', minutes: 5, via: 'text message', status: 'scheduled' });
  });

  it('ignores departure boards and bus countdowns', () => {
    none({ station: 'Elm Street', departures: [{ time: '10:05', destination: 'Harbour Point', platform: '2', minutes: 4, via: 'Mill Lane', from: 'Elm Street' }] });
    none({ stop: 'Market Square', buses: [{ destination: 'Harbour Point', route: '12', minutes: 4, mode: 'bus' }, { destination: 'Mill Lane', route: 'N3', minutes: 9, mode: 'bus' }] });
  });

  it('ignores records that only have a place and a time', () => {
    none({ title: 'Dentist', location: 'Elm Street', minutes: 30 });
    none({ to: 'Riverside Market', minutes: 26 });
    none({ to: 'Riverside Market', minutes: 0, km: 27 });
    none({ to: 'Riverside Market', minutes: 26_000, km: 27 });
  });

  it('a departure board still becomes a timeline', () => {
    const board = { station: 'Elm Street', departures: [{ time: '10:05', destination: 'Harbour Point', platform: '2', status: 'On time' }, { time: '10:20', destination: 'Mill Lane', platform: '1', status: 'On time' }] };
    expect(cards([board]).map((c) => c.kind)).toEqual(['timeline']);
  });
});

describe('journey tone', () => {
  it('reads delays by minutes and by share of the usual time', () => {
    expect(journeyTone(null, null)).toBeNull();
    expect(journeyTone(0, 26)).toBe('good');
    expect(journeyTone(-3, 26)).toBe('good');
    expect(journeyTone(4, 30)).toBe('good');
    expect(journeyTone(1, 4)).toBe('good');
    expect(journeyTone(5, 60)).toBe('warn');
    expect(journeyTone(3, 12)).toBe('warn');
    expect(journeyTone(14, 60)).toBe('warn');
    expect(journeyTone(15, 90)).toBe('bad');
    expect(journeyTone(6, 10)).toBe('bad');
  });

  it('parses durations', () => {
    expect(parseMinutes('26 mins')).toBe(26);
    expect(parseMinutes('1 hour 5 mins')).toBe(65);
    expect(parseMinutes('1 h 5 min')).toBe(65);
    expect(parseMinutes('PT1H5M')).toBe(65);
    expect(parseMinutes('1:05')).toBe(65);
    expect(parseMinutes('soon')).toBeNull();
  });
});
