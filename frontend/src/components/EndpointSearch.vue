<script setup lang="ts">
import type { Endpoint, SearchPlace } from '../types';
const props = defineProps<{
  index: Endpoint;
  value: string;
  results: SearchPlace[];
  visible: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{
  edit: [value: string];
  focus: [];
  dismiss: [];
  search: [];
  select: [place: SearchPlace];
}>();
const name = props.index === 0 ? 'from' : 'to';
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
        index === 0 ? 'START YOUR WALK' : 'WHERE TO?'
      }}</label>
      <input
        :id="`${name}-input`"
        type="search"
        :value="value"
        :placeholder="index === 0 ? 'Place or point on the map' : 'Your destination'"
        minlength="3"
        maxlength="120"
        :aria-controls="`${name}-results`"
        @input="emit('edit', ($event.target as HTMLInputElement).value)"
        @focus="emit('focus')"
        @keydown.esc.prevent="emit('dismiss')"
      />
    </div>
    <button
      type="submit"
      class="search-button"
      :disabled="busy"
      :aria-label="index === 0 ? 'Search starting place' : 'Search destination'"
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </svg>
    </button>
  </form>
  <ul
    class="search-results"
    :id="`${name}-results`"
    :aria-label="index === 0 ? 'Starting place results' : 'Destination results'"
    :hidden="!visible"
  >
    <li v-if="!results.length" class="no-results">
      No places found in this area. Try another name or select the map.
    </li>
    <li v-for="(place, position) in results" :key="`${place.coordinates}-${position}`">
      <button type="button" @click="emit('select', place)">
        <strong>{{ place.name }}</strong
        ><small>{{ place.label }}</small>
      </button>
    </li>
  </ul>
</template>
