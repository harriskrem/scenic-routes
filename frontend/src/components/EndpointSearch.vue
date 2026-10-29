<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
import { nextTick, ref, watch } from 'vue';
import type { Endpoint, SearchPlace } from '../types';
const props = defineProps<{
  index: Endpoint;
  value: string;
  results: SearchPlace[];
  visible: boolean;
  busy: boolean;
  locationBusy?: boolean;
  addressBusy?: boolean;
  addressMessage?: string;
  message?: string;
  error?: boolean;
}>();
const emit = defineEmits<{
  edit: [value: string];
  focus: [];
  dismiss: [];
  search: [];
  select: [place: SearchPlace];
  locate: [];
}>();
const name = props.index === 0 ? 'from' : 'to';
const highlighted = ref(-1);
watch(
  () => [props.value, props.results, props.visible],
  () => {
    highlighted.value = -1;
  },
);
function choose(place: SearchPlace) {
  highlighted.value = -1;
  emit('select', place);
}
async function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    highlighted.value = -1;
    emit('dismiss');
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const place = props.visible ? props.results[highlighted.value] : undefined;
    if (place) choose(place);
    else if (!props.busy) emit('search');
  } else if (
    props.visible &&
    props.results.length &&
    ['ArrowDown', 'ArrowUp'].includes(event.key)
  ) {
    event.preventDefault();
    const count = props.results.length;
    highlighted.value =
      highlighted.value < 0
        ? event.key === 'ArrowDown'
          ? 0
          : count - 1
        : (highlighted.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
    await nextTick();
    document
      .getElementById(`${name}-option-${highlighted.value}`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }
}
</script>
<template>
  <form
    class="endpoint-form"
    :id="`${name}-form`"
    autocomplete="off"
    @submit.prevent="emit('search')"
  >
    <label class="point-badge" :class="{ destination: index === 1 }" :for="`${name}-input`">{{
      index === 0 ? 'A' : 'B'
    }}</label>
    <div class="input-wrap">
      <label class="field-label" :for="`${name}-input`">{{
        index === 0 ? (locationBusy ? 'From · Locating…' : 'From') : 'To'
      }}</label>
      <input
        :id="`${name}-input`"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        :aria-expanded="visible && results.length > 0"
        :aria-activedescendant="
          visible && highlighted >= 0 ? `${name}-option-${highlighted}` : undefined
        "
        :aria-describedby="`${name}-feedback`"
        :aria-busy="busy || addressBusy || undefined"
        :aria-invalid="error || undefined"
        :value="value"
        :title="value"
        :placeholder="index === 0 ? 'Place or point on the map' : 'Your destination'"
        :aria-controls="`${name}-results`"
        @input="emit('edit', ($event.target as HTMLInputElement).value)"
        @focus="emit('focus')"
        @keydown="onKeydown"
      />
    </div>
    <div class="endpoint-actions">
      <button
        v-if="index === 0"
        id="from-location"
        type="button"
        class="search-button start-location-button"
        :disabled="locationBusy"
        :aria-busy="Boolean(locationBusy)"
        aria-label="Use my current location as starting point"
        title="Use my current location as starting point"
        @click="emit('locate')"
      >
        <span class="start-location-face"><AtlasIcon name="locate" /></span>
      </button>
      <button
        type="submit"
        class="search-button"
        :disabled="busy"
        :aria-label="index === 0 ? 'Search starting place' : 'Search destination'"
      >
        <AtlasIcon name="search" />
      </button>
    </div>
  </form>
  <p
    :id="`${name}-feedback`"
    class="endpoint-feedback"
    :class="{ error }"
    role="status"
    aria-live="polite"
    :hidden="!message && !addressMessage"
  >
    {{ message || addressMessage }}
  </p>
  <div
    class="search-results"
    :id="`${name}-results`"
    role="listbox"
    :aria-label="index === 0 ? 'Starting place results' : 'Destination results'"
    :hidden="!visible || !results.length"
  >
    <div
      v-for="(place, position) in results"
      :key="`${place.coordinates}-${position}`"
      role="presentation"
    >
      <button
        type="button"
        role="option"
        :id="`${name}-option-${position}`"
        :aria-selected="highlighted === position"
        @focus="highlighted = position"
        @click="choose(place)"
      >
        <strong>{{ place.name }}</strong
        ><small>{{ place.label }}</small>
      </button>
    </div>
  </div>
</template>
