<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
defineProps<{
  busy: boolean;
  status: { message: string; error: boolean };
  hasCalculated: boolean;
  canCalculate: boolean;
}>();
defineEmits<{ find: [] }>();
</script>
<template>
  <section class="calculate-action" aria-label="Calculate walk" :aria-busy="busy">
    <button
      type="button"
      class="primary-button"
      id="find-route"
      :disabled="!canCalculate"
      @click="$emit('find')"
    >
      <span id="find-label">{{
        busy ? 'Calculating…' : hasCalculated ? 'Recalculate walk' : 'Calculate walk'
      }}</span
      ><AtlasIcon name="arrow" />
    </button>
    <p id="status" class="status" :class="{ error: status.error }" role="status" aria-live="polite">
      {{ status.message }}
    </p>
  </section>
</template>
