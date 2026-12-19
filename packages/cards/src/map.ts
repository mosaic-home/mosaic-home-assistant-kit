import { firstNumber, firstText, isObj, type Obj } from './data.ts';
import { MAX_MAP_POINTS, MAX_MAP_VERTICES, type CardLookup, type MapCard, type MapPoint, type MapShape } from './model.ts';

const LAT_KEYS = ['lat', 'latitude'];
const LON_KEYS = ['lon', 'lng', 'long', 'longitude'];
const LABEL_KEYS = ['name', 'title', 'label', 'friendly_name', 'address', 'place', 'description'];
const RADIUS_KEYS = ['radius', 'radiusM', 'radius_m', 'radiusMeters'];
const ACCURACY_KEYS = ['accuracy', 'gps_accuracy', 'gpsAccuracy', 'horizontalAccuracy'];
/** Entities that are somewhere: people, trackers and zones. */
const LOCATED_DOMAINS = new Set(['person', 'device_tracker', 'zone']);

const GEOMETRY_TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection']);

const fix = (n: number) => Math.round(n * 1e5) / 1e5;
const isLat = (n: number | null): n is number => n !== null && n >= -90 && n <= 90;
const isLon = (n: number | null): n is number => n !== null && n >= -180 && n <= 180;

function position(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [lon, lat] = value;
  return typeof lon === 'number' && typeof lat === 'number' && isLon(lon) && isLat(lat) ? [fix(lon), fix(lat)] : null;
}

function ring(value: unknown): [number, number][] {
  return Array.isArray(value) ? value.map(position).filter((p): p is [number, number] => p !== null) : [];
}

export interface Collected {
  points: MapPoint[];
  shapes: MapShape[];
}

/** One GeoJSON geometry, named by the feature that holds it. */
function addGeometry(geometry: Obj, name: string | null, out: Collected): void {
  const { type, coordinates } = geometry;
  switch (type) {
    case 'Point': {
      const p = position(coordinates);
      if (p) out.points.push({ lon: p[0], lat: p[1], label: name, accuracy: null, entityId: null });
      return;
    }
    case 'MultiPoint':
      if (Array.isArray(coordinates)) for (const c of coordinates) addGeometry({ type: 'Point', coordinates: c }, name, out);
      return;
    case 'LineString':
      out.shapes.push({ name, circle: null, rings: [ring(coordinates)].filter((r) => r.length >= 2), open: true });
      return;
    case 'MultiLineString':
      if (Array.isArray(coordinates)) out.shapes.push({ name, circle: null, rings: coordinates.map(ring).filter((r) => r.length >= 2), open: true });
      return;
    case 'Polygon':
      if (Array.isArray(coordinates)) out.shapes.push({ name, circle: null, rings: coordinates.map(ring).filter((r) => r.length >= 3), open: false });
      return;
    case 'MultiPolygon':
      if (Array.isArray(coordinates)) {
        const rings = coordinates.flatMap((polygon) => (Array.isArray(polygon) ? polygon.map(ring) : [])).filter((r) => r.length >= 3);
        out.shapes.push({ name, circle: null, rings, open: false });
      }
      return;
    case 'GeometryCollection':
      if (Array.isArray(geometry.geometries)) for (const g of geometry.geometries) if (isObj(g)) addGeometry(g, name, out);
      return;
  }
}

function featureName(feature: Obj): string | null {
  return isObj(feature.properties) ? firstText(feature.properties, LABEL_KEYS, 60) : null;
}

/** GeoJSON and plain `{ lat, lon }` objects anywhere in the data. */
export function mapContent(data: unknown): Collected {
  const out: Collected = { points: [], shapes: [] };
  collect(data, out);
  return out;
}

