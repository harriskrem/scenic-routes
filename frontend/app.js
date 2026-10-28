/* No build step. MapLibre is pinned in index.html; all user content uses textContent. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EXAMPLES = [
    { a: [23.7206, 37.9767], b: [23.7286, 37.9685], names: ['Thiseio metro', 'Acropolis Museum'] },
    { a: [23.7348, 37.9755], b: [23.7411, 37.9683], names: ['Syntagma', 'Panathenaic Stadium'] },
    { a: [23.7280, 37.9841], b: [23.7286, 37.9685], names: ['Omonia', 'Acropolis Museum'] },
    { a: [23.7348, 37.9755], b: [23.7130, 37.9785], names: ['Syntagma', 'Gazi / Technopolis'] },
    { a: [23.7413, 37.9772], b: [23.7256, 37.9760], names: ['Kolonaki Square', 'Monastiraki'] },
  ];
  const state = { points: [null, null], markers: [null, null], active: 0, route: null, version: 0,
    controller: null, searchVersions: [0, 0], heatmap: false, mapReady: false,
    bbox: [23.68, 37.94, 23.78, 38.01], popup: null };
  const empty = () => ({ type: 'FeatureCollection', features: [] });
  const feature = geometry => ({ type: 'Feature', geometry, properties: {} });
  const distance = metres => metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres)} m`;
  const status = (message, error = false) => { $('status').textContent = message; $('status').classList.toggle('error', error); };
  const input = index => $(index === 0 ? 'from-input' : 'to-input');
  const list = index => $(index === 0 ? 'from-results' : 'to-results');
  const clearSearch = index => { state.searchVersions[index]++; list(index).replaceChildren(); list(index).hidden = true; };
  const loading = enabled => { $('find-route').disabled = enabled; $('find-label').textContent = enabled ? 'Finding a nicer way…' : 'Find my scenic walk'; $('route-results').setAttribute('aria-busy', String(enabled)); };
  async function json(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Please check the places and distance allowance.');
    return data;
  }

  if (!window.maplibregl) { $('map-failure').hidden = false; status('The map library could not load. Check your internet connection and reload.', true); return; }
  let map;
  try {
    map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [23.731, 37.975], zoom: 14,
      minZoom: 11, maxZoom: 19, attributionControl: true });
  } catch (error) { $('map-failure').hidden = false; status('This browser could not start the map. Try a browser with WebGL support.', true); return; }
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.on('load', () => {
    state.mapReady = true;
    for (const name of ['fastest', 'scenic', 'connectors']) map.addSource(name, { type: 'geojson', data: empty() });
    map.addLayer({ id: 'fastest-casing', type: 'line', source: 'fastest', paint: { 'line-color': '#f6f3e9', 'line-width': 8 } });
    map.addLayer({ id: 'fastest-line', type: 'line', source: 'fastest', paint: { 'line-color': '#7c817c', 'line-width': 4, 'line-dasharray': [2, 1.7] } });
    map.addLayer({ id: 'scenic-casing', type: 'line', source: 'scenic', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#f6f3e9', 'line-width': 9 } });
    map.addLayer({ id: 'scenic-line', type: 'line', source: 'scenic', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#516d3c', 'line-width': 5 } });
    // These dotted links show snapping only; they are not verified walking directions.
    map.addLayer({ id: 'connector-lines', type: 'line', source: 'connectors', paint: { 'line-color': '#9b593d', 'line-width': 2, 'line-dasharray': [1, 2] } });
    drawRoute();
  });
  map.on('error', () => { if (!state.mapReady) $('map-failure').hidden = false; });
  map.on('load', () => { $('map-failure').hidden = true; });
  map.on('click', event => {
    if (event.originalEvent.target.closest('.maplibregl-marker, .maplibregl-popup')) return;
    if (state.heatmap && map.getLayer('niceness-lines') && map.queryRenderedFeatures(event.point, { layers: ['niceness-lines'] }).length) return;
    setPoint(state.active, [event.lngLat.lng, event.lngLat.lat], 'Point on the map');
  });

  function invalidateRoute() {
    state.version++;
    state.controller?.abort();
    state.route = null;
    state.popup?.remove();
    $('route-results').hidden = true;
    $('suggestions').hidden = false;
    loading(false);
    drawRoute();
  }
  function updateHint() {
    $('map-hint').textContent = state.points.every(Boolean) ? 'Drag A or B to adjust your walk' : `Choose ${state.active === 0 ? 'a starting point' : 'a destination'} on the map`;
  }
  function setPoint(index, coordinates, label, calculate = true) {
    const [west, south, east, north] = state.bbox;
    if (coordinates[0] < west || coordinates[0] > east || coordinates[1] < south || coordinates[1] > north) {
      status('Choose a place inside central Athens. Use the fit-map button to return to the area.', true); return;
    }
    invalidateRoute();
    clearSearch(index);
    state.points[index] = coordinates;
    input(index).value = label;
    if (!state.markers[index]) {
      const element = document.createElement('div');
      element.className = `map-pin ${index === 0 ? 'start' : ''}`;
      element.textContent = index === 0 ? 'A' : 'B';
      element.title = index === 0 ? 'Drag the starting point' : 'Drag the destination';
      const marker = new maplibregl.Marker({ element, draggable: true }).setLngLat(coordinates).addTo(map);
      marker.on('dragstart', invalidateRoute);
      marker.on('dragend', () => {
        const position = marker.getLngLat();
        const previous = state.points[index];
        setPoint(index, [position.lng, position.lat], 'Point on the map');
        if (state.points[index] === previous) marker.setLngLat(previous);
      });
      state.markers[index] = marker;
    } else state.markers[index].setLngLat(coordinates);
    state.active = state.points[1 - index] ? index : 1 - index;
    updateHint();
    if (calculate && state.points.every(Boolean)) findRoute();
    else status('Now choose the other end of your walk.');
  }

  async function search(index, event) {
    event.preventDefault();
    const query = input(index).value.trim();
    if (query.length < 3) { status('Enter at least three characters to search.', true); return; }
    clearSearch(index);
    const version = state.searchVersions[index];
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    status('Looking for that place in central Athens…');
    try {
      const data = await json(`/api/search?q=${encodeURIComponent(query)}`);
      if (version !== state.searchVersions[index]) return;
      list(index).replaceChildren();
      if (!data.results.length) {
        const item = document.createElement('li'); item.className = 'no-results'; item.textContent = 'No places found in this area. Try another name or select the map.'; list(index).append(item);
      }
      for (const place of data.results) {
        const li = document.createElement('li'), button = document.createElement('button');
        const title = document.createElement('strong'), subtitle = document.createElement('small');
        title.textContent = place.name; subtitle.textContent = place.label;
        button.append(title, subtitle);
        button.addEventListener('click', () => { setPoint(index, place.coordinates, place.name); map.flyTo({ center: place.coordinates, zoom: 15, duration: reducedMotion ? 0 : 700 }); });
        li.append(button); list(index).append(li);
      }
      list(index).hidden = false;
      status(data.results.length ? 'Choose a matching place below the search field.' : 'Try another name, or select a point on the map.');
    } catch (error) { if (version === state.searchVersions[index]) status(error.message, true); }
    finally { button.disabled = false; }
  }
  ['from', 'to'].forEach((name, index) => {
    $(`${name}-form`).addEventListener('submit', event => search(index, event));
    input(index).addEventListener('focus', () => { state.active = index; updateHint(); });
    input(index).addEventListener('input', () => {
      clearSearch(index); invalidateRoute(); state.points[index] = null; state.markers[index]?.remove(); state.markers[index] = null;
      state.active = index; updateHint(); status('Press search to find a place, or select it on the map.');
    });
    input(index).addEventListener('keydown', event => { if (event.key === 'Escape') clearSearch(index); });
  });

  async function findRoute() {
    if (!state.points.every(Boolean)) { status('Choose both a starting point and a destination first.', true); return; }
    invalidateRoute();
    const version = state.version;
    state.controller = new AbortController();
    const params = new URLSearchParams({ from: [...state.points[0]].reverse().join(','), to: [...state.points[1]].reverse().join(','), detour: $('detour').value });
    loading(true); status('Comparing public walking paths…');
    try {
      const route = await json(`/api/route?${params}`, { signal: state.controller.signal });
      if (version !== state.version) return;
      state.route = route;
      drawRoute(); renderResults(); fitRoute();
      status('Your walk is ready. Drag either pin to change it.');
    } catch (error) { if (error.name !== 'AbortError' && version === state.version) status(error.message || 'Could not find a route. Please try again.', true); }
    finally { if (version === state.version) loading(false); }
  }
  function drawRoute() {
    $('map-hint').hidden = Boolean(state.route);
    if (!state.mapReady) return;
    for (const name of ['fastest', 'scenic']) map.getSource(name).setData(state.route ? feature(state.route[name].geometry) : empty());
    const connectors = empty();
    if (state.route) ['from', 'to'].forEach((name, index) => {
      if (state.route.snapped[name].distance_m > 3) connectors.features.push(feature({ type: 'LineString', coordinates: [state.points[index], state.route.snapped[name].coordinates] }));
    });
    map.getSource('connectors').setData(connectors);
  }
  function fitRoute() {
    let coordinates = state.route ? [...state.route.fastest.geometry.coordinates, ...state.route.scenic.geometry.coordinates, ...state.points] : state.points.filter(Boolean);
    if (!coordinates.length) { map.fitBounds([[state.bbox[0], state.bbox[1]], [state.bbox[2], state.bbox[3]]], { padding: 45, duration: reducedMotion ? 0 : 700 }); return; }
    const bounds = coordinates.reduce((bounds, point) => bounds.extend(point), new maplibregl.LngLatBounds(coordinates[0], coordinates[0]));
    map.fitBounds(bounds, { padding: { top: 75, bottom: 95, left: 45, right: 65 }, maxZoom: 16, duration: reducedMotion ? 0 : 700 });
  }
  function renderResults() {
    const { fastest, scenic, same_route, snapped } = state.route;
    $('route-results').hidden = false; $('suggestions').hidden = true;
    $('fast-time').textContent = `${Math.round(fastest.duration_min)} min`;
    $('scenic-time').textContent = `${Math.round(scenic.duration_min)} min`;
    $('fast-distance').textContent = distance(fastest.length_m);
    $('scenic-distance').textContent = distance(scenic.length_m);
    const extra = Math.max(0, scenic.duration_min - fastest.duration_min);
    $('route-benefit').textContent = same_route ? 'The direct way is our best match within this allowance.' : `${extra < 1 ? 'Less than 1 extra minute' : `+${Math.round(extra)} min`} for a nicer walk.`;
    $('route-traits').replaceChildren();
    const traits = [];
    if (scenic.features.street > 0.65) traits.push('Pedestrian-friendly');
    if (scenic.features.green > 0.15) traits.push('Patches of green');
    if (scenic.features.archaeology > 0.12) traits.push('Ancient Athens');
    if (scenic.features.culture > 0.15) traits.push('Culture along the way');
    if (scenic.features.quiet > 0.8) traits.push('Away from main roads');
    traits.slice(0, 3).forEach(label => { const tag = document.createElement('span'); tag.textContent = label; $('route-traits').append(tag); });
    const maxSnap = Math.max(snapped.from.distance_m, snapped.to.distance_m);
    $('snap-note').hidden = maxSnap < 15;
    $('snap-note').textContent = `Routes start and end at nearby walking junctions (${Math.round(snapped.from.distance_m)} m from A, ${Math.round(snapped.to.distance_m)} m from B). Dotted links show the gap; check the access on the ground. These gaps are not included in distance or time.`;
    const warnings = [...new Set([...scenic.warnings, ...fastest.warnings])];
    $('walk-warnings').hidden = !warnings.length;
    $('warning-list').replaceChildren();
    warnings.forEach(warning => { const li = document.createElement('li'); li.textContent = warning; $('warning-list').append(li); });
    $('places-count').textContent = `${scenic.pois.length} nearby`;
    renderPlaces(false);
  }
  function renderPlaces(all) {
    const places = state.route.scenic.pois;
    $('places-list').replaceChildren();
    if (!places.length) { const li = document.createElement('li'); li.className = 'empty-places'; li.textContent = 'No named places mapped close to this path. Enjoy the streets themselves.'; $('places-list').append(li); }
    for (const place of places.slice(0, all ? undefined : 8)) {
      const li = document.createElement('li'), button = document.createElement('button'), body = document.createElement('span');
      const name = document.createElement('strong'), type = document.createElement('small'), arrow = document.createElement('span');
      name.textContent = place.name; type.textContent = place.type.replaceAll('_', ' '); arrow.textContent = '↗'; arrow.className = 'place-arrow'; arrow.setAttribute('aria-hidden', 'true');
      body.append(name, type); button.append(body, arrow); li.append(button); $('places-list').append(li);
      button.addEventListener('click', () => {
        state.popup?.remove();
        map.flyTo({ center: place.coordinates, zoom: 16.5, duration: reducedMotion ? 0 : 700 });
        const popup = document.createElement('div'), title = document.createElement('strong'), subtitle = document.createElement('small');
        title.textContent = place.name; subtitle.textContent = `${place.type.replaceAll('_', ' ')} · near the route`; popup.append(title, subtitle);
        state.popup = new maplibregl.Popup({ offset: 12 }).setLngLat(place.coordinates).setDOMContent(popup).addTo(map);
      });
    }
    $('show-more').hidden = all || places.length <= 8;
    $('show-more').textContent = `Show all ${places.length} places`;
  }
  $('show-more').addEventListener('click', () => renderPlaces(true));
  $('find-route').addEventListener('click', findRoute);
  $('fit-map').addEventListener('click', fitRoute);
  $('swap').addEventListener('click', () => {
    if (!state.points.every(Boolean)) { status('Choose both places before swapping them.', true); return; }
    const points = [...state.points], names = [input(0).value, input(1).value];
    setPoint(0, points[1], names[1], false); setPoint(1, points[0], names[0]);
  });
  let sliderTimer;
  $('detour').addEventListener('input', () => {
    const percent = Math.round((Number($('detour').value) - 1) * 100);
    $('detour-value').textContent = percent === 0 ? 'No extra distance' : `${percent}% extra`;
    $('detour').setAttribute('aria-valuetext', `Up to ${percent} percent extra distance`);
    clearTimeout(sliderTimer); invalidateRoute();
    if (state.points.every(Boolean)) { status('Updating your distance allowance…'); sliderTimer = setTimeout(findRoute, 220); }
  });
  $('clear-route').addEventListener('click', () => {
    clearTimeout(sliderTimer); invalidateRoute();
    state.points = [null, null]; state.markers.forEach(marker => marker?.remove()); state.markers = [null, null]; state.active = 0;
    [0, 1].forEach(index => { input(index).value = ''; clearSearch(index); });
    updateHint(); status('Choose two places, or try a walk below.');
  });
  document.querySelectorAll('[data-example]').forEach(button => button.addEventListener('click', () => {
    const example = EXAMPLES[Number(button.dataset.example)];
    setPoint(0, example.a, example.names[0], false); setPoint(1, example.b, example.names[1]);
  }));
  $('heatmap-toggle').addEventListener('click', async () => {
    if (!state.mapReady) { status('The map is still loading. Try again in a moment.'); return; }
    const button = $('heatmap-toggle');
    try {
      button.disabled = true;
      if (!map.getSource('niceness')) {
        const data = await json('/api/niceness.geojson');
        map.addSource('niceness', { type: 'geojson', data });
        map.addLayer({ id: 'niceness-lines', type: 'line', source: 'niceness', layout: { visibility: 'none' }, paint: {
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 16, 4], 'line-opacity': 0.8,
          'line-color': ['interpolate', ['linear'], ['get', 'niceness'], 0, '#ba765b', 0.3, '#ddc77a', 0.5, '#94ab69', 0.75, '#325f3a'],
        } }, 'fastest-casing');
        map.on('click', 'niceness-lines', event => {
          // Inspection should not move endpoints while the score layer is visible.
          if (!state.heatmap) return;
          const properties = event.features[0].properties;
          status(`${properties.name || 'Walking path'} · scenic score ${Math.round(properties.niceness * 100)}/100. Scores estimate mapped surroundings.`);
        });
      }
      state.heatmap = !state.heatmap;
      map.setLayoutProperty('niceness-lines', 'visibility', state.heatmap ? 'visible' : 'none');
      button.setAttribute('aria-pressed', String(state.heatmap)); $('heatmap-legend').hidden = !state.heatmap;
    } catch (error) { status(error.message || 'Could not load street scores.', true); }
    finally { button.disabled = false; }
  });
  json('/api/health').then(health => {
    state.bbox = health.bbox;
    if (health.status !== 'ready') status('The Athens walking data is not ready. Build the dataset and restart the app.', true);
  }).catch(() => status('The local server is unavailable. Restart it, then reload this page.', true));
  new ResizeObserver(() => map.resize()).observe($('map'));
})();
