import catalog from '../../shared/cities.json';
import type { Polygon, MultiPolygon, Position } from 'geojson';
import type { City, Coordinates, Bbox } from './types';

export const cityCatalog: City[] = catalog.map((city): City => ({
  ...city,
  bbox: [...city.bbox] as Bbox,
  center: [...city.center] as Coordinates,
  examples: city.examples.map((example) => ({
    ...example,
    a: [...example.a] as Coordinates,
    b: [...example.b] as Coordinates,
    names: [...example.names] as [string, string],
  })),
  coverage:
    city.id === 'athens'
      ? {
          type: 'Polygon',
          coordinates: [
            [
              [city.bbox[0], city.bbox[1]],
              [city.bbox[2], city.bbox[1]],
              [city.bbox[2], city.bbox[3]],
              [city.bbox[0], city.bbox[3]],
              [city.bbox[0], city.bbox[1]],
            ],
          ],
        }
      : null,
  available: city.id === 'athens' ? true : null,
}));

function ringPosition(point: Coordinates, ring: Position[]): number {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    const cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if (
      Math.abs(cross) < 1e-12 &&
      x >= Math.min(ax, bx) &&
      x <= Math.max(ax, bx) &&
      y >= Math.min(ay, by) &&
      y <= Math.max(ay, by)
    )
      return 0;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? 1 : -1;
}

export function inCoverage(point: Coordinates, geometry: Polygon | MultiPolygon | null) {
  if (!geometry || !point.every(Number.isFinite)) return false;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(
    (rings) =>
      ringPosition(point, rings[0]) >= 0 &&
      !rings.slice(1).some((ring) => ringPosition(point, ring) > 0),
  );
}
