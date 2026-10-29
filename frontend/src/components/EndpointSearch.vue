<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
import type { Endpoint, SearchPlace } from '../types';
const props = defineProps<{
  index: Endpoint;
  value: string;
  results: SearchPlace[];
  visible: boolean;
  busy: boolean;
  locationBusy?: boolean;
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
