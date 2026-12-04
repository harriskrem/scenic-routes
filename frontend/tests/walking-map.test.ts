import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWalkingMap, type MapSnapshot } from '../src/walkingMap';
import { routeFixture } from './routeFixture';

const fake = vi.hoisted(() => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const sources: Record<string, { setData: ReturnType<typeof vi.fn> }> = {};
  const map = {
    on: vi.fn(
      (
        name: string,
        layerOrHandler: string | ((...args: unknown[]) => void),
        handler?: (...args: unknown[]) => void,
      ) => {
        if (typeof layerOrHandler === 'function') handlers[name] = layerOrHandler;
        else if (handler) handlers[`${name}:${layerOrHandler}`] = handler;
      },
    ),
    addControl: vi.fn(),
    addSource: vi.fn((name: string) => {
      sources[name] = { setData: vi.fn() };
    }),
    addLayer: vi.fn(),
    getSource: vi.fn((name: string) => sources[name]),
    getLayer: vi.fn(() => true),
    queryRenderedFeatures: vi.fn((): unknown[] => []),
    getZoom: vi.fn(() => 14),
    fitBounds: vi.fn(),
    flyTo: vi.fn(),
    setLayoutProperty: vi.fn(),
    setPaintProperty: vi.fn(),
    moveLayer: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
  };
  const marker = {
    setLngLat: vi.fn().mockReturnThis(),
    setDraggable: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    remove: vi.fn(),
  };
  const createdMarkers: { element: HTMLElement; remove: ReturnType<typeof vi.fn> }[] = [];
  const popup = {
    on: vi.fn().mockReturnThis(),
    setLngLat: vi.fn().mockReturnThis(),
    setDOMContent: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
  };
  return { map, marker, popup, handlers, sources, createdMarkers };
});
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  Map: class {
    constructor() {
      Object.assign(this, fake.map);
    }
  },
  NavigationControl: class {},
  Marker: class {
    constructor(options: { element: HTMLElement }) {
      const remove = vi.fn(() => fake.marker.remove());
      fake.createdMarkers.push({ element: options.element, remove });
      Object.assign(this, fake.marker, { remove, getElement: () => options.element });
    }
  },
  Popup: class {
    constructor() {
      Object.assign(this, fake.popup);
    }
  },
  LngLatBounds: class {
    extend() {
      return this;
    }
  },
}));
const observe = vi.fn(),
  disconnect = vi.fn();
let resize!: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  fake.map.getZoom.mockReturnValue(14);
  fake.createdMarkers.length = 0;
  for (const key of Object.keys(fake.sources)) delete fake.sources[key];
  for (const key of Object.keys(fake.handlers)) delete fake.handlers[key];
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());
function setup(
  points: MapSnapshot['points'] = [null, null],
  currentLocation: MapSnapshot['currentLocation'] = null,
  load = true,
) {
  const events = {
    select: vi.fn(() => true),
    dragStart: vi.fn(),
    place: vi.fn(),
    ready: vi.fn(),
    failure: vi.fn(),
    report: vi.fn(),
  };
  const container = document.createElement('div');
  const instance = createWalkingMap(
    container,
    {
      points,
      currentLocation,
      route: null,
      editable: true,
      selection: 'scenic',
      active: 0,
      bbox: [23.68, 37.94, 23.78, 38.01],
    },
    events,
  );
  if (load) fake.handlers.load();
  return { instance, events, container };
}

it('fits the city before tiles load and a newly selected walk when they arrive', () => {
  const { instance } = setup([null, null], null, false);
  expect(fake.map.fitBounds).toHaveBeenLastCalledWith(
    [
      [23.68, 37.94],
      [23.78, 38.01],
    ],
    { padding: 45, duration: 0 },
  );
  instance.update({
    points: [
      [23.72, 37.97],
      [23.74, 37.98],
    ],
    route: routeFixture(),
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  });
  fake.handlers.load();
  expect(fake.map.fitBounds).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ maxZoom: 15.5, duration: 0 }),
  );
  instance.destroy();
});

