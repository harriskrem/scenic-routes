<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue';
import AtlasIcon from './AtlasIcon.vue';

const props = defineProps<{ message: string; busy: boolean }>();
const visible = ref(false);
const hovered = ref(false);
const focused = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

function clearTimer() {
  clearTimeout(timer);
}
function scheduleDismissal() {
  clearTimer();
  if (visible.value && !props.busy && !hovered.value && !focused.value) {
    timer = setTimeout(() => (visible.value = false), 8000);
  }
}
function dismiss() {
  clearTimer();
  visible.value = false;
  hovered.value = false;
  focused.value = false;
}
watch(
  () => [props.message, props.busy],
  () => {
    if (!visible.value) {
      hovered.value = false;
      focused.value = false;
    }
    visible.value = Boolean(props.message);
    scheduleDismissal();
  },
  { immediate: true },
);
watch([hovered, focused], scheduleDismissal);
onScopeDispose(clearTimer);
</script>

<template>
  <div class="location-toast-region">
    <Transition name="location-toast" appear>
      <section
        v-if="visible"
        class="location-toast"
        aria-label="City location"
        @mouseenter="hovered = true"
        @mouseleave="hovered = false"
        @focusin="focused = true"
        @focusout="focused = false"
      >
        <span class="location-toast-icon" :class="{ 'is-locating': busy }" aria-hidden="true">
          <AtlasIcon name="locate" />
        </span>
        <p class="location-status" role="status" aria-atomic="true">{{ message }}</p>
        <button
          type="button"
          class="location-toast-dismiss"
          aria-label="Dismiss location notification"
          @click="dismiss"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </section>
    </Transition>
  </div>
</template>
