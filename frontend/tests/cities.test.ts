import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { cityCatalog, inCoverage } from '../src/cities';
import { usePlanner } from '../src/usePlanner';
import type { City, Route } from '../src/types';

const scopes: ReturnType<typeof effectScope>[] = [];
const fixtureCities: City[] = cityCatalog.map((city) => ({
  ...city,
  available: true,
  coverage: city.coverage ?? {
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
  },
}));

function planner() {
  const scope = effectScope();
  scopes.push(scope);
  const value = scope.run(usePlanner);
  if (!value) throw new Error('Planner did not initialize');
  return value;
}
function gps() {
  const callbacks: { success: PositionCallback; error?: PositionErrorCallback | null }[] = [];
  const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((success, error) => {
    callbacks.push({ success, error });
  });
  const query = vi.fn().mockResolvedValue({ state: 'granted' });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition }, permissions: { query } });
  return {
    getCurrentPosition,
    query,
    success(lon: number, lat: number, index = 0) {
      callbacks[index].success({
        coords: { longitude: lon, latitude: lat },
      } as GeolocationPosition);
    },
    error(code: number, index = 0) {
      callbacks[index].error?.({ code } as GeolocationPositionError);
    },
  };
}
function catalogFetch() {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ cities: fixtureCities })));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
beforeEach(() => localStorage.clear());
afterEach(() => {
  scopes.splice(0).forEach((scope) => {
    scope.stop();
  });
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('matches polygon holes, multiple polygons, boundaries, and nonfinite coordinates', () => {
  const geometry = {
    type: 'MultiPolygon' as const,
    coordinates: [
      [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
          [0, 0],
        ],
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 2],
          [1, 1],
        ],
      ],
      [
        [
          [10, 10],
          [11, 10],
          [11, 11],
          [10, 11],
          [10, 10],
        ],
      ],
    ],
  };
  expect(inCoverage([0.5, 0.5], geometry)).toBe(true);
  expect(inCoverage([1.5, 1.5], geometry)).toBe(false);
  expect(inCoverage([1, 1.5], geometry)).toBe(true);
  expect(inCoverage([10.5, 10.5], geometry)).toBe(true);
  expect(inCoverage([4, 3], geometry)).toBe(true);
  expect(inCoverage([8, 8], geometry)).toBe(false);
  expect(inCoverage([NaN, 0], geometry)).toBe(false);
});

describe('location-based city selection', () => {
  it('requests once after loading coverage, selects the city only, and stores no coordinates', async () => {
    const location = gps();
    const fetch = catalogFetch();
    const p = planner();
    await p.loadHealth();
    expect(location.getCurrentPosition).toHaveBeenCalledTimes(1);
    location.success(4.895, 52.37);
    expect(p.cityId.value).toBe('amsterdam');
    expect(p.points.value).toEqual([null, null]);
    expect(p.currentLocation.value).toEqual([4.895, 52.37]);
    expect(p.examples.value).toHaveLength(3);
    expect(localStorage.getItem('scenic-city')).toBe('amsterdam');
    expect(localStorage.length).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toBe('/api/cities');
  });

  it('restores the remembered city immediately and reuses previously granted permission', async () => {
    localStorage.setItem('scenic-city', 'luxembourg');
    localStorage.setItem('scenic-location-requested', 'yes');
    const location = gps();
    catalogFetch();
    const p = planner();
    const initializing = p.loadHealth();
    expect(p.cityId.value).toBe('luxembourg');
    await initializing;
    await Promise.resolve();
    expect(location.query).toHaveBeenCalledWith({ name: 'geolocation' });
    location.success(4.895, 52.37);
    expect(p.cityId.value).toBe('amsterdam');
    expect(p.currentLocation.value).toEqual([4.895, 52.37]);
  });

  it('does not repeatedly prompt after denial and allows an explicit retry', async () => {
    localStorage.setItem('scenic-location-requested', 'yes');
    const location = gps();
    location.query.mockResolvedValue({ state: 'denied' });
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    await Promise.resolve();
    expect(location.getCurrentPosition).not.toHaveBeenCalled();
    await p.locate();
    expect(location.getCurrentPosition).toHaveBeenCalledTimes(1);
    location.error(1);
    expect(p.locationMessage.value).toContain('denied');
    expect(p.cityId.value).toBe('athens');
  });

  it.each([1, 2, 3])('keeps the remembered city when location fails with code %i', async (code) => {
    localStorage.setItem('scenic-city', 'luxembourg');
    const location = gps();
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    location.error(code);
    expect(p.cityId.value).toBe('luxembourg');
    expect(p.currentLocation.value).toBeNull();
    expect(p.locationBusy.value).toBe(false);
    expect(p.locationMessage.value).toMatch(/denied|find|too long/);
  });

  it('keeps the current city outside coverage and does not select unavailable cities', async () => {
    const location = gps();
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    location.success(2.35, 48.86);
    expect(p.cityId.value).toBe('athens');
    expect(p.currentLocation.value).toEqual([2.35, 48.86]);
    expect(p.locationMessage.value).toContain('No supported area');
    p.cities.value = fixtureCities.map((city) => ({ ...city, available: city.id !== 'amsterdam' }));
    await p.locate();
    location.success(4.895, 52.37, 1);
    expect(p.cityId.value).toBe('athens');
  });

  it('does not replace manual selection or planning activity with a late location result', async () => {
    const location = gps();
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    p.setCity('luxembourg');
    location.success(4.895, 52.37);
    expect(p.cityId.value).toBe('luxembourg');
    await p.locate();
    p.edit(0, 'Museum');
    location.success(4.895, 52.37, 1);
    expect(p.cityId.value).toBe('luxembourg');
    expect(p.labels.value[0]).toBe('Museum');
  });

  it('ignores callbacks after unmount and explains unavailable browser location', async () => {
    const location = gps();
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    scopes[0].stop();
    location.success(4.895, 52.37);
    expect(p.cityId.value).toBe('athens');
    expect(p.currentLocation.value).toBeNull();
    vi.stubGlobal('isSecureContext', false);
    const other = planner();
    await other.locate();
    expect(other.locationMessage.value).toContain('unavailable');
  });
});

