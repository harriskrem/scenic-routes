import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { GeoJSONSource, Marker, Popup } from 'maplibre-gl';
import type { FeatureCollection, LineString } from 'geojson';
import { json, errorMessage } from './api';
import type { Bbox, Coordinates, Endpoint, Place, Points, Route } from './types';

export interface MapSnapshot {
  points: Points;
  route: Route | null;
  bbox: Bbox;
  active: Endpoint;
}
interface Events {
  select: (index: Endpoint, point: Coordinates) => boolean;
  dragStart: () => void;
  ready: () => void;
  failure: (failed: boolean) => void;
  report: (message: string, error?: boolean) => void;
}
const empty = (): FeatureCollection<LineString> => ({ type: 'FeatureCollection', features: [] });
const feature = (geometry: LineString) => ({ type: 'Feature' as const, geometry, properties: {} });

// Owns every MapLibre resource; Vue only sends planner snapshots and user intents.
export function createWalkingMap(container: HTMLElement, initial: MapSnapshot, events: Events) {
  maplibregl.setWorkerUrl(workerUrl);
  let snapshot = initial;
  let ready = false;
  let disposed = false;
  let heatmap = false;
  let popup: Popup | undefined;
  const markers: (Marker | undefined)[] = [];
  const heatmapController = new AbortController();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = () => (reducedMotion.matches ? 0 : 700);
  const map = new maplibregl.Map({
    container,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [23.731, 37.975],
    zoom: 14,
    minZoom: 11,
    maxZoom: 19,
    attributionControl: {},
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  function drawRoute() {
    if (!ready || disposed) return;
    for (const name of ['fastest', 'scenic'] as const) {
      (map.getSource(name) as GeoJSONSource).setData(
        snapshot.route ? feature(snapshot.route[name].geometry) : empty(),
      );
    }
    const connectors = empty();
    const route = snapshot.route;
    if (route)
      (['from', 'to'] as const).forEach((name, index) => {
        const point = snapshot.points[index];
        if (point && route.snapped[name].distance_m > 3) {
          connectors.features.push(
            feature({ type: 'LineString', coordinates: [point, route.snapped[name].coordinates] }),
          );
        }
      });
    (map.getSource('connectors') as GeoJSONSource).setData(connectors);
  }
  function syncMarkers() {
    snapshot.points.forEach((point, position) => {
      const index = position as Endpoint;
      if (!point) {
        markers[index]?.remove();
        markers[index] = undefined;
        return;
      }
      if (markers[index]) {
        markers[index].setLngLat(point);
        return;
      }
      const element = document.createElement('div');
      element.className = `map-pin ${index === 0 ? 'start' : ''}`;
      element.textContent = index === 0 ? 'A' : 'B';
      element.title = index === 0 ? 'Drag the starting point' : 'Drag the destination';
      const marker = new maplibregl.Marker({ element, draggable: true })
        .setLngLat(point)
        .addTo(map);
      marker.on('dragstart', events.dragStart);
      marker.on('dragend', () => {
        const position = marker.getLngLat();
        const previous = snapshot.points[index];
        if (!events.select(index, [position.lng, position.lat]) && previous)
          marker.setLngLat(previous);
      });
      markers[index] = marker;
    });
  }
  function fitView(animate = true) {
    if (disposed) return;
    const points = snapshot.points.filter((point): point is Coordinates => Boolean(point));
    const coordinates = snapshot.route
      ? ([
          ...snapshot.route.fastest.geometry.coordinates,
          ...snapshot.route.scenic.geometry.coordinates,
          ...points,
        ] as Coordinates[])
      : points;
    if (!coordinates.length) {
      const [west, south, east, north] = snapshot.bbox;
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: 45, duration: animate ? duration() : 0 },
      );
      return;
    }
    const bounds = coordinates.reduce(
      (bounds, point) => bounds.extend(point),
      new maplibregl.LngLatBounds(coordinates[0], coordinates[0]),
    );
    map.fitBounds(bounds, {
      padding: { top: 75, bottom: 95, left: 45, right: 65 },
      maxZoom: 16,
      duration: animate ? duration() : 0,
    });
  }
  map.on('load', () => {
    if (disposed) return;
    for (const name of ['fastest', 'scenic', 'connectors'])
      map.addSource(name, { type: 'geojson', data: empty() });
    map.addLayer({
      id: 'fastest-casing',
      type: 'line',
      source: 'fastest',
      paint: { 'line-color': '#f3f4f4', 'line-width': 8 },
    });
    map.addLayer({
      id: 'fastest-line',
      type: 'line',
      source: 'fastest',
      paint: { 'line-color': '#59636a', 'line-width': 4, 'line-dasharray': [2, 1.7] },
    });
    map.addLayer({
      id: 'scenic-casing',
      type: 'line',
      source: 'scenic',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#f3f4f4', 'line-width': 9 },
    });
    map.addLayer({
      id: 'scenic-line',
      type: 'line',
      source: 'scenic',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#d93b20', 'line-width': 5 },
    });
    map.addLayer({
      id: 'connector-lines',
      type: 'line',
      source: 'connectors',
      paint: { 'line-color': '#6c4c87', 'line-width': 2, 'line-dasharray': [1, 2] },
    });
    ready = true;
    drawRoute();
    if (snapshot.route) fitView();
    events.ready();
    events.failure(false);
  });
  map.on('error', () => {
    if (!disposed && !ready) events.failure(true);
  });
  map.on('click', (event) => {
    if (
      disposed ||
      (event.originalEvent.target as Element | null)?.closest(
        '.maplibregl-marker, .maplibregl-popup',
      )
    )
      return;
    if (
      heatmap &&
      map.getLayer('niceness-lines') &&
      map.queryRenderedFeatures(event.point, { layers: ['niceness-lines'] }).length
    )
      return;
    events.select(snapshot.active, [event.lngLat.lng, event.lngLat.lat]);
  });
  const observer = new ResizeObserver(() => {
    if (!disposed) {
      map.resize();
      if (ready && snapshot.route) fitView(false);
    }
  });
  observer.observe(container);
  syncMarkers();

  return {
    update(next: MapSnapshot) {
      if (disposed) return;
      const changedRoute = snapshot.route !== next.route;
      snapshot = next;
      syncMarkers();
      drawRoute();
      if (changedRoute) {
        popup?.remove();
        popup = undefined;
        if (next.route && ready) fitView();
      }
    },
    fit: fitView,
    flyTo(coordinates: Coordinates) {
      if (!disposed) map.flyTo({ center: coordinates, zoom: 15, duration: duration() });
    },
    showPlace(place: Place) {
      if (disposed) return;
      popup?.remove();
      map.flyTo({
        center: place.coordinates,
        zoom: 16.5,
        duration: reducedMotion.matches ? 0 : 700,
      });
      const content = document.createElement('div'),
        title = document.createElement('strong'),
        subtitle = document.createElement('small');
      title.textContent = place.name;
      subtitle.textContent = `${place.type.replaceAll('_', ' ')} · near the route`;
      content.append(title, subtitle);
      popup = new maplibregl.Popup({ offset: 12 })
        .setLngLat(place.coordinates)
        .setDOMContent(content)
        .addTo(map);
    },
    async toggleHeatmap(): Promise<boolean> {
      if (!ready || disposed) {
        events.report('The map is still loading. Try again in a moment.');
        return heatmap;
      }
      try {
        if (!map.getSource('niceness')) {
          const data = await json<FeatureCollection>(
            '/api/niceness.geojson',
            heatmapController.signal,
          );
          if (disposed) return false;
          map.addSource('niceness', { type: 'geojson', data });
          map.addLayer(
            {
              id: 'niceness-lines',
              type: 'line',
              source: 'niceness',
              layout: { visibility: 'none' },
              paint: {
                'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 16, 4],
                'line-opacity': 0.8,
                'line-color': [
                  'interpolate',
                  ['linear'],
                  ['get', 'niceness'],
                  0,
                  '#ba765b',
                  0.3,
                  '#ddc77a',
                  0.5,
                  '#94ab69',
                  0.75,
                  '#325f3a',
                ],
              },
            },
            'fastest-casing',
          );
          map.on('click', 'niceness-lines', (event) => {
            if (!heatmap || disposed) return;
            const properties = event.features?.[0]?.properties;
            if (properties)
              events.report(
                `${properties.name || 'Walking path'} · scenic score ${Math.round(properties.niceness * 100)}/100. Scores estimate mapped surroundings.`,
              );
          });
        }
        heatmap = !heatmap;
        map.setLayoutProperty('niceness-lines', 'visibility', heatmap ? 'visible' : 'none');
      } catch (error) {
        if (!disposed) events.report(errorMessage(error, 'Could not load street scores.'), true);
      }
      return heatmap;
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      heatmapController.abort();
      observer.disconnect();
      markers.forEach((marker) => {
        marker?.remove();
      });
      popup?.remove();
      map.remove();
    },
  };
}
export type WalkingMap = ReturnType<typeof createWalkingMap>;
