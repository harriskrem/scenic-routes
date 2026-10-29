import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import { errorMessage, json } from './api';
import { cityCatalog, inCoverage } from './cities';
import type {
  City,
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
  const cities = ref<City[]>(cityCatalog);
  const cityId = ref('athens');
  const city = computed(
    () => cities.value.find((item) => item.id === cityId.value) ?? cities.value[0],
  );
  const bbox = computed(() => city.value.bbox);
  const examples = computed(() => city.value.examples);
  const locationBusy = ref(false);
  const currentLocation = ref<Coordinates | null>(null);
  const startLocationBusy = ref(false);
  const locationMessage = ref('');
  let interactionVersion = 0;
  let locationVersion = 0;
  let startLocationVersion = 0;
  const route = shallowRef<Route | null>(null);
  const detour = ref(1.3);
  const selection = ref<RouteSelection>('scenic');
  const hasCalculated = ref(false);
  const busy = ref(false);
  const canCalculate = computed(
    () =>
      points.value.every(Boolean) &&
      !busy.value &&
      !startLocationBusy.value &&
      city.value.available === true,
  );
  const status = reactive({ message: 'Choose two places, or try a walk below.', error: false });
  const searches = reactive([
    { results: [] as SearchPlace[], visible: false, busy: false, message: '', error: false },
    { results: [] as SearchPlace[], visible: false, busy: false, message: '', error: false },
  ]);
  const addresses = reactive([
    { busy: false, message: '' },
    { busy: false, message: '' },
  ]);
  const addressVersions = [0, 0];
  const addressControllers: (AbortController | undefined)[] = [];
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
    Object.assign(searches[index], {
      results: [],
      visible: false,
      busy: false,
      message: '',
      error: false,
    });
  }
  function cancelAddress(index: Endpoint) {
    addressVersions[index]++;
    addressControllers[index]?.abort();
    Object.assign(addresses[index], { busy: false, message: '' });
  }
  function invalidateRoute() {
    interactionVersion++;
    routeVersion++;
    routeController?.abort();
    route.value = null;
    busy.value = false;
    report('Choose a route preference, then calculate your walk.');
  }
  function cancelStartLocation() {
    const wasLocating = startLocationBusy.value;
    startLocationVersion++;
    startLocationBusy.value = false;
    if (wasLocating) report('Location request cancelled. Your points are unchanged.');
  }
  function startDrag(index: Endpoint) {
    cancelAddress(index);
    if (index === 0) cancelStartLocation();
    invalidateRoute();
  }
  function setPoint(index: Endpoint, coordinates: Coordinates, label = 'Point on the map') {
    if (disposed) return false;
    if (index === 0) cancelStartLocation();
    if (!inCoverage(coordinates, city.value.coverage)) {
      report(
        `Choose a place inside ${city.value.coverageLabel}. Use the fit-map button to return to the area.`,
        true,
      );
      return false;
    }
    invalidateRoute();
    clearSearch(index);
    cancelAddress(index);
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
  function selectMapPoint(index: Endpoint, coordinates: Coordinates) {
    const label = `${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`;
    if (!setPoint(index, coordinates, label)) return false;
    void resolveAddress(index, coordinates);
    return true;
  }
  async function resolveAddress(index: Endpoint, coordinates: Coordinates) {
    const version = addressVersions[index];
    const controller = new AbortController();
    addressControllers[index] = controller;
    const current = () => !disposed && version === addressVersions[index];
    addresses[index].busy = true;
    addresses[index].message = 'Finding the nearest address…';
    const params = new URLSearchParams({
      city: cityId.value,
      lat: String(coordinates[1]),
      lon: String(coordinates[0]),
    });
    try {
      const data = await json<{ result: SearchPlace | null }>(
        `/api/reverse?${params}`,
        controller.signal,
      );
      if (!current()) return;
      if (data.result) labels.value[index] = data.result.label;
      addresses[index].message = data.result
        ? ''
        : 'No address found. Your map point is ready to use.';
    } catch {
      if (current())
        addresses[index].message = 'Address lookup is unavailable. Your map point is ready to use.';
    } finally {
      if (current()) addresses[index].busy = false;
    }
  }
  function edit(index: Endpoint, value: string) {
    cancelAddress(index);
    if (index === 0) cancelStartLocation();
    labels.value[index] = value;
    clearSearch(index);
    searches[index].message = 'Type a place or address, then press Enter';
    invalidateRoute();
    points.value[index] = null;
    active.value = index;
    report('Press search to find a place, or select it on the map.');
  }
  async function search(index: Endpoint) {
    const query = labels.value[index].trim();
    if (disposed || searches[index].busy) return;
    if (query.length < 3 || query.length > 120) {
      searches[index].message = 'Enter between 3 and 120 characters to search.';
      searches[index].error = true;
      report(searches[index].message, true);
      return;
    }
    cancelAddress(index);
    clearSearch(index);
    const version = searchVersions[index];
    const controller = new AbortController();
    searchControllers[index] = controller;
    searches[index].busy = true;
    searches[index].message = `Searching ${city.value.name}…`;
    report(`Looking for that place in ${city.value.name}…`);
    try {
      const data = await json<{ results: SearchPlace[] }>(
        `/api/search?city=${cityId.value}&q=${encodeURIComponent(query)}`,
        controller.signal,
      );
      if (disposed || version !== searchVersions[index]) return;
      Object.assign(searches[index], { results: data.results, visible: true });
      searches[index].message = data.results.length
        ? 'Use ↑ and ↓ to choose a result, then press Enter.'
        : 'No places found in this area. Try another name or select the map.';
      report(
        data.results.length
          ? 'Choose a matching place below the search field.'
          : 'Try another name, or select a point on the map.',
      );
    } catch (error) {
      if (!controller.signal.aborted && version === searchVersions[index]) {
        searches[index].error = true;
        searches[index].message = errorMessage(
          error,
          'Place search is unavailable. Try again later or select a point on the map.',
        );
        report(searches[index].message, true);
      }
    } finally {
      if (!disposed && version === searchVersions[index]) searches[index].busy = false;
    }
  }
  async function findRoute() {
    if (disposed || startLocationBusy.value || !city.value.available) return;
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
      city: cityId.value,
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
    cancelStartLocation();
    invalidateRoute();
    hasCalculated.value = false;
    points.value = [null, null];
    labels.value = ['', ''];
    active.value = 0;
    clearSearch(0);
    clearSearch(1);
    cancelAddress(0);
    cancelAddress(1);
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
  function stored(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function remember(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Storage may be disabled. */
    }
  }
  function setCity(id: string, source: 'manual' | 'location' | 'restore' = 'manual') {
    if (disposed || !cities.value.some((item) => item.id === id)) return;
    if (source === 'manual') {
      cancelStartLocation();
      interactionVersion++;
      locationVersion++;
      locationBusy.value = false;
      locationMessage.value = '';
    }
    if (cityId.value !== id) {
      reset();
      cityId.value = id;
      if (!city.value.available)
        report(`Walking data for ${city.value.name} is not ready yet. Choose another city.`, true);
    }
    remember('scenic-city', id);
  }
  async function locate(automatic = false) {
    if (disposed) return;
    if (!automatic) cancelStartLocation();
    const version = ++locationVersion;
    const intent = interactionVersion;
    if (!navigator.geolocation || !window.isSecureContext) {
      locationMessage.value = 'Location is unavailable here. Choose a city.';
      return;
    }
    if (automatic && stored('scenic-location-requested')) {
      try {
        const permission = await navigator.permissions.query({ name: 'geolocation' });
        if (disposed || version !== locationVersion || intent !== interactionVersion) return;
        if (permission.state !== 'granted') {
          if (permission.state === 'denied')
            locationMessage.value = 'Location access is off. Choose a city.';
          return;
        }
      } catch {
        return;
      }
    }
    if (disposed || version !== locationVersion || intent !== interactionVersion) return;
    remember('scenic-location-requested', 'yes');
    locationBusy.value = true;
    locationMessage.value = 'Finding your city…';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (disposed || version !== locationVersion) return;
        locationBusy.value = false;
        if (intent !== interactionVersion) {
          locationMessage.value = '';
          return;
        }
        const point: Coordinates = [position.coords.longitude, position.coords.latitude];
        currentLocation.value = point;
        const match = cities.value.find(
          (item) => item.available && inCoverage(point, item.coverage),
        );
        if (match) {
          setCity(match.id, 'location');
          locationMessage.value = `Showing ${match.name}.`;
        } else locationMessage.value = 'No supported area nearby. Choose a city.';
      },
      (error) => {
        if (disposed || version !== locationVersion) return;
        locationBusy.value = false;
        if (intent !== interactionVersion) {
          locationMessage.value = '';
          return;
        }
        locationMessage.value =
          error.code === 1
            ? 'Location access was denied. Choose a city.'
            : error.code === 3
              ? 'Location took too long. Try again or choose a city.'
              : 'Couldn’t find your location. Choose a city.';
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }
  function locateStart(onLocated?: (point: Coordinates) => void) {
    if (disposed) return;
    cancelStartLocation();
    interactionVersion++;
    locationVersion++;
    locationBusy.value = false;
    locationMessage.value = '';
    clearSearch(0);
    cancelAddress(0);
    if (!navigator.geolocation || !window.isSecureContext) {
      report(
        'Current location is unavailable here. Choose your starting point on the map or search for it.',
        true,
      );
      return;
    }
    if (city.value.available !== true) {
      report(`Walking data for ${city.value.name} is not ready yet. Choose another city.`, true);
      return;
    }
    const version = startLocationVersion;
    const selectedCity = cityId.value;
    startLocationBusy.value = true;
    remember('scenic-location-requested', 'yes');
    report('Finding your current location…');
    const current = () =>
      !disposed && version === startLocationVersion && selectedCity === cityId.value;
    const failed = (message: string) => {
      if (!current()) return;
      startLocationBusy.value = false;
      report(message, true);
    };
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!current()) return;
          startLocationBusy.value = false;
          const point: Coordinates = [position.coords.longitude, position.coords.latitude];
          currentLocation.value = point;
          if (!inCoverage(point, city.value.coverage)) {
            failed(
              `Your current location is outside ${city.value.coverageLabel}. Choose a starting point here or change the city.`,
            );
            return;
          }
          if (setPoint(0, point, 'Current location')) {
            report(
              points.value[1]
                ? 'Starting point set to your current location. Calculate your walk when ready.'
                : 'Starting point set to your current location. Choose a destination.',
            );
            onLocated?.(point);
          }
        },
        (error) =>
          failed(
            error.code === 1
              ? 'Location access was denied. Allow location access or choose your starting point manually.'
              : error.code === 3
                ? 'Finding your starting location took too long. Try GPS again or choose it manually.'
                : 'Couldn’t find your starting location. Try GPS again or choose it manually.',
          ),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      );
    } catch {
      failed('Current location is unavailable here. Choose your starting point manually.');
    }
  }
  async function loadHealth() {
    const remembered = stored('scenic-city');
    if (remembered) setCity(remembered, 'restore');
    const restoredIntent = interactionVersion;
    try {
      const data = await json<{ cities: City[] }>('/api/cities', healthController.signal);
      if (disposed) return;
      // Only accept known city IDs, keeping the shared catalog as the allowlist.
      const knownCities = data.cities.filter((item) =>
        cityCatalog.some((known) => known.id === item.id),
      );
      if (!knownCities.length) throw new Error('No cities available');
      cities.value = knownCities;
      if (!knownCities.some((item) => item.id === cityId.value))
        setCity(knownCities[0].id, 'restore');
      if (!city.value.available)
        report(`Walking data for ${city.value.name} is not ready yet. Choose another city.`, true);
      else if (status.message.startsWith('Walking data for'))
        report('Choose two places, or try a walk below.');
      if (interactionVersion === restoredIntent) void locate(true);
    } catch {
      if (!healthController.signal.aborted)
        report('The local server is unavailable. Restart it, then reload this page.', true);
    }
  }
  watch(
    selection,
    () => {
      interactionVersion++;
    },
    { flush: 'sync' },
  );
  onScopeDispose(() => {
    disposed = true;
    cancelStartLocation();
    locationVersion++;
    invalidateRoute();
    clearSearch(0);
    clearSearch(1);
    cancelAddress(0);
    cancelAddress(1);
    healthController.abort();
  });
  return {
    cities,
    cityId,
    city,
    examples,
    locationBusy,
    currentLocation,
    startLocationBusy,
    locationMessage,
    setCity,
    locate,
    locateStart,
    startDrag,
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
    addresses,
    percent,
    hint,
    report,
    clearSearch,
    invalidateRoute,
    setPoint,
    selectMapPoint,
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