describe('current location as the starting point', () => {
  it('fills only A, preserves a destination entered while locating, and waits for calculation', () => {
    const location = gps();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    const showPoint = vi.fn();
    p.locateStart(showPoint);
    expect(p.startLocationBusy.value).toBe(true);
    expect(location.getCurrentPosition).toHaveBeenLastCalledWith(
      expect.any(Function),
      expect.any(Function),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 30000,
      },
    );
    p.edit(1, 'Acropolis Museum');
    p.setPoint(1, [23.7286, 37.9685], 'Acropolis Museum');
    location.success(23.7206, 37.9767);
    expect(p.currentLocation.value).toEqual([23.7206, 37.9767]);
    expect(p.points.value).toEqual([
      [23.7206, 37.9767],
      [23.7286, 37.9685],
    ]);
    expect(p.labels.value).toEqual(['Current location', 'Acropolis Museum']);
    expect(p.startLocationBusy.value).toBe(false);
    expect(p.canCalculate.value).toBe(true);
    expect(showPoint).toHaveBeenCalledWith([23.7206, 37.9767]);
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem('scenic-location-requested')).toBe('yes');
    expect(localStorage.length).toBe(1);
  });

  it('clears an old calculated route on success and keeps its destination and preferences', async () => {
    const location = gps();
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ same_route: true })));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.chooseExample(p.examples.value[0]);
    p.setDetour(1.7);
    p.selection.value = 'fastest';
    await p.findRoute();
    const destination = p.points.value[1];
    p.locateStart();
    expect(p.canCalculate.value).toBe(false);
    await p.findRoute();
    expect(fetch).toHaveBeenCalledTimes(1);
    location.success(23.735, 37.976);
    expect(p.route.value).toBeNull();
    expect(p.points.value[1]).toEqual(destination);
    expect(p.detour.value).toBe(1.7);
    expect(p.selection.value).toBe('fastest');
    expect(p.canCalculate.value).toBe(true);
  });

  it.each([1, 2, 3])('keeps existing points after GPS error %i and allows retry', (code) => {
    const location = gps();
    const p = planner();
    p.chooseExample(p.examples.value[0]);
    const previous = [...p.points.value];
    p.locateStart();
    location.error(code);
    expect(p.points.value).toEqual(previous);
    expect(p.status.error).toBe(true);
    expect(p.startLocationBusy.value).toBe(false);
    p.locateStart();
    location.success(23.735, 37.976, 1);
    expect(p.labels.value[0]).toBe('Current location');
    expect(p.status.error).toBe(false);
  });

  it('keeps the selected city and destination when GPS is outside its coverage', () => {
    const location = gps();
    const p = planner();
    p.cities.value = fixtureCities;
    p.chooseExample(p.examples.value[0]);
    const previous = [...p.points.value];
    p.locateStart();
    location.success(4.895, 52.37);
    expect(p.cityId.value).toBe('athens');
    expect(p.points.value).toEqual(previous);
    expect(p.status.message).toContain('outside Central Athens');
    expect(p.status.error).toBe(true);
  });

  it('ignores callbacks after manual edits, a city change, reset, or unmount', () => {
    const location = gps();
    const p = planner();
    p.cities.value = fixtureCities;
    p.locateStart();
    p.edit(0, 'My starting point');
    location.success(23.735, 37.976);
    expect(p.labels.value[0]).toBe('My starting point');
    p.locateStart();
    p.startDrag(0);
    p.setPoint(0, [23.73, 37.975], 'My map point');
    location.success(23.735, 37.976, 1);
    expect(p.labels.value[0]).toBe('My map point');
    p.locateStart();
    p.setCity('luxembourg');
    location.success(23.735, 37.976, 2);
    expect(p.points.value[0]).toBeNull();
    p.locateStart();
    p.reset();
    location.success(6.13, 49.611, 3);
    expect(p.points.value[0]).toBeNull();
    p.locateStart();
    scopes[0].stop();
    location.success(6.13, 49.611, 4);
    expect(p.points.value[0]).toBeNull();
  });

  it('supersedes city detection and earlier GPS requests without changing B', async () => {
    const location = gps();
    catalogFetch();
    const p = planner();
    await p.loadHealth();
    p.locateStart();
    location.success(4.895, 52.37, 0);
    expect(p.cityId.value).toBe('athens');
    p.locateStart();
    location.success(23.735, 37.976, 1);
    expect(p.points.value[0]).toBeNull();
    p.startDrag(1);
    location.success(23.7206, 37.9767, 2);
    expect(p.points.value[0]).toEqual([23.7206, 37.9767]);
    expect(p.points.value[1]).toBeNull();
  });

  it('reports unsupported browser location and unavailable data without altering points', () => {
    const location = gps();
    const p = planner();
    vi.stubGlobal('isSecureContext', false);
    p.locateStart();
    expect(p.status.message).toContain('unavailable here');
    vi.stubGlobal('isSecureContext', true);
    p.setCity('amsterdam');
    p.locateStart();
    expect(p.status.message).toContain('not ready');
    expect(location.getCurrentPosition).not.toHaveBeenCalled();
    expect(p.points.value).toEqual([null, null]);
  });
});

