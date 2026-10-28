# Scenic Routes: Street Atlas

Selected by the user on 2026-10-28 from three desktop/mobile visual studies.

## Visual reference

`docs/design-options/03-street-atlas.png` is the approved direction. Preserve `01-borderwork.png`, `02-city-stickers.png`, and `prompts.json` as future theme references. They are visual studies, not implemented alternate themes.

## Composition

A full-width masthead and A/B itinerary bar frame a large map. At desktop widths the route ledger sits on the right. On narrow screens the itinerary, route preferences, map, calculation action and status, and route ledger follow in one document flow. This keeps Calculate/Recalculate directly below the map so endpoints can be reviewed before submitting. On desktop the preference bar spans above the map and ledger. The compact route comparison and warning disclosures lead directly into nearby places.

## Visual system

- Cool chalk surfaces and dark blue-gray ink, defined with semantic OKLCH CSS variables.
- Vermilion identifies the scenic route, endpoint markers, and the complete outline of the scenic comparison row.
- Signal yellow identifies the directional brand mark and route warnings.
- Square corners, no decorative shadows, 2px outer frame and 1px internal rules.
- Barlow Condensed for the wordmark and headings; DM Sans for controls and body copy. Tabular numerals for route data.
- A coherent local SVG pictogram set in `AtlasIcon.vue`: solid geometric arrows, walking person, tree, layers, place, stairs, search, and fit controls.

## Behavior and accessibility

Keep real MapLibre geography, route data, explicit-submit search, endpoint dragging, heatmap, and the full 0–100% extra-distance allowance. Distinguish routes using solid versus dashed lines as well as color. Maintain visible keyboard focus, associated labels, native range input, touch targets, live statuses, and readable warning disclosures. No live navigation, intermediate arrival times, or unimplemented menu items from the generated mock.

## States

Initial: place fields, map selection guidance, allowance, and five example walks. Results: comparison, route limitations, warnings, controls, and nearby places. Search: results, no matches, loading, and provider errors. Route: busy, invalid or unavailable route, same-route result, and reset. Map: loading/failure and heatmap enabled states.

## Explicit planning and places

Choose Scenic or Shortest before pressing Calculate walk. Scenic is the default, with a 30% allowance in a compact expandable distance control; Shortest hides that control without losing its value. Endpoint changes, dragging, swapping, example selection, and allowance changes clear previous results and wait for explicit calculation. The action is disabled until both endpoints are valid and while a request is running.

After calculation, both comparison rows are selectable. Switching routes is instant, emphasizes the selected map path, and updates traits, warnings, and nearby places without a request or page jump. All returned places have numbered, keyboard-accessible map buttons matching the list; the list initially shows eight. Selecting a place highlights its marker and list row and opens details. Selecting a place beyond the list preview expands it. Mobile list selection reveals the map. Places are informational, not required stops. Previous markers and popups clear with edits, route switches, or reset.

Once a route is calculated, map taps and pin dragging cannot change its endpoints. A touch-friendly “Change route” button on the map explicitly unlocks editing while preserving A/B and route preferences. Map navigation, place inspection, street scores, and route comparison remain available while locked. Map endpoint editing is also disabled during calculation.

## Compact phones

At viewport widths up to 389px, prioritize the iPhone 13 mini's portrait layout: 4px outside gutters, 10px section padding, a 48px masthead, 50px endpoint rows, and 48px route comparison rows. Keep search input text at 16px and the map's existing height. Map controls have smaller visible faces inside 44px touch targets; numbered places and endpoint pins retain generous hit areas. Calculate stays below the map. Wider viewports keep their existing layout.

On mobile layouts (below 960px), place markers appear as 10px dots below map zoom 16.5 and reveal their list numbers at zoom 16.5 or higher. The route-fit view stays below this threshold; inspecting a place zooms in enough to reveal numbers. Dot mode preserves 44px hit areas, accessible place names, selected-place highlighting, and A/B labels. Desktop markers remain numbered at every zoom level.
