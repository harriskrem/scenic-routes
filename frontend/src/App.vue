<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import AtlasIcon from './components/AtlasIcon.vue';
import PlannerControls from './components/PlannerControls.vue';
import CalculateWalk from './components/CalculateWalk.vue';
import MapView from './components/MapView.vue';
import EndpointSearch from './components/EndpointSearch.vue';
import RouteResults from './components/RouteResults.vue';
import { usePlanner } from './usePlanner';
import type { Endpoint, Place, SearchPlace } from './types';

const {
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
} = usePlanner();
const orderedExamples = computed(() =>
  cityId.value === 'athens'
    ? [
        examples.value[0],
        examples.value[1],
        examples.value[3],
        examples.value[2],
        examples.value[4],
      ]
    : examples.value,
);
const mapView = ref<InstanceType<typeof MapView>>();
const panelContent = ref<HTMLElement>();
const selectedPlace = ref<Place['id'] | null>(null);
watch(
  route,
  (next) => {
    if (!next) {
      selectedPlace.value = null;
      return;
    }
    panelContent.value?.scrollTo({ top: 0 });
    if (window.matchMedia('(max-width: 959px)').matches && window.scrollY > 180) {
      mapView.value?.reveal();
    }
  },
  { flush: 'post' },
);
onMounted(loadHealth);
watch(city, (value) => {
  if (typeof document === 'undefined') return;
  const title = `Scenic Walking Routes in ${value.name} | Scenic Routes`;
  const description = `Find the nicer way through ${value.name}. Compare scenic and shortest walks through quiet streets, greenery, and cultural places.`;
  document.title = title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', description);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
});
function inspectPlace(place: Place) {
  if (window.matchMedia('(max-width: 959px)').matches) mapView.value?.reveal();
  mapView.value?.showPlace(place);
}
function choosePlace(index: Endpoint, place: SearchPlace) {
  if (setPoint(index, place.coordinates, place.label || place.name))
    mapView.value?.flyTo(place.coordinates);
}
function useStartingLocation() {
  locateStart((point) => mapView.value?.flyTo(point));
}
</script>