it('shows an already-known location when the map loads without selecting an endpoint', () => {
  const point: MapSnapshot['currentLocation'] = [23.73, 37.97];
  const { instance, events } = setup([null, null], point, false);
  expect(fake.createdMarkers).toHaveLength(0);
  fake.handlers.load();
  expect(fake.createdMarkers).toHaveLength(1);
  const marker = fake.createdMarkers[0];
  expect(marker.element.getAttribute('aria-label')).toBe('Your current location');
  expect(fake.map.flyTo).toHaveBeenCalledWith({ center: point, zoom: 15, duration: 0 });
  expect(events.select).not.toHaveBeenCalled();
  instance.destroy();
  instance.destroy();
  expect(marker.remove).toHaveBeenCalledTimes(1);
});

it('updates a location received after load without adding duplicate markers or recentering again', () => {
  const { instance } = setup();
  const snapshot: MapSnapshot = {
    points: [null, null],
    currentLocation: [23.73, 37.97],
    route: null,
    editable: true,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  };
  instance.update(snapshot);
  instance.update({ ...snapshot, currentLocation: [23.735, 37.975] });
  expect(fake.createdMarkers).toHaveLength(1);
  expect(fake.marker.setLngLat).toHaveBeenLastCalledWith([23.735, 37.975]);
  expect(fake.map.flyTo).toHaveBeenCalledTimes(1);
  instance.update({ ...snapshot, currentLocation: null });
  expect(fake.createdMarkers[0].remove).toHaveBeenCalledTimes(1);
  instance.destroy();
});

it.each(['panning', 'planning', 'outside coverage'])(
  'shows the location without moving the view after %s',
  (activity) => {
    const { instance } = setup();
    if (activity === 'panning') fake.handlers.movestart({ originalEvent: new Event('mousedown') });
    instance.update({
      points: activity === 'planning' ? [[23.72, 37.97], null] : [null, null],
      currentLocation: activity === 'outside coverage' ? [4.895, 52.37] : [23.73, 37.97],
      route: null,
      editable: true,
      selection: 'scenic',
      active: 0,
      bbox: [23.68, 37.94, 23.78, 38.01],
    });
    expect(
      fake.createdMarkers.some((marker) => marker.element.title === 'Your current location'),
    ).toBe(true);
    expect(fake.map.flyTo).not.toHaveBeenCalled();
    instance.destroy();
  },
);

it('cleans markers, popup, map and observer exactly once and ignores later resize callbacks', () => {
  const { instance } = setup([[23.73, 37.97], null]);
  instance.showPlace({
    id: 1,
    name: '<img onerror=alert(1)>',
    type: 'museum',
    coordinates: [23.73, 37.97],
  });
  const content = fake.popup.setDOMContent.mock.calls[0][0] as HTMLElement;
  expect(content.querySelector('img')).toBeNull();
  expect(content.textContent).toContain('<img onerror=alert(1)>');
  resize();
  expect(fake.map.resize).toHaveBeenCalledTimes(1);
  instance.destroy();
  instance.destroy();
  resize();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(fake.map.remove).toHaveBeenCalledTimes(1);
  expect(fake.marker.remove).toHaveBeenCalledTimes(1);
  expect(fake.popup.remove).toHaveBeenCalledTimes(1);
  expect(fake.map.resize).toHaveBeenCalledTimes(1);
});

it('aborts a pending heatmap load and never attaches its late response to a destroyed map', async () => {
  let finish!: (response: Response) => void;
  const fetch = vi.fn<typeof globalThis.fetch>(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetch);
  const { instance } = setup();
  const loading = instance.toggleHeatmap();
  instance.destroy();
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  finish(new Response(JSON.stringify({ type: 'FeatureCollection', features: [] })));
  await loading;
  expect(fake.map.addSource.mock.calls.map((call) => call[0])).not.toContain('niceness');
});