function collect(data: unknown, out: Collected): void {
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || out.points.length > MAX_MAP_POINTS * 2) return;
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 200)) visit(entry, depth + 1);
      return;
    }
    if (!isObj(value)) return;
    if (value.type === 'FeatureCollection' && Array.isArray(value.features)) {
      for (const feature of value.features) visit(feature, depth + 1);
      return;
    }
    if (value.type === 'Feature' && isObj(value.geometry)) {
      addGeometry(value.geometry, featureName(value), out);
      return;
    }
    if (typeof value.type === 'string' && GEOMETRY_TYPES.has(value.type) && 'coordinates' in value) {
      addGeometry(value, null, out);
      return;
    }
    const lat = firstNumber(value, LAT_KEYS);
    const lon = firstNumber(value, LON_KEYS);
    if (isLat(lat) && isLon(lon) && !(lat === 0 && lon === 0)) {
      const label = firstText(value, LABEL_KEYS, 60);
      const radius = firstNumber(value, RADIUS_KEYS);
      if (radius !== null && radius > 0 && radius < 100_000) {
        out.shapes.push({ name: label, circle: { lat: fix(lat), lon: fix(lon), radius: Math.round(radius) }, rings: [], open: false });
      } else {
        out.points.push({ lat: fix(lat), lon: fix(lon), label, accuracy: firstNumber(value, ACCURACY_KEYS), entityId: null });
      }
      // A place may nest more places (stops, branches); keep looking.
    }
    for (const entry of Object.values(value)) visit(entry, depth + 1);
  };
  visit(data, 0);
}

/** Every `step`-th vertex (ends kept) so all shapes together stay under the budget. */
function thinShapes(shapes: MapShape[]): MapShape[] {
  const total = shapes.reduce((sum, s) => sum + s.rings.reduce((n, r) => n + r.length, 0), 0);
  if (total <= MAX_MAP_VERTICES) return shapes;
  const keep = MAX_MAP_VERTICES / total;
  return shapes.map((shape) => ({
    ...shape,
    rings: shape.rings
      .map((r) => {
        const count = Math.max(shape.open ? 2 : 4, Math.round(r.length * keep));
        const step = (r.length - 1) / (count - 1);
        return Array.from({ length: count }, (_, i) => r[Math.round(i * step)]!);
      })
      .filter((r) => r.length >= (shape.open ? 2 : 3)),
  }));
}

/** Points closer than this are the same place on a phone-sized map. */
const SAME_PLACE_M = 25;

/** Metres between two points (equirectangular: plenty for distances this short). */
function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

const isPerson = (p: MapPoint) => p.entityId?.startsWith('person.') ?? false;

/**
 * People and places at the same spot become one point. A person's name wins over the trackers and
 * tool records beside them (a phone's tracker is the person, not someone else); otherwise the labels
 * are joined ("Alex, Sam"). A tracker within its own accuracy of a person is that person's phone.
 */
function mergePoints(points: MapPoint[]): MapPoint[] {
  const people = points.filter(isPerson);
  const kept = points.filter((p) => {
    if (!p.entityId?.startsWith('device_tracker.')) return true;
    return !people.some((person) => distance(person, p) <= Math.max(SAME_PLACE_M, p.accuracy ?? 0));
  });
  const groups: MapPoint[][] = [];
  for (const point of kept) {
    const group = groups.find((g) => distance(g[0]!, point) <= SAME_PLACE_M);
    if (group) group.push(point);
    else groups.push([point]);
  }
  return groups.map((group) => {
    const named = group.some(isPerson) ? group.filter(isPerson) : group;
    const labels = [...new Set(named.map((p) => p.label).filter((l): l is string => Boolean(l)))];
    // The point follows a person's live location when it has one.
    const lead = named[0]!;
    return group.length === 1 ? lead : { ...lead, label: labels.length ? labels.join(', ') : null };
  });
}

/**
 * A map of what the reply is about: places and areas from the tools' data (GeoJSON of any kind,
 * coordinates, circles with a radius) and the people, trackers and zones they name.
 */
export function findMap(found: Collected[], entities: string[], lookup: CardLookup): MapCard | null {
  const out: Collected = { points: found.flatMap((f) => f.points), shapes: found.flatMap((f) => f.shapes) };
  for (const id of entities) {
    const domain = id.split('.')[0]!;
    if (!LOCATED_DOMAINS.has(domain)) continue;
    const where = lookup.locationOf(id);
    if (!where) continue;
    if (domain === 'zone') {
      out.shapes.push({ name: where.name, circle: { lat: fix(where.lat), lon: fix(where.lon), radius: where.radius ?? 100 }, rings: [], open: false });
    } else {
      out.points.push({ lat: fix(where.lat), lon: fix(where.lon), label: where.name, accuracy: where.accuracy, entityId: id });
    }
  }
  const points = mergePoints(out.points);
  const shapes = thinShapes(out.shapes.filter((s) => s.circle || s.rings.length));
  if (!points.length && !shapes.length) return null;
  return { kind: 'map', points: points.slice(0, MAX_MAP_POINTS), shapes };
}
