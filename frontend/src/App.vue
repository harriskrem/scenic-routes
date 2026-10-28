<script setup lang="ts">
import { onMounted, ref } from 'vue';
import MapView from './components/MapView.vue';
import EndpointSearch from './components/EndpointSearch.vue';
import RouteResults from './components/RouteResults.vue';
import { usePlanner } from './usePlanner';
import { examples } from './examples';
import type { Endpoint, SearchPlace } from './types';

const {
  points,
  labels,
  active,
  bbox,
  route,
  detour,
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
  swap,
  chooseExample,
  loadHealth,
} = usePlanner();
const mapView = ref<InstanceType<typeof MapView>>();
onMounted(loadHealth);
function choosePlace(index: Endpoint, place: SearchPlace) {
  if (setPoint(index, place.coordinates, place.name)) mapView.value?.flyTo(place.coordinates);
}
</script>

<template>
  <main class="app">
    <MapView
      ref="mapView"
      :points="points"
      :route="route"
      :bbox="bbox"
      :active="active"
      :hint="hint"
      :select="setPoint"
      @report="report"
      @drag-start="invalidateRoute"
    />
    <aside class="panel" aria-label="Plan a scenic walk">
      <header class="brand">
        <svg class="brand-mark" viewBox="0 0 42 48" fill="none" aria-hidden="true">
          <path
            d="M7 40V24C7 14 13 7 21 7s14 7 14 17v16M15 40V24c0-6 2-9 6-9s6 3 6 9v16M4 40h34"
            stroke="currentColor"
            stroke-width="2.4"
          />
          <path d="M21 4V1M5 11 2 8M37 11l3-3" stroke="currentColor" stroke-width="2" />
        </svg>
        <div>
          <a href="/" class="brand-name">Scenic Routes<span class="brand-period">.</span></a>
          <p>A LITTLE LONGER. A LOT MORE ATHENS.</p>
        </div>
        <span class="edition">01<br /><small>ATH</small></span>
      </header>

      <div class="panel-content">
        <section class="planner" aria-labelledby="planner-heading" :aria-busy="busy">
          <div class="eyebrow">THE WALK IS PART OF THE DAY</div>
          <h1 id="planner-heading">Take the nicer way.</h1>
          <p class="intro">Quiet streets, a patch of green, something worth stopping for.</p>
          <div class="endpoint-fields">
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
            <div class="endpoint-divider">
              <span></span
              ><button
                type="button"
                id="swap"
                aria-label="Swap start and destination"
                title="Swap start and destination"
                @click="swap"
              >
                ⇅
              </button>
            </div>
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
          <div class="detour-heading">
            <label for="detour">Room to wander</label
            ><output id="detour-value" for="detour">{{
              percent === 0 ? 'No extra distance' : `${percent}% extra`
            }}</output>
          </div>
          <input
            id="detour"
            type="range"
            min="1"
            max="2"
            step="0.05"
            :value="detour"
            :aria-valuetext="`Up to ${percent} percent extra distance`"
            @input="setDetour(Number(($event.target as HTMLInputElement).value))"
          />
          <div class="range-labels"><span>Direct</span><span>Up to twice as far</span></div>
          <p class="distance-note">A limit on extra distance, not extra time spent exploring.</p>
          <button
            type="button"
            class="primary-button"
            id="find-route"
            :disabled="busy"
            @click="findRoute"
          >
            <span id="find-label">{{ busy ? 'Finding a nicer way…' : 'Find my scenic walk' }}</span
            ><span aria-hidden="true">↗</span>
          </button>
          <p
            id="status"
            class="status"
            :class="{ error: status.error }"
            role="status"
            aria-live="polite"
          >
            {{ status.message }}
          </p>
        </section>
        <RouteResults
          v-if="route"
          :route="route"
          @reset="reset"
          @place="mapView?.showPlace($event)"
        />
        <section
          class="suggestions"
          id="suggestions"
          v-if="!route"
          aria-labelledby="suggestions-title"
        >
          <div class="section-heading">
            <h2 id="suggestions-title">A good place to start</h2>
            <span class="small-arrow" aria-hidden="true">↙</span>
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
            ><span aria-hidden="true">↗</span>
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
            ><span aria-hidden="true">↗</span>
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
            ><span aria-hidden="true">↗</span>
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
              ><span aria-hidden="true">↗</span>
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
              ><span aria-hidden="true">↗</span>
            </button>
          </details>
        </section>
        <footer class="panel-footer">
          <span>Made for wandering.</span>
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
