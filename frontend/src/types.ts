import type { LineString, Polygon, MultiPolygon } from 'geojson';

// API query pairs are lat,lng; map and GeoJSON positions are lng,lat.
export type Coordinates = [number, number];
export type Endpoint = 0 | 1;
export type RouteSelection = 'scenic' | 'fastest';
export type Points = [Coordinates | null, Coordinates | null];
export type Bbox = [number, number, number, number];
export interface Place {
  id: string | number;
  name: string;
  type: string;
  coordinates: Coordinates;
}
export interface SearchPlace {
  name: string;
  label: string;
  coordinates: Coordinates;
}
export interface Walk {
  geometry: LineString;
  length_m: number;
  duration_min: number;
  features: Record<string, number>;
  warnings: string[];
  pois: Place[];
}
export interface Route {
  fastest: Walk;
  scenic: Walk;
  same_route: boolean;
  snapped: Record<'from' | 'to', { distance_m: number; coordinates: Coordinates }>;
}
export interface Example {
  a: Coordinates;
  b: Coordinates;
  names: [string, string];
  title: string;
}
export interface City {
  id: string;
  name: string;
  localName: string;
  country: string;
  languages: string;
  bbox: Bbox;
  center: Coordinates;
  zoom: number;
  coverageLabel: string;
  coverage: Polygon | MultiPolygon | null;
  examples: Example[];
  available: boolean | null;
  built_at?: string | null;
}
