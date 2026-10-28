import { computed, onScopeDispose, reactive, ref, shallowRef } from 'vue';
import { errorMessage, json } from './api';
import type {
  Bbox,
  Coordinates,
  Endpoint,
  Example,
  Points,
  Route,
  RouteSelection,
  SearchPlace,
} from './types';

export function usePlanner() {
  const points = ref<Points>([null, null]);
  const labels = ref<[string, string]>(['', '']);
  const active = ref<Endpoint>(0);
  const bbox = ref<Bbox>([23.68, 37.94, 23.78, 38.01]);
  const route = shallowRef<Route | null>(null);
  const detour = ref(1.3);
  const selection = ref<RouteSelection>('scenic');
  const hasCalculated = ref(false);
  const busy = ref(false);
  const canCalculate = computed(() => points.value.every(Boolean) && !busy.value);
  const status = reactive({ message: 'Choose two places, or try a walk below.', error: false });
  const searches = reactive([
    { results: [] as SearchPlace[], visible: false, busy: false },
    { results: [] as SearchPlace[], visible: false, busy: false },
  ]);
  let disposed = false;
  let routeVersion = 0;
  let routeController: AbortController | undefined;
  const searchVersions = [0, 0];
  const searchControllers: (AbortController | undefined)[] = [];
  const healthController = new AbortController();
  const percent = computed(() => Math.round((detour.value - 1) * 100));
  const hint = computed(() =>
    busy.value
      ? 'Calculating your walk…'
      : points.value.every(Boolean)
        ? 'Choose a route preference, then calculate your walk'
        : `Choose ${active.value === 0 ? 'a starting point' : 'a destination'} on the map`,
  );

  function report(message: string, error = false) {
    if (!disposed) Object.assign(status, { message, error });
  }
  function clearSearch(index: Endpoint) {
    searchVersions[index]++;
    searchControllers[index]?.abort();
    Object.assign(searches[index], { results: [], visible: false, busy: false });
  }
  function invalidateRoute() {
    routeVersion++;
    routeController?.abort();
    route.value = null;
    busy.value = false;
    report('Choose a route preference, then calculate your walk.');
  }
  function setPoint(index: Endpoint, coordinates: Coordinates, label = 'Point on the map') {
    if (disposed) return false;
    const [west, south, east, north] = bbox.value;
    if (
      coordinates[0] < west ||
      coordinates[0] > east ||
      coordinates[1] < south ||
      coordinates[1] > north
    ) {
      report(
        'Choose a place inside central Athens. Use the fit-map button to return to the area.',
        true,
      );
      return false;
    }
    invalidateRoute();
    clearSearch(index);
    points.value[index] = coordinates;
    labels.value[index] = label;
    active.value = points.value[1 - index] ? index : ((1 - index) as Endpoint);
    report(
      points.value.every(Boolean)
        ? 'Choose a route preference, then calculate your walk.'
        : 'Now choose the other end of your walk.',
    );
    return true;
  }
  function edit(index: Endpoint, value: string) {
    labels.value[index] = value;
    clearSearch(index);
    invalidateRoute();
    points.value[index] = null;
    active.value = index;
    report('Press search to find a place, or select it on the map.');
  }
  async function search(index: Endpoint) {
    const query = labels.value[index].trim();
    if (query.length < 3) {
      report('Enter at least three characters to search.', true);
      return;
    }
    clearSearch(index);
    const version = searchVersions[index];
    const controller = new AbortController();
    searchControllers[index] = controller;
    searches[index].busy = true;
    report('Looking for that place in central Athens…');
    try {
      const data = await json<{ results: SearchPlace[] }>(
        `/api/search?q=${encodeURIComponent(query)}`,
        controller.signal,
      );
      if (disposed || version !== searchVersions[index]) return;
      Object.assign(searches[index], { results: data.results, visible: true });
      report(
        data.results.length
          ? 'Choose a matching place below the search field.'
          : 'Try another name, or select a point on the map.',
      );
    } catch (error) {
      if (!controller.signal.aborted && version === searchVersions[index])
        report(
          errorMessage(
            error,
            'Place search is unavailable. Try again later or select a point on the map.',
          ),
          true,
        );
    } finally {
      if (!disposed && version === searchVersions[index]) searches[index].busy = false;
    }
  }
  async function findRoute() {
    if (disposed) return;
    const [from, to] = points.value;
    if (!from || !to) {
      report('Choose both a starting point and a destination first.', true);
      return;
    }
    invalidateRoute();
    const version = routeVersion;
    const controller = new AbortController();
    routeController = controller;
    const params = new URLSearchParams({
      from: [...from].reverse().join(','),
      to: [...to].reverse().join(','),
      detour: String(detour.value),
    });
    busy.value = true;
    report('Comparing public walking paths…');
    try {
      const result = await json<Route>(`/api/route?${params}`, controller.signal);
      if (disposed || version !== routeVersion) return;
      route.value = result;
      hasCalculated.value = true;
      report('Your walk is ready. Select a route or explore nearby places.');
    } catch (error) {
      if (!controller.signal.aborted && version === routeVersion)
        report(errorMessage(error, 'Could not find a route. Please try again.'), true);
    } finally {
      if (!disposed && version === routeVersion) busy.value = false;
    }
  }
  function setDetour(value: number) {
    if (detour.value === value) return;
    detour.value = value;
    invalidateRoute();
  }
  function changeRoute() {
    invalidateRoute();
    active.value = 0;
    report('Choose new points or drag A and B, then recalculate your walk.');
  }
  function reset() {
    invalidateRoute();
    hasCalculated.value = false;
    points.value = [null, null];
    labels.value = ['', ''];
    active.value = 0;
    clearSearch(0);
    clearSearch(1);
    report('Choose two places, or try a walk below.');
  }
  function swap() {
    const [from, to] = points.value;
    if (!from || !to) {
      report('Choose both places before swapping them.', true);
      return;
    }
    const previousLabels = [...labels.value];
    setPoint(0, to, previousLabels[1]);
    setPoint(1, from, previousLabels[0]);
  }
  function chooseExample(example: Example) {
    setPoint(0, example.a, example.names[0]);
    setPoint(1, example.b, example.names[1]);
  }
  async function loadHealth() {
    try {
      const health = await json<{ status: string; bbox: Bbox }>(
        '/api/health',
        healthController.signal,
      );
      if (disposed) return;
      bbox.value = health.bbox;
      if (health.status !== 'ready')
        report(
          'The Athens walking data is not ready. Build the dataset and restart the app.',
          true,
        );
    } catch {
      if (!healthController.signal.aborted)
        report('The local server is unavailable. Restart it, then reload this page.', true);
    }
  }
  onScopeDispose(() => {
    disposed = true;
    invalidateRoute();
    clearSearch(0);
    clearSearch(1);
    healthController.abort();
  });
  return {
    points,
    labels,
    active,
    bbox,
    route,
    detour,
    selection,
    hasCalculated,
    canCalculate,
    busy,
    status,
    searches,
    percent,
    hint,
    report,
    clearSearch,
    invalidateRoute,
    setPoint,
    edit,
    search,
    findRoute,
    setDetour,
    reset,
    changeRoute,
    swap,
    chooseExample,
    loadHealth,
  };
}
