<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import AtlasIcon from './components/AtlasIcon.vue';
import PlannerControls from './components/PlannerControls.vue';
import CalculateWalk from './components/CalculateWalk.vue';
import MapView from './components/MapView.vue';
import EndpointSearch from './components/EndpointSearch.vue';
import RouteResults from './components/RouteResults.vue';
import { usePlanner } from './usePlanner';
import { examples } from './examples';
import type { Endpoint, Place, SearchPlace } from './types';

const {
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
} = usePlanner();
const mapView = ref<InstanceType<typeof MapView>>();
const panelContent = ref<HTMLElement>();
const selectedPlace = ref<Place['id'] | null>(null);
watch(
  route,
  (next) => {
    if (!next) return;
    panelContent.value?.scrollTo({ top: 0 });
    if (window.matchMedia('(max-width: 959px)').matches && window.scrollY > 180) {
      mapView.value?.reveal();
    }
  },
  { flush: 'post' },
);
onMounted(loadHealth);
function inspectPlace(place: Place) {
  if (window.matchMedia('(max-width: 959px)').matches) mapView.value?.reveal();
  mapView.value?.showPlace(place);
}
function choosePlace(index: Endpoint, place: SearchPlace) {
  if (setPoint(index, place.coordinates, place.name)) mapView.value?.flyTo(place.coordinates);
}
</script>

<template>
  <main class="app">
    <header class="brand">
      <a href="/" class="brand-link" aria-label="Scenic Routes home"
        ><span class="brand-mark"><AtlasIcon name="arrow" /></span>
        <h1>Scenic Routes</h1></a
      >
      <p class="brand-city">ATHENS<br />ON FOOT</p>
      <span class="coverage">Central Athens <span aria-hidden="true">↗</span></span>
    </header>
    <section class="itinerary" aria-label="Start and destination">
      <div class="endpoint-cell">
        <EndpointSearch
          :index="0"
          :value="labels[0]"
          v-bind="searches[0]"
          @edit="edit(0, $event)"
          @focus="active = 0"
          @dismiss="clearSearch(0)"
          @search="search(0)"
          @select="choosePlace(0, $event)"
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
      ref="mapView"
      :points="points"
      :editable="!route && !busy"
      :route="route"
      :selection="selection"
      :bbox="bbox"
      :active="active"
      :hint="hint"
      :select="setPoint"
      @report="report"
      @drag-start="invalidateRoute"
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
            type="button"
            class="suggestion"
            data-example="0"
            @click="chooseExample(examples[0])"
          >
            <span class="suggestion-number">01</span
            ><span
              ><strong>Around the ancient city</strong
              ><small>Thiseio → Acropolis Museum</small></span
            ><AtlasIcon name="arrow" />
          </button>
          <button
            type="button"
            class="suggestion"
            data-example="1"
            @click="chooseExample(examples[1])"
          >
            <span class="suggestion-number">02</span
            ><span
              ><strong>A green pause in the city</strong
              ><small>Syntagma → Panathenaic Stadium</small></span
            ><AtlasIcon name="arrow" />
          </button>
          <button
            type="button"
            class="suggestion"
            data-example="3"
            @click="chooseExample(examples[3])"
          >
            <span class="suggestion-number">03</span
            ><span
              ><strong>From the square to the city’s west</strong
              ><small>Syntagma → Gazi / Technopolis</small></span
            ><AtlasIcon name="arrow" />
          </button>
          <details class="extra-walks">
            <summary>Two more city walks</summary>
            <button
              type="button"
              class="suggestion"
              data-example="2"
              @click="chooseExample(examples[2])"
            >
              <span class="suggestion-number">04</span
              ><span
                ><strong>Into the old city</strong><small>Omonia → Acropolis Museum</small></span
              ><AtlasIcon name="arrow" />
            </button>
            <button
              type="button"
              class="suggestion"
              data-example="4"
              @click="chooseExample(examples[4])"
            >
              <span class="suggestion-number">05</span
              ><span
                ><strong>Down to the old market</strong
                ><small>Kolonaki Square → Monastiraki</small></span
              ><AtlasIcon name="arrow" />
            </button>
          </details>
        </section>

        <footer class="panel-footer">
          <span class="footer-city">ATHENS / ΑΘΗΝΑ</span>
          <p>Central Athens · Public paths · Stairs possible</p>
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