it('inspects heatmap streets without moving an endpoint and reuses the cached layer', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ type: 'FeatureCollection', features: [] })));
  vi.stubGlobal('fetch', fetch);
  const { instance, events } = setup();
  await instance.toggleHeatmap();
  fake.map.queryRenderedFeatures.mockReturnValue([{ properties: {} }]);
  fake.handlers.click({
    originalEvent: { target: document.createElement('canvas') },
    point: { x: 1, y: 1 },
    lngLat: { lng: 23.73, lat: 37.97 },
  });
  fake.handlers['click:niceness-lines']({
    features: [{ properties: { name: 'Athens street', niceness: 0.8 } }],
  });
  expect(events.select).not.toHaveBeenCalled();
  expect(events.report).toHaveBeenCalledWith(expect.stringContaining('80/100'));
  await instance.toggleHeatmap();
  await instance.toggleHeatmap();
  expect(fetch).toHaveBeenCalledTimes(1);
  instance.destroy();
});

it('renders every selected-route place and synchronizes marker/list selection without moving endpoints', () => {
  const { instance, events } = setup();
  const route = routeFixture();
  const snapshot: MapSnapshot = {
    points: [null, null],
    route,
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  };
  instance.update(snapshot);
  const pins = fake.createdMarkers.slice();
  expect(pins).toHaveLength(10);
  expect(pins[0].element.tagName).toBe('BUTTON');
  expect(pins[9].element.textContent).toBe('10');
  pins[0].element.click();
  expect(events.place).toHaveBeenLastCalledWith('scenic-0');
  expect(pins[0].element.getAttribute('aria-pressed')).toBe('true');
  expect(events.select).not.toHaveBeenCalled();
  instance.showPlace(route.scenic.pois[9]);
  expect(pins[0].element.getAttribute('aria-pressed')).toBe('false');
  expect(pins[9].element.getAttribute('aria-pressed')).toBe('true');
  expect(events.place).toHaveBeenLastCalledWith('scenic-9');
  const fits = fake.map.fitBounds.mock.calls.length;
  const uploads = fake.sources.scenic.setData.mock.calls.length;
  instance.update({ ...snapshot, selection: 'fastest' });
  expect(fake.sources.scenic.setData).toHaveBeenCalledTimes(uploads);
  expect(fake.map.fitBounds).toHaveBeenCalledTimes(fits);
  expect(pins.every((pin) => pin.remove.mock.calls.length === 1)).toBe(true);
  expect(fake.createdMarkers.at(-1)?.element.getAttribute('aria-label')).toContain('Direct place');
  expect(events.place).toHaveBeenLastCalledWith(null);
  expect(fake.map.moveLayer).toHaveBeenLastCalledWith('fastest-line', 'connector-lines');
  instance.update({ ...snapshot, route: null });
  expect(fake.createdMarkers.every((pin) => pin.remove.mock.calls.length === 1)).toBe(true);
  instance.destroy();
});

it('handles routes with no places and removes all markers when destroyed', () => {
  const { instance } = setup();
  const route = routeFixture();
  route.scenic.pois = [];
  const snapshot: MapSnapshot = {
    points: [null, null],
    route,
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  };
  instance.update(snapshot);
  expect(fake.createdMarkers).toHaveLength(0);
  instance.update({ ...snapshot, selection: 'fastest' });
  expect(fake.createdMarkers).toHaveLength(1);
  instance.destroy();
  expect(fake.createdMarkers[0].remove).toHaveBeenCalledTimes(1);
});

