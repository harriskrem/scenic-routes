<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import type { Bbox, Coordinates, Endpoint, Place, Points, Route } from '../types';
import type { MapSnapshot, WalkingMap } from '../walkingMap';

const props = defineProps<{
  points: Points;
  route: Route | null;
  bbox: Bbox;
  active: Endpoint;
  hint: string;
  select: (index: Endpoint, point: Coordinates) => boolean;
}>();
const emit = defineEmits<{ report: [message: string, error?: boolean]; dragStart: [] }>();
const container = ref<HTMLElement>();
const failure = ref(false);
const ready = ref(false);
const heatmap = ref(false);
const heatmapBusy = ref(false);
let map: WalkingMap | undefined;
let disposed = false;
const snapshot = (): MapSnapshot => ({
  points: [...props.points],
  route: props.route,
  bbox: props.bbox,
  active: props.active,
});

onMounted(async () => {
  try {
    const { createWalkingMap } = await import('../walkingMap');
    if (disposed || !container.value) return;
    map = createWalkingMap(container.value, snapshot(), {
      select: props.select,
      dragStart: () => emit('dragStart'),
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
  () => [props.points[0], props.points[1], props.route, props.bbox, props.active],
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
  showPlace: (place: Place) => map?.showPlace(place),
  flyTo: (point: Coordinates) => map?.flyTo(point),
});
</script>

<template>
  <section
    class="map-region"
    aria-label="Interactive walking map of Athens"
    :data-map-ready="ready"
  >
    <div id="map" ref="container"></div>
    <div class="map-heading">
      <span class="location-dot"></span> ATHENS, ON FOOT
      <span class="map-heading-rule"></span> ΑΘΗΝΑ
    </div>
    <div class="map-tools">
      <button
        type="button"
        id="heatmap-toggle"
        class="map-button"
        :aria-pressed="heatmap"
        :disabled="heatmapBusy"
        @click="toggleHeatmap"
      >
        <span class="heatmap-icon" aria-hidden="true">≋</span> Street scores
      </button>
      <button
        type="button"
        id="fit-map"
        class="map-button square-button"
        aria-label="Fit walk or Athens area"
        title="Fit walk or Athens area"
        @click="map?.fit()"
      >
        ⌖
      </button>
    </div>
    <div id="map-hint" class="map-hint" :hidden="Boolean(route)">{{ hint }}</div>
    <div class="map-legend" id="map-legend">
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
