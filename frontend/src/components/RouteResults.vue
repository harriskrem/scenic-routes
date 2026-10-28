<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
import { computed, ref, watch } from 'vue';
import type { Place, Route } from '../types';
const props = defineProps<{ route: Route | null; pending?: boolean }>();
const emit = defineEmits<{ reset: []; place: [place: Place] }>();
const all = ref(false);
watch(
  () => props.route,
  () => {
    all.value = false;
  },
);
const distance = (metres: number) =>
  metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres)} m`;
const benefit = computed(() => {
  if (!props.route) return '';
  const extra = Math.max(0, props.route.scenic.duration_min - props.route.fastest.duration_min);
  return props.route.same_route
    ? 'The direct way is our best match within this allowance.'
    : `${extra < 1 ? 'Less than 1 extra minute' : `+${Math.round(extra)} min`} for a nicer walk.`;
});
const traits = computed(() => {
  if (!props.route) return [];
  const features = props.route.scenic.features;
  return [
    features.street > 0.65 && 'Pedestrian-friendly',
    features.green > 0.15 && 'Patches of green',
    features.archaeology > 0.12 && 'Ancient Athens',
    features.culture > 0.15 && 'Culture along the way',
    features.quiet > 0.8 && 'Away from main roads',
  ]
    .filter(Boolean)
    .slice(0, 3);
});
const warnings = computed(() => [
  ...new Set([...(props.route?.scenic.warnings ?? []), ...(props.route?.fastest.warnings ?? [])]),
]);
const places = computed(() => props.route?.scenic.pois.slice(0, all.value ? undefined : 8) ?? []);
</script>
<template>
  <section
    :id="route ? 'route-results' : undefined"
    class="route-results"
    aria-label="Your walking routes"
    :aria-busy="pending"
  >
    <template v-if="route">
      <div class="section-heading">
        <h2>{{ pending ? 'Updating walk…' : 'Your walk' }}</h2>
        <button type="button" class="text-button" id="clear-route" @click="emit('reset')">
          Reset
        </button>
      </div>
      <div class="comparison" :class="{ pending }">
        <div class="route-option scenic-option">
          <span class="route-label"><AtlasIcon name="tree" />Scenic</span
          ><strong id="scenic-time">{{ Math.round(route.scenic.duration_min) }} min</strong
          ><span id="scenic-distance">{{ distance(route.scenic.length_m) }}</span>
        </div>
        <div class="route-option">
          <span class="route-label"><AtlasIcon name="walk" />Shortest</span
          ><strong id="fast-time">{{ Math.round(route.fastest.duration_min) }} min</strong
          ><span id="fast-distance">{{ distance(route.fastest.length_m) }}</span>
        </div>
      </div>
      <p class="route-benefit" id="route-benefit">{{ benefit }}</p>
      <div class="route-traits" id="route-traits">
        <span v-for="trait in traits" :key="String(trait)">{{ trait }}</span>
      </div>
      <p class="time-note">
        Walking time at an easy pace, without stops. Hills and stairs can add time.
      </p>
      <details
        class="snap-note"
        id="snap-note"
        :hidden="Math.max(route.snapped.from.distance_m, route.snapped.to.distance_m) < 15"
      >
        <summary>Check access at the endpoints</summary>
        <p>
          Routes start and end at nearby walking junctions ({{
            Math.round(route.snapped.from.distance_m)
          }}
          m from A, {{ Math.round(route.snapped.to.distance_m) }} m from B). Dotted links show the
          gap; check the access on the ground. These gaps are not included in distance or time.
        </p>
      </details>
      <details class="walk-warnings" id="walk-warnings" :hidden="!warnings.length">
        <summary><AtlasIcon name="stairs" /><span>Before you set off</span></summary>
        <ul id="warning-list">
          <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
        </ul>
      </details>
    </template>
    <slot name="controls" />
    <template v-if="route">
      <div class="places-header">
        <h3>Nearby places</h3>
        <span id="places-count">{{ route.scenic.pois.length }} nearby</span>
      </div>
      <p class="places-intro">Places near your path. Tap one to take a look.</p>
      <ol class="places-list" id="places-list">
        <li v-if="!places.length" class="empty-places">
          No named places mapped close to this path. Enjoy the streets themselves.
        </li>
        <li v-for="place in places" :key="place.id">
          <button type="button" :disabled="pending" @click="emit('place', place)">
            <AtlasIcon :name="/park|garden|tree/.test(place.type) ? 'tree' : 'place'" /><span
              ><strong>{{ place.name }}</strong
              ><small>{{ place.type.replaceAll('_', ' ') }}</small></span
            ><AtlasIcon class="place-arrow" name="arrow" />
          </button>
        </li>
      </ol>
      <button
        type="button"
        class="text-button show-more"
        id="show-more"
        :hidden="all || route.scenic.pois.length <= 8"
        @click="all = true"
      >
        Show all {{ route.scenic.pois.length }} places
      </button>
    </template>
  </section>
</template>