it('locks map taps and endpoint dragging until Change route unlocks editing', () => {
  const points: MapSnapshot['points'] = [
    [23.72, 37.97],
    [23.74, 37.98],
  ];
  const { instance, events } = setup(points);
  const snapshot: MapSnapshot = {
    points,
    route: routeFixture(),
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  };
  instance.update(snapshot);
  const click = {
    originalEvent: { target: document.createElement('canvas') },
    point: { x: 10, y: 10 },
    lngLat: { lng: 23.73, lat: 37.975 },
  };
  fake.handlers.click(click);
  const dragStart = fake.marker.on.mock.calls.find((call) => call[0] === 'dragstart')?.[1];
  dragStart();
  expect(events.select).not.toHaveBeenCalled();
  expect(events.dragStart).not.toHaveBeenCalled();
  expect(fake.marker.setDraggable).toHaveBeenLastCalledWith(false);
  expect(fake.createdMarkers[0].element.classList.contains('locked')).toBe(true);
  instance.update({ ...snapshot, route: null, editable: true });
  expect(fake.marker.setDraggable).toHaveBeenLastCalledWith(true);
  fake.handlers.click(click);
  dragStart();
  expect(events.select).toHaveBeenCalledWith(0, [23.73, 37.975]);
  expect(events.dragStart).toHaveBeenCalledTimes(1);
  expect(events.dragStart).toHaveBeenCalledWith(0);
  instance.destroy();
});

it('switches overview detail at the number threshold and clears the zoom state on destroy', () => {
  const { instance, container } = setup();
  expect(container.classList.contains('places-zoomed-out')).toBe(true);
  fake.map.getZoom.mockReturnValue(16);
  fake.handlers.zoom();
  expect(container.classList.contains('places-zoomed-out')).toBe(true);
  fake.map.getZoom.mockReturnValue(16.5);
  fake.handlers.zoom();
  expect(container.classList.contains('places-zoomed-out')).toBe(false);
  fake.map.getZoom.mockReturnValue(15);
  fake.handlers.zoom();
  expect(container.classList.contains('places-zoomed-out')).toBe(true);
  instance.destroy();
  expect(container.classList.contains('places-zoomed-out')).toBe(false);
  fake.handlers.zoom();
  expect(container.classList.contains('places-zoomed-out')).toBe(false);
});

it('fits desktop results with city context and keeps every place in the overview', () => {
  const { instance, container } = setup();
  Object.defineProperty(container, 'clientWidth', { value: 1000 });
  Object.defineProperty(container, 'clientHeight', { value: 700 });
  instance.update({
    points: [
      [23.72, 37.97],
      [23.74, 37.98],
    ],
    route: routeFixture(),
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
  });
  expect(fake.map.fitBounds).toHaveBeenLastCalledWith(expect.anything(), {
    padding: { top: 140, bottom: 140, left: 140, right: 140 },
    maxZoom: 15.5,
    duration: 0,
  });
  const places = fake.createdMarkers.filter((marker) =>
    marker.element.classList.contains('place-pin'),
  );
  expect(places).toHaveLength(routeFixture().scenic.pois.length);
  expect(container.classList.contains('places-zoomed-out')).toBe(true);
  expect(places.every((marker) => marker.element.className === 'place-pin')).toBe(true);
  instance.destroy();
});

it('changes the route color without refitting, replacing places or closing the selected popup', () => {
  const { instance } = setup();
  const route = routeFixture();
  const snapshot: MapSnapshot = {
    points: [
      [23.72, 37.97],
      [23.74, 37.98],
    ],
    route,
    editable: false,
    selection: 'scenic',
    active: 0,
    bbox: [23.68, 37.94, 23.78, 38.01],
    theme: 'street-atlas',
  };
  instance.update(snapshot);
  instance.showPlace(route.scenic.pois[0]);
  const fits = fake.map.fitBounds.mock.calls.length;
  const markerCount = fake.createdMarkers.length;
  const popupRemovals = fake.popup.remove.mock.calls.length;
  instance.update({ ...snapshot, theme: 'city-stickers' });
  expect(fake.map.setPaintProperty).toHaveBeenLastCalledWith(
    'scenic-line',
    'line-color',
    '#ed168d',
  );
  expect(fake.map.fitBounds).toHaveBeenCalledTimes(fits);
  expect(fake.createdMarkers).toHaveLength(markerCount);
  expect(fake.popup.remove).toHaveBeenCalledTimes(popupRemovals);
  instance.update({ ...snapshot, theme: 'street-atlas' });
  expect(fake.map.setPaintProperty).toHaveBeenLastCalledWith(
    'scenic-line',
    'line-color',
    '#d93b20',
  );
  instance.destroy();
});
