# Scenic Routes: Street Atlas

Selected by the user on 2026-10-28 from three desktop/mobile visual studies.

## Visual reference

`docs/design-options/03-street-atlas.png` is the approved direction. Preserve `01-borderwork.png`, `02-city-stickers.png`, and `prompts.json` as future theme references. They are visual studies, not implemented alternate themes.

## Composition

A full-width masthead and A/B itinerary bar frame a large map. At desktop widths the route ledger sits on the right. On narrow screens the itinerary, map, and route ledger follow in one document flow. The route comparison precedes adjustment controls and nearby places once results exist.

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
