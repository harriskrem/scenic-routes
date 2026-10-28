import type { Route, Walk } from '../src/types';

export function routeFixture(): Route {
  const walk = (scenic: boolean): Walk => ({
    geometry: {
      type: 'LineString',
      coordinates: [
        [23.72, 37.97],
        [23.74, 37.98],
      ],
    },
    length_m: scenic ? 1200 : 1000,
    duration_min: scenic ? 15 : 12.5,
    features: { green: scenic ? 0.5 : 0 },
    warnings: [scenic ? 'Scenic stairs' : 'Direct gate'],
    pois: Array.from({ length: scenic ? 10 : 1 }, (_, index) => ({
      id: `${scenic ? 'scenic' : 'fastest'}-${index}`,
      name: scenic ? `Scenic place ${index + 1}` : 'Direct place',
      type: scenic ? 'garden' : 'museum',
      coordinates: [23.72 + index * 0.001, 37.975],
    })),
  });
  return {
    scenic: walk(true),
    fastest: walk(false),
    same_route: false,
    snapped: {
      from: { distance_m: 0, coordinates: [23.72, 37.97] },
      to: { distance_m: 0, coordinates: [23.74, 37.98] },
    },
  };
}
