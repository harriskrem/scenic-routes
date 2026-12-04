import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { GeoJSONSource, Marker, Popup } from 'maplibre-gl';
import type { FeatureCollection, LineString } from 'geojson';
import { json, errorMessage } from './api';
import { DEFAULT_THEME, themeRouteColors, type Theme } from './useTheme';
import type { Bbox, Coordinates, Endpoint, Place, Points, Route, RouteSelection } from './types';

export interface MapSnapshot {
  theme?: Theme;
  cityId?: string;
  center?: Coordinates;
  zoom?: number;
  points: Points;
  currentLocation?: Coordinates | null;
  editable: boolean;
  route: Route | null;
  selection: RouteSelection;
  bbox: Bbox;
  active: Endpoint;
}
interface Events {
  select: (index: Endpoint, point: Coordinates) => boolean;
  dragStart: (index: Endpoint) => void;
  place: (id: Place['id'] | null) => void;
  ready: () => void;
  failure: (failed: boolean) => void;
  report: (message: string, error?: boolean) => void;
}
// Above both route-fit caps, so every overview starts with quiet landmark dots.
const PLACE_NUMBER_ZOOM = 16.5;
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
  let locationMarker: Marker | undefined;
  let canFocusLocation = true;
  const markers: (Marker | undefined)[] = [];
  const placeMarkers: { id: Place['id']; marker: Marker; element: HTMLButtonElement }[] = [];
  const heatmapController = new AbortController();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = () => (reducedMotion.matches ? 0 : 700);
  const map = new maplibregl.Map({
    container,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: initial.center ?? [23.731, 37.975],
    zoom: initial.zoom ?? 14,
    minZoom: 8,
    maxZoom: 19,
    attributionControl: {},
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.on('movestart', (event) => {
    if (event.originalEvent) canFocusLocation = false;
  });
  function syncLocation() {
    if (!ready || disposed) return;
    const point = snapshot.currentLocation;
    if (!point) {
      locationMarker?.remove();
      locationMarker = undefined;
      return;
    }
    if (!locationMarker) {
      const element = document.createElement('div');
      element.className = 'current-location-marker maplibregl-user-location-dot';
      element.title = 'Your current location';
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', 'Your current location');
      locationMarker = new maplibregl.Marker({ element }).setLngLat(point).addTo(map);
    } else locationMarker.setLngLat(point);
    if (canFocusLocation) {
      canFocusLocation = false;
      const [west, south, east, north] = snapshot.bbox;
      if (
        !snapshot.route &&
        !snapshot.points.some(Boolean) &&
        point[0] >= west &&
        point[0] <= east &&
        point[1] >= south &&
        point[1] <= north
      )
        map.flyTo({ center: point, zoom: 15, duration: duration() });
    }
  }
  function syncPlaceDetail() {
    if (disposed) return;
    container.classList.toggle('places-zoomed-out', map.getZoom() < PLACE_NUMBER_ZOOM);
  }
  map.on('zoom', syncPlaceDetail);
  syncPlaceDetail();

  function drawRoute(uploadGeometry = true) {
    if (!ready || disposed) return;
    if (uploadGeometry)
      for (const name of ['fastest', 'scenic'] as const) {
        (map.getSource(name) as GeoJSONSource).setData(
          snapshot.route ? feature(snapshot.route[name].geometry) : empty(),
        );
      }
    for (const name of ['fastest', 'scenic'] as const) {
      const selected = name === snapshot.selection;
      map.setPaintProperty(`${name}-line`, 'line-width', selected ? 5 : 3);
      map.setPaintProperty(`${name}-line`, 'line-opacity', selected ? 1 : 0.45);
      map.setPaintProperty(`${name}-casing`, 'line-width', selected ? 9 : 6);
      map.moveLayer(`${name}-casing`, 'connector-lines');
      map.moveLayer(`${name}-line`, 'connector-lines');
    }
    // Draw the selected path above the alternative, including shared segments.
    map.moveLayer(`${snapshot.selection}-casing`, 'connector-lines');
    map.moveLayer(`${snapshot.selection}-line`, 'connector-lines');
    if (!uploadGeometry) return;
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
  function highlightPlace(id: Place['id'] | null) {
    for (const entry of placeMarkers) {
      const selected = entry.id === id;
      entry.element.classList.toggle('selected', selected);
      entry.element.setAttribute('aria-pressed', String(selected));
    }
    events.place(id);
  }
  function showPlace(place: Place) {
    if (disposed) return;
    popup?.remove();
    map.flyTo({ center: place.coordinates, zoom: PLACE_NUMBER_ZOOM, duration: duration() });
    const content = document.createElement('div');
    const title = document.createElement('strong');
    const subtitle = document.createElement('small');
    title.textContent = place.name;
    subtitle.textContent = `${place.type.replaceAll('_', ' ')} · near the route`;
    content.append(title, subtitle);
    const nextPopup = new maplibregl.Popup({ offset: 22 })
      .setLngLat(place.coordinates)
      .setDOMContent(content)
      .addTo(map);
    popup = nextPopup;
    nextPopup.on('close', () => {
      if (popup !== nextPopup) return;
      popup = undefined;
      highlightPlace(null);
    });
    highlightPlace(place.id);
  }
  function clearPlaces() {
    popup?.remove();
    popup = undefined;
    for (const entry of placeMarkers) entry.marker.remove();
    placeMarkers.length = 0;
    highlightPlace(null);
  }
  function syncPlaces() {
    clearPlaces();
    const places = snapshot.route?.[snapshot.selection].pois ?? [];
    places.forEach((place, index) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'place-pin';
      const badge = document.createElement('span');
      badge.className = 'place-badge';
      badge.textContent = String(index + 1);
      element.append(badge);
      element.title = place.name;
      element.setAttribute('aria-label', `${index + 1}. ${place.name}`);
      element.setAttribute('aria-pressed', 'false');
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        showPlace(place);
      });
      const marker = new maplibregl.Marker({ element }).setLngLat(place.coordinates).addTo(map);
      placeMarkers.push({ id: place.id, marker, element });
    });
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
        markers[index].setLngLat(point).setDraggable(snapshot.editable);
        const element = markers[index].getElement();
        element.classList.toggle('locked', !snapshot.editable);
        element.title = snapshot.editable
          ? index === 0
            ? 'Drag the starting point'
            : 'Drag the destination'
          : index === 0
            ? 'Starting point'
            : 'Destination';
        return;
      }
      const element = document.createElement('div');
      element.className = `map-pin ${index === 0 ? 'start' : ''} ${snapshot.editable ? '' : 'locked'}`;
      element.textContent = index === 0 ? 'A' : 'B';
      element.title = snapshot.editable
        ? index === 0
          ? 'Drag the starting point'
          : 'Drag the destination'
        : index === 0
          ? 'Starting point'
          : 'Destination';
      const marker = new maplibregl.Marker({ element, draggable: snapshot.editable })
        .setLngLat(point)
        .addTo(map);
      marker.on('dragstart', () => {
        if (snapshot.editable) events.dragStart(index);
      });
      marker.on('dragend', () => {
        if (!snapshot.editable) return;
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
    const desktop = window.matchMedia('(min-width: 960px)').matches;
    const padding =
      desktop && snapshot.route
        ? {
            top: Math.min(140, Math.max(75, container.clientHeight * 0.2)),
            bottom: Math.min(140, Math.max(95, container.clientHeight * 0.2)),
            left: Math.min(140, Math.max(65, container.clientWidth * 0.14)),
            right: Math.min(140, Math.max(65, container.clientWidth * 0.14)),
          }
        : { top: 75, bottom: 95, left: 45, right: 65 };
    map.fitBounds(bounds, {
      padding,
      maxZoom: desktop && snapshot.route ? 15.5 : 16,
      duration: animate ? duration() : 0,
    });
  }
  // Request the first tiles for the walk or city overview. The load handler
  // refits in case the layout or the selected walk changes while tiles arrive.
  fitView(false);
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
      paint: { 'line-color': themeRouteColors[snapshot.theme ?? DEFAULT_THEME], 'line-width': 5 },
    });
    map.addLayer({
      id: 'connector-lines',
      type: 'line',
      source: 'connectors',
      paint: { 'line-color': '#6c4c87', 'line-width': 2, 'line-dasharray': [1, 2] },
    });
    ready = true;
    drawRoute();
    fitView(false);
    syncLocation();
    events.ready();
    events.failure(false);
  });
  map.on('error', () => {
    if (!disposed && !ready) events.failure(true);
  });
  map.on('click', (event) => {
    if (
      disposed ||
      !snapshot.editable ||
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
  syncPlaces();

  return {
    update(next: MapSnapshot) {
      if (disposed) return;
      const changedTheme = snapshot.theme !== next.theme;
      const changedRoute = snapshot.route !== next.route;
      const changedSelection = snapshot.selection !== next.selection;
      const changedBounds = snapshot.bbox !== next.bbox;
      const changedPoints = snapshot.points.some(
        (point, index) =>
          point?.[0] !== next.points[index]?.[0] || point?.[1] !== next.points[index]?.[1],
      );
      snapshot = next;
      if (ready && changedTheme)
        map.setPaintProperty(
          'scenic-line',
          'line-color',
          themeRouteColors[next.theme ?? DEFAULT_THEME],
        );
      syncMarkers();
      if (changedRoute || changedPoints || changedSelection)
        drawRoute(changedRoute || changedPoints);
      if (changedRoute || changedSelection) syncPlaces();
      if (ready && ((changedRoute && next.route) || changedBounds)) fitView();
      syncLocation();
    },
    fit: fitView,
    flyTo(coordinates: Coordinates) {
      if (!disposed) map.flyTo({ center: coordinates, zoom: 15, duration: duration() });
    },
    showPlace,
    async toggleHeatmap(): Promise<boolean> {
      if (!ready || disposed) {
        events.report('The map is still loading. Try again in a moment.');
        return heatmap;
      }
      try {
        if (!map.getSource('niceness')) {
          const data = await json<FeatureCollection>(
            `/api/niceness.geojson?city=${snapshot.cityId ?? 'athens'}`,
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
      container.classList.remove('places-zoomed-out');
      markers.forEach((marker) => {
        marker?.remove();
      });
      clearPlaces();
      locationMarker?.remove();
      map.remove();
    },
  };
}
export type WalkingMap = ReturnType<typeof createWalkingMap>;
