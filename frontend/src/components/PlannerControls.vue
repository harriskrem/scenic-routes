<script setup lang="ts">
import AtlasIcon from './AtlasIcon.vue';
import type { RouteSelection } from '../types';
defineProps<{
  detour: number;
  percent: number;
  selection: RouteSelection;
}>();
defineEmits<{ detour: [value: number]; selection: [value: RouteSelection] }>();
</script>
<template>
  <section class="planner-controls" aria-label="Route preferences">
    <details class="walk-settings">
      <summary>{{ selection === 'scenic' ? 'Scenic walk' : 'Shortest walk' }}</summary>
      <fieldset class="route-preference">
        <legend>Choose your walk</legend>
        <div class="preference-options">
          <label :class="{ selected: selection === 'scenic' }">
            <input
              type="radio"
              name="route-preference"
              value="scenic"
              :checked="selection === 'scenic'"
              @change="$emit('selection', 'scenic')"
            />
            <AtlasIcon name="tree" /> Scenic
          </label>
          <label :class="{ selected: selection === 'fastest' }">
            <input
              type="radio"
              name="route-preference"
              value="fastest"
              :checked="selection === 'fastest'"
              @change="$emit('selection', 'fastest')"
            />
            <AtlasIcon name="walk" /> Shortest
          </label>
        </div>
      </fieldset>
    </details>
    <details v-show="selection === 'scenic'" class="distance-settings">
      <summary>
        Extra distance <span>{{ percent === 0 ? 'None' : `Up to ${percent}%` }}</span>
      </summary>
      <div class="distance-settings-content">
        <div class="detour-heading">
          <label for="detour">Distance allowance</label>
          <output id="detour-value" for="detour">{{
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
      </div>
    </details>
  </section>
</template>
