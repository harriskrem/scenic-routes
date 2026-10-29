<script setup lang="ts">
defineProps<{
  name:
    | 'arrow'
    | 'swap'
    | 'search'
    | 'tree'
    | 'walk'
    | 'layers'
    | 'place'
    | 'stairs'
    | 'fit'
    | 'locate';
}>();
const paths = {
  locate:
    'M10 1h4v3a8 8 0 0 1 6 6h3v4h-3a8 8 0 0 1-6 6v3h-4v-3a8 8 0 0 1-6-6H1v-4h3a8 8 0 0 1 6-6zm2 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10m0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6',
  arrow: 'M3 10h12l-5-5 3-3 10 10-10 10-3-3 5-5H3z',
  swap: 'M2 7l6-6v4h13v4H8v4zm20 10-6 6v-4H3v-4h13v-4z',
  search:
    'M10 2a8 8 0 1 0 4.9 14.3L21 22l2-2-6.1-5.9A8 8 0 0 0 10 2m0 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10',
  tree: 'M12 1 5 9h3l-5 6h4l-4 5h7v3h4v-3h7l-4-5h4l-5-6h3z',
  walk: 'M14 1a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M10 7l-5 4 2 2 3-2-1 5-5 6 3 2 5-7 2 2v5h3v-7l-4-4 1-3 2 3h5v-3h-4l-3-4z',
  layers: 'm12 1 11 6-11 6L1 7zm-9 10 9 5 9-5 2 2-11 6-11-6zm0 6 9 5 9-5 2 2-11 6-11-6z',
  place: 'M12 1 1 6v3h22V6zM3 11h3v8H3zm5 0h3v8H8zm5 0h3v8h-3zm5 0h3v8h-3zM1 21h22v3H1z',
  stairs: 'M1 18h5v-5h5V8h5V3h7v4h-3v5h-5v5h-5v5H1z',
  fit: 'M2 2h7v3H5v4H2zm13 0h7v7h-3V5h-4zM2 15h3v4h4v3H2zm17 0h3v7h-7v-3h4zM9 9h6v6H9z',
};
</script>
<template>
  <svg class="atlas-icon" viewBox="0 0 24 25" aria-hidden="true" focusable="false">
    <path :d="paths[name]" fill-rule="evenodd" />
  </svg>
</template>
