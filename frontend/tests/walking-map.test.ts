import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWalkingMap, type MapSnapshot } from '../src/walkingMap';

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
    fitBounds: vi.fn(),
    flyTo: vi.fn(),
    setLayoutProperty: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
  };
  const marker = {
    setLngLat: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    remove: vi.fn(),
  };
  const popup = {
    setLngLat: vi.fn().mockReturnThis(),
    setDOMContent: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
  };
  return { map, marker, popup, handlers, sources };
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
    constructor() {
      Object.assign(this, fake.marker);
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
function setup(points: MapSnapshot['points'] = [null, null]) {
  const events = {
    select: vi.fn(() => true),
    dragStart: vi.fn(),
    ready: vi.fn(),
    failure: vi.fn(),
    report: vi.fn(),
  };
  const instance = createWalkingMap(
    document.createElement('div'),
    { points, route: null, active: 0, bbox: [23.68, 37.94, 23.78, 38.01] },
    events,
  );
  fake.handlers.load();
  return { instance, events };
}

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
