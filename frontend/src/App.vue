<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import AtlasIcon from './components/AtlasIcon.vue';
import LocationToast from './components/LocationToast.vue';
import PlannerControls from './components/PlannerControls.vue';
import CalculateWalk from './components/CalculateWalk.vue';
import MapView from './components/MapView.vue';
import EndpointSearch from './components/EndpointSearch.vue';
import RouteResults from './components/RouteResults.vue';
import { usePlanner } from './usePlanner';
import { useTheme } from './useTheme';
import type { Endpoint, Example, Place, SearchPlace } from './types';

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
const { theme, setTheme } = useTheme();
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
const plannerPanel = ref<HTMLElement>();
const cityPicker = ref<HTMLDetailsElement>();
async function editWalk() {
  changeRoute();
  await nextTick();
  document.querySelector<HTMLInputElement>('#from-input')?.focus();
}
async function resetWalk() {
  reset();
  await nextTick();
  document.querySelector<HTMLInputElement>('#from-input')?.focus();
}
async function chooseSuggestedWalk(example: Example) {
  chooseExample(example);
  await nextTick();
  document.querySelector<HTMLElement>('#find-route')?.focus({ preventScroll: true });
}
function selectCity(event: Event) {
  setCity((event.target as HTMLSelectElement).value);
  if (cityPicker.value) cityPicker.value.open = false;
}
function findCity() {
  if (cityPicker.value) cityPicker.value.open = false;
  void locate(false);
}
const selectedPlace = ref<Place['id'] | null>(null);
watch(
  route,
  (next) => {
    if (!next) {
      selectedPlace.value = null;
      return;
    }
    plannerPanel.value?.scrollTo({ top: 0 });
    document.querySelector<HTMLElement>('#route-results h2')?.focus({ preventScroll: true });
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
      <details ref="cityPicker" class="city-picker">
        <summary :title="city.name">{{ city.name }}</summary>
        <div class="city-controls">
          <label class="city-label" for="city-select"
            >City
            <select id="city-select" :value="cityId" @change="selectCity">
              <option v-for="item in cities" :key="item.id" :value="item.id">
                {{ item.name }}{{ item.available === false ? ' (data unavailable)' : '' }}
              </option>
            </select>
          </label>
          <button type="button" class="location-button" :disabled="locationBusy" @click="findCity">
            <AtlasIcon name="locate" /><span>{{
              locationBusy ? 'Locating…' : 'Find my city'
            }}</span>
          </button>
        </div>
      </details>
    </header>
    <LocationToast :message="locationMessage" :busy="locationBusy" />
    <div class="workspace" :class="{ 'showing-results': route }">
      <aside ref="plannerPanel" class="panel" :aria-label="route ? 'Your walk' : 'Plan a walk'">
        <div class="panel-content">
          <div v-if="!route" class="planner-intro"><h2>Plan a walk</h2></div>
          <section v-if="!route" class="itinerary" aria-label="Start and destination">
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
          </section>
          <PlannerControls
            v-if="!route"
            :detour="detour"
            :percent="percent"
            :selection="selection"
            @selection="selection = $event"
            @detour="setDetour"
          />
          <CalculateWalk
            v-if="!route"
            :busy="busy"
            :status="status"
            :has-calculated="hasCalculated"
            :can-calculate="canCalculate"
            @find="findRoute"
          />
          <section v-if="route" class="walk-summary" aria-label="Walk endpoints">
            <div>
              <span class="summary-letter">A</span><span>{{ labels[0] }}</span>
            </div>
            <div>
              <span class="summary-letter">B</span><span>{{ labels[1] }}</span>
            </div>
            <button id="change-route" type="button" class="text-button" @click="editWalk">
              Edit walk
            </button>
          </section>
          <RouteResults
            v-if="route"
            :route="route"
            :selection="selection"
            :selected-place="selectedPlace"
            @selection="selection = $event"
            @reset="resetWalk"
            @place="inspectPlace"
          />

          <p
            v-if="route"
            id="status"
            class="status results-status"
            :class="{
              error: status.error,
              'sr-only': status.message.startsWith('Your walk is ready.'),
            }"
            role="status"
          >
            {{ status.message }}
          </p>
          <details
            class="suggestions"
            id="suggestions"
            v-if="!route && !points.some(Boolean)"
            aria-labelledby="suggestions-title"
          >
            <summary id="suggestions-title">Try a city walk</summary>
            <button
              v-for="(example, index) in orderedExamples.slice(0, 3)"
              :key="example.title"
              type="button"
              class="suggestion"
              :disabled="!city.available"
              :data-example="examples.indexOf(example)"
              @click="chooseSuggestedWalk(example)"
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
                @click="chooseSuggestedWalk(example)"
              >
                <span class="suggestion-number">{{ String(index + 4).padStart(2, '0') }}</span>
                <span
                  ><strong>{{ example.title }}</strong
                  ><small>{{ example.names.join(' → ') }}</small></span
                >
                <AtlasIcon name="arrow" />
              </button>
            </details>
          </details>
        </div>
      </aside>
      <MapView
        :key="cityId"
        :city="city"
        :theme="theme"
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
        @place="selectedPlace = $event"
      />
    </div>
    <footer class="panel-footer">
      <label class="theme-picker" for="theme-select">
        Theme
        <select
          id="theme-select"
          :value="theme"
          @change="setTheme(($event.target as HTMLSelectElement).value)"
        >
          <option value="city-stickers">City Stickers · Pink</option>
          <option value="street-atlas">Street Atlas</option>
        </select>
      </label>
      <span class="footer-city">{{ city.coverageLabel }}</span>
      <details>
        <summary>About this map</summary>
        <p>
          Scenic scores combine pedestrian streets, culture, greenery, squares, archaeology, and
          lower traffic exposure. They are estimates from mapped features, not live street
          conditions.
        </p>
        <p>
          Routes compare public walking paths between nearby junctions. Opening hours and access may
          change. The shortest route can also be the nicest.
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
  </main>
</template>