it('switching cities clears old results and cancels stale search and route work, preserving preferences', async () => {
  let finishSearch!: (response: Response) => void;
  let finishRoute!: (response: Response) => void;
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishSearch = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishRoute = resolve;
        }),
    );
  vi.stubGlobal('fetch', fetch);
  const p = planner();
  p.cities.value = fixtureCities;
  p.edit(0, 'Museum');
  const searching = p.search(0);
  p.chooseExample(p.examples.value[0]);
  p.setDetour(1.7);
  p.selection.value = 'fastest';
  const routing = p.findRoute();
  p.setCity('luxembourg');
  finishSearch(new Response(JSON.stringify({ results: [{ name: 'Late Athens place' }] })));
  finishRoute(new Response(JSON.stringify({ same_route: true } as Route)));
  await Promise.all([searching, routing]);
  expect(p.points.value).toEqual([null, null]);
  expect(p.labels.value).toEqual(['', '']);
  expect(p.route.value).toBeNull();
  expect(p.searches[0].results).toEqual([]);
  expect(p.detour.value).toBe(1.7);
  expect(p.selection.value).toBe('fastest');
  expect(fetch.mock.calls.every((call) => call[1].signal.aborted)).toBe(true);
  expect(String(fetch.mock.calls[0][0])).toContain('city=athens');
  expect(String(fetch.mock.calls[1][0])).toContain('city=athens');
  p.chooseExample(p.examples.value[0]);
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ same_route: true })));
  await p.findRoute();
  expect(String(fetch.mock.calls[2][0])).toContain('city=luxembourg');
});