<template>
  <main class="app">
    <header class="brand">
      <a href="/" class="brand-link" aria-label="Scenic Routes home"
        ><span class="brand-mark"><AtlasIcon name="arrow" /></span>
        <h1>Scenic Routes</h1></a
      >
      <div class="city-controls">
        <label class="city-label" for="city-select"
          >City
          <select
            id="city-select"
            :value="cityId"
            @change="setCity(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="item in cities" :key="item.id" :value="item.id">
              {{ item.name }}{{ item.available === false ? ' (data unavailable)' : '' }}
            </option>
          </select>
        </label>
        <button
          type="button"
          class="location-button"
          :disabled="locationBusy"
          @click="locate(false)"
        >
          <AtlasIcon name="locate" /><span>{{ locationBusy ? 'Locating…' : 'Find my city' }}</span>
        </button>
        <p class="location-status" role="status">{{ locationMessage || city.coverageLabel }}</p>
      </div>
    </header>
    <section class="itinerary" aria-label="Start and destination">
      <div class="endpoint-cell">
        <EndpointSearch
          :index="0"
          :value="labels[0]"
          :location-busy="startLocationBusy"
          :address-busy="addresses[0].busy"
          :address-message="addresses[0].message"
          v-bind="searches[0]"
          @edit="edit(0, $event)"
          @focus="active = 0"
          @dismiss="clearSearch(0)"
          @search="search(0)"
          @select="choosePlace(0, $event)"
          @locate="useStartingLocation"
        />
      </div>
      <button
        type="button"
        id="swap"
        class="swap-button"
        aria-label="Swap start and destination"
        title="Swap start and destination"
        @click="swap"
      >
        <AtlasIcon name="swap" />
      </button>
      <div class="endpoint-cell">
        <EndpointSearch
          :index="1"
          :value="labels[1]"
          :address-busy="addresses[1].busy"
          :address-message="addresses[1].message"
          v-bind="searches[1]"
          @edit="edit(1, $event)"
          @focus="active = 1"
          @dismiss="clearSearch(1)"
          @search="search(1)"
          @select="choosePlace(1, $event)"
        />
      </div>
      <div class="itinerary-note">
        <AtlasIcon name="walk" /><span>A little further.<br /><strong>A better walk.</strong></span>
      </div>
    </section>
    <PlannerControls
      :detour="detour"
      :percent="percent"
      :selection="selection"
      @selection="selection = $event"
      @detour="setDetour"
    />
    <MapView
      :key="cityId"
      :city="city"
      ref="mapView"
      :points="points"
      :current-location="currentLocation"
      :editable="!route && !busy"
      :route="route"
      :selection="selection"
      :bbox="bbox"
      :active="active"
      :hint="hint"
      :select="selectMapPoint"
      @report="report"
      @drag-start="startDrag"
      @change-route="changeRoute"
      @place="selectedPlace = $event"
    />
    <CalculateWalk
      :busy="busy"
      :status="status"
      :has-calculated="hasCalculated"
      :can-calculate="canCalculate"
      @find="findRoute"
    />
    <aside class="panel" aria-label="Plan a scenic walk">
      <div ref="panelContent" class="panel-content">
        <div v-if="!route" class="planner-intro">
          <div class="section-heading">
            <h2>Plan a walk</h2>
            <AtlasIcon name="walk" />
          </div>
          <p>Choose two places. Find a pleasant way between them.</p>
        </div>
        <RouteResults
          :route="route"
          :selection="selection"
          :selected-place="selectedPlace"
          @selection="selection = $event"
          @reset="reset"
          @place="inspectPlace"
        />

        <section
          class="suggestions"
          id="suggestions"
          v-if="!route"
          aria-labelledby="suggestions-title"
        >
          <div class="section-heading">
            <h2 id="suggestions-title">Try a city walk</h2>
            <AtlasIcon name="walk" />
          </div>
          <button
            v-for="(example, index) in orderedExamples.slice(0, 3)"
            :key="example.title"
            type="button"
            class="suggestion"
            :disabled="!city.available"
            :data-example="examples.indexOf(example)"
            @click="chooseExample(example)"
          >
            <span class="suggestion-number">{{ String(index + 1).padStart(2, '0') }}</span>
            <span
              ><strong>{{ example.title }}</strong
              ><small>{{ example.names.join(' → ') }}</small></span
            >
            <AtlasIcon name="arrow" />
          </button>
          <details v-if="examples.length > 3" class="extra-walks">
            <summary>
              {{ examples.length - 3 === 2 ? 'Two' : examples.length - 3 }} more city walks
            </summary>
            <button
              v-for="(example, index) in orderedExamples.slice(3)"
              :key="example.title"
              type="button"
              class="suggestion"
              :disabled="!city.available"
              :data-example="examples.indexOf(example)"
              @click="chooseExample(example)"
            >
              <span class="suggestion-number">{{ String(index + 4).padStart(2, '0') }}</span>
              <span
                ><strong>{{ example.title }}</strong
                ><small>{{ example.names.join(' → ') }}</small></span
              >
              <AtlasIcon name="arrow" />
            </button>
          </details>
        </section>

        <footer class="panel-footer">
          <span class="footer-city">{{ city.name.toUpperCase() }} / {{ city.localName }}</span>
          <p>{{ city.coverageLabel }} · Public paths · Stairs possible</p>
          <details>
            <summary>About this map</summary>
            <p>
              Scenic scores combine pedestrian streets, culture, greenery, squares, archaeology, and
              lower traffic exposure. They are estimates from mapped features, not live street
              conditions.
            </p>
            <p>
              Routes compare public walking paths between nearby junctions. Opening hours and access
              may change. The shortest route can also be the nicest.
            </p>
            <p>
              Map ©
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
                >OpenStreetMap contributors</a
              >
              · <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>.
              Search is submitted to Nominatim only when you press search.
              <a
                href="https://operations.osmfoundation.org/policies/nominatim/"
                target="_blank"
                rel="noreferrer"
                >Search policy</a
              >.
            </p>
          </details>
        </footer>
      </div>
    </aside>
  </main>
</template>
