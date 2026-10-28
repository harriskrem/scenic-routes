<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
defineProps<{
  detour: number;
  percent: number;
  busy: boolean;
  status: { message: string; error: boolean };
  hasRoute: boolean;
}>();
defineEmits<{ detour: [value: number]; find: [] }>();
</script>
<template>
  <section class="planner-controls" aria-label="Walking distance allowance" :aria-busy="busy">
    <div class="detour-heading">
      <label for="detour">Extra distance</label
      ><output id="detour-value" for="detour">{{
        percent === 0 ? 'No extra distance' : `Up to ${percent}% extra`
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
      @input="$emit('detour', Number(($event.target as HTMLInputElement).value))"
    />
    <div class="range-labels"><span>Direct</span><span>Twice as far</span></div>
    <p class="distance-note">An allowance for walking distance, not time at stops.</p>
    <button
      type="button"
      class="primary-button"
      id="find-route"
      :disabled="busy"
      @click="$emit('find')"
    >
      <span id="find-label">{{
        busy ? 'Finding a walk…' : hasRoute ? 'Recalculate walk' : 'Find a scenic walk'
      }}</span
      ><AtlasIcon name="arrow" />
    </button>
    <p id="status" class="status" :class="{ error: status.error }" role="status" aria-live="polite">
      {{ status.message }}
    </p>
  </section>
</template>
