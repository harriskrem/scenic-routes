<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import type {
  City,
  Bbox,
  Coordinates,
  Endpoint,
  Place,
  Points,
  Route,
  RouteSelection,
} from '../types';
import type { MapSnapshot, WalkingMap } from '../walkingMap';
import { DEFAULT_THEME, type Theme } from '../useTheme';

const props = defineProps<{
  city?: City;
  theme?: Theme;
  points: Points;
  currentLocation?: Coordinates | null;
  editable: boolean;
  route: Route | null;
  selection: RouteSelection;
  bbox: Bbox;
  active: Endpoint;
  hint: string;
  select: (index: Endpoint, point: Coordinates) => boolean;
}>();
const emit = defineEmits<{
  report: [message: string, error?: boolean];
  dragStart: [index: Endpoint];
  place: [id: Place['id'] | null];
}>();
const container = ref<HTMLElement>();
const failure = ref(false);
const ready = ref(false);
const heatmap = ref(false);
const heatmapBusy = ref(false);
let map: WalkingMap | undefined;
let disposed = false;
const snapshot = (): MapSnapshot => ({
  theme: props.theme ?? DEFAULT_THEME,
  cityId: props.city?.id ?? 'athens',
  center: props.city?.center,
  zoom: props.city?.zoom,
  points: [...props.points],
  currentLocation: props.currentLocation,
  editable: props.editable,
  route: props.route,
  selection: props.selection,
  bbox: props.bbox,
  active: props.active,
});

onMounted(async () => {
  try {
    const { createWalkingMap } = await import('../walkingMap');
    if (disposed || !container.value) return;
    map = createWalkingMap(container.value, snapshot(), {
      select: props.select,
      dragStart: (index) => emit('dragStart', index),
      place: (id) => emit('place', id),
      ready: () => {
        ready.value = true;
      },
      failure: (value) => {
        failure.value = value;
      },
      report: (message, error) => emit('report', message, error),
    });
  } catch {
    if (disposed) return;
    failure.value = true;
    emit(
      'report',
      'The map could not start. Check your connection and try a browser with WebGL support.',
      true,
    );
  }
});
watch(
  () => [
    props.points[0],
    props.points[1],
    props.currentLocation,
    props.route,
    props.selection,
    props.bbox,
    props.active,
    props.editable,
    props.theme,
  ],
  () => map?.update(snapshot()),
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  disposed = true;
  map?.destroy();
});
async function toggleHeatmap() {
  if (!map || !ready.value) {
    emit('report', 'The map is still loading. Try again in a moment.');
    return;
  }
  if (heatmapBusy.value) return;
  heatmapBusy.value = true;
  try {
    const visible = await map.toggleHeatmap();
    if (!disposed) heatmap.value = visible;
  } finally {
    if (!disposed) heatmapBusy.value = false;
  }
}
defineExpose({
  reveal: () => container.value?.parentElement?.scrollIntoView({ block: 'start' }),
  showPlace: (place: Place) => map?.showPlace(place),
  flyTo: (point: Coordinates) => map?.flyTo(point),
});
</script>

<template>
  <section
    class="map-region"
    :aria-label="`Interactive walking map of ${city?.name ?? 'Athens'}`"
    :data-map-ready="ready"
  >
    <div id="map" ref="container"></div>
    <div class="map-tools">
      <details class="map-layers">
        <summary class="map-button"><AtlasIcon name="layers" /> Layers</summary>
        <button
          type="button"
          id="heatmap-toggle"
          class="map-button"
          :aria-pressed="heatmap"
          :disabled="heatmapBusy"
          @click="toggleHeatmap"
        >
          <AtlasIcon name="layers" /> <span>Street scores</span>
        </button>
      </details>
      <button
        type="button"
        id="fit-map"
        class="map-button square-button"
        :aria-label="`Fit walk or ${city?.name ?? 'Athens'} area`"
        :title="`Fit walk or ${city?.name ?? 'Athens'} area`"
        @click="map?.fit()"
      >
        <AtlasIcon name="fit" />
      </button>
    </div>
    <div id="map-hint" class="map-hint" :hidden="Boolean(route) || points.every(Boolean)">
      {{ hint }}
    </div>
    <div v-if="route" class="map-legend" id="map-legend">
      <span><i class="scenic-line"></i>Scenic</span><span><i class="fast-line"></i>Shortest</span>
    </div>
    <div class="heatmap-legend" id="heatmap-legend" :hidden="!heatmap">
      <span>Less scenic</span><i></i><span>More scenic</span>
    </div>
    <div class="map-failure" id="map-failure" role="alert" :hidden="!failure">
      Couldn’t load the map. Check your internet connection and WebGL support, then reload this
      page.
    </div>
    <noscript
      ><div class="map-failure">
        Enable JavaScript to explore the map and plan a walk. Read about the suggested walks below.
      </div></noscript
    >
  </section>
</template>
