# Scenic Routes · Athens

A local, mobile-first walking map for visitors who would rather take a pleasant route than simply the shortest one. Choose two places and an extra-distance allowance; compare the shortest and scenic walks, explore nearby places, and inspect the street-scoring heatmap.

## Run it

On this machine, the virtual environment and Athens dataset have already been built. From the project folder:

```sh
PYTHONPATH=backend .venv/bin/python -m uvicorn scenic.api:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000**. The same server serves the frontend and API; there is no frontend build step. Stop with Ctrl+C. Run one worker: the geocoding rate limit is shared across requests within that process.

### From a clean checkout

Prerequisite: **Python 3.12** (the tested version), with pip and venv. On macOS, `brew install python@3.12` supplies it if needed.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock.txt
PYTHONPATH=backend .venv/bin/python -m scenic.build_graph
.venv/bin/python -m pytest -q
PYTHONPATH=backend .venv/bin/python -m uvicorn scenic.api:app --host 127.0.0.1 --port 8000
```

The first data build downloads central Athens from OpenStreetMap through Overpass and may take several minutes. If the public server is busy, wait and rerun the build. Completed downloads are reused. The server never downloads the graph at startup; a missing dataset produces an actionable message. Restart the server after rebuilding data.

`requirements.txt` contains direct dependencies; `requirements.lock.txt` pins the tested environment. MapLibre is pinned to **5.6.1** in the HTML.

### Phone testing

The page adapts to phone widths. To open it on a physical phone on your trusted Wi-Fi, start with `--host 0.0.0.0` instead, then open `http://YOUR_MAC_LAN_IP:8000` on the phone. The default above is localhost-only. No deployment or authentication is included.

## Use it

- Select A and B on the map, drag either marker, or submit a place search. Focusing a search field chooses which endpoint the next map click sets.
- The slider allows **1.0×–2.0× the shortest distance**, default **1.3×**. Routes recalculate automatically after selecting both endpoints or changing the slider.
- Olive is scenic; dashed grey is shortest. A shared path may cover the grey line. Sometimes the shortest walk is also the best scenic candidate.
- The route panel shows distance, estimated time, nearby places, and known stairs/gate/opening-hours warnings. Selecting a place opens it on the map.
- **Street scores** shows the heatmap. Click a colored street to inspect its score; turn the layer off to select endpoints there.
- Rust-colored dotted lines show gaps between chosen points and nearby graph junctions. These links are **not validated walking paths** and are excluded from route distance/time. A point more than 200 m from the connected walking network is rejected.

Internet is needed for map tiles, MapLibre/fonts, and uncached place searches. Route calculations use the local dataset. This is route planning, not live turn-by-turn navigation; stops, hill effort, closures, and current access are not included.

## Build plan and architecture

```mermaid
flowchart LR
  O[OpenStreetMap / Overpass] --> R[Cached raw graph and features]
  R --> A[Public-access filtering]
  A --> S[Metric street scoring]
  S --> G[Scored GraphML + heatmap]
  G --> F[FastAPI / NetworkX routing]
  F --> U[Mobile-first MapLibre interface]
  N[Nominatim] --> C[Rate-limited search + disk cache]
  C --> U
```

The implementation sequence is data and scores → routing and tests → API and map → real Athens validation. See `DECISIONS.md` for scoring weights, tuning, validation results, and limitations.

The graph is projected to EPSG:32634. Feature queries use Shapely spatial indexes. Routes use positive edge costs `length × (1 − beta × niceness)` across a fixed beta sweep, keep candidates within the cap, then choose the highest length-weighted mean score. Beta zero supplies the shortest path and a fallback at every cap. This is a candidate-search heuristic, not an exact solution to constrained scenic optimization.

## API

Interactive API documentation: **http://127.0.0.1:8000/docs**.

| Endpoint | Result |
| --- | --- |
| `GET /api/health` | `status` (`ready` or `data_missing`), `bbox`, dataset timestamp |
| `GET /api/route?from=37.9767,23.7206&to=37.9685,23.7286&detour=1.3` | `fastest`, `scenic`, `snapped`, `detour`, `same_route`, `distance_ratio` |
| `GET /api/niceness.geojson` | Simplified scored streets, gzip when supported |
| `GET /api/search?q=Acropolis%20Museum` | Up to five bounded Athens search results |

Each route contains `geometry` (GeoJSON LineString), `length_m`, `duration_min`, `mean_niceness`, `features`, `streets`, `warnings`, and ordered, deduplicated `pois` (`id`, `name`, `type`, `coordinates`). API input pairs are **latitude,longitude**; GeoJSON and POI coordinates are **longitude,latitude**. Time assumes 4.8 km/h. The compatibility name `fastest` means shortest distance at that constant walking speed.

Invalid coordinates, points outside coverage, excessive snap distance, identical snapped nodes, invalid detours, or disconnected routes return **422** with readable `detail`. Missing data returns **503**. An unavailable search provider returns **502**. Local development CORS permits localhost/127.0.0.1 on port 5173; the normal same-origin setup needs no CORS configuration.

## Configuration and cache

Set environment variables consistently for the build and server:

| Variable | Default |
| --- | --- |
| `SCENIC_BBOX` | `23.68,37.94,23.78,38.01` (west,south,east,north) |
| `SCENIC_DATA_DIR` | `backend/data` |
| `SCENIC_OVERPASS_URL` | OSMnx's default Overpass endpoint |
| `SCENIC_NOMINATIM_URL` | `https://nominatim.openstreetmap.org/search` |

The CRS is appropriate for Athens; a bounding box elsewhere requires revisiting projection and city-specific validation. `backend/data/` is ignored by Git. Raw files are keyed by bounding box; the scored build is keyed by bounding box and scoring/build source. A current second build performs no downloads or scoring. `--rescore` recomputes from raw cache. `--refresh` recreates raw files, while retaining OSMnx's HTTP response cache. For a genuinely new OSM snapshot, archive or remove the relevant raw cache and HTTP cache first, then rebuild. Search results persist in SQLite; remove that cache to refresh place names.

## Verification

```sh
.venv/bin/python -m pytest -q
PYTHONPATH=backend .venv/bin/python -m scenic.validate_athens
```

Tests cover scenic limits, parallel-edge selection, score bounds, public-access filtering, traffic alignment, POI deduplication, GraphML round-trips, API errors, and search caching/rate limiting. Five real-data tests run when a dataset is present and skip otherwise. The validation command records timings, street names, places, warnings, and geometries in `backend/data/validation.json` and `validation.geojson` for inspection.

## Data and service etiquette

All route data comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL; retain attribution and applicable share-alike requirements if redistributing derived data. Map tiles come from [OpenFreeMap](https://openfreemap.org/).

Place search follows the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/): explicit user submissions only, **no autocomplete**, identifying User-Agent, bounded searches, persistent caching, and at least 1.05 seconds between requests across the one server process. Do not send personal or confidential information in search. This localhost prototype is not a public geocoding service; reassess provider policy, traffic, identification, and rate limiting before deploying it publicly.
