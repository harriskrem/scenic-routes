# Scenic Routes · Athens, Luxembourg City, and Amsterdam

A local, mobile-first walking map for visitors who would rather take a pleasant route than simply the shortest one. Choose two places and an extra-distance allowance; compare the shortest and scenic walks, explore nearby places, and inspect the street-scoring heatmap.

## Run it

The app supports the existing central Athens area and the complete municipalities of Luxembourg City and Amsterdam. Routing datasets are prepared locally before use. If a city is marked unavailable, build its data with the commands below. On this machine, the Python environment is already installed. Build the Vue frontend once (or after frontend changes), then start the app from the project folder:

```sh
npm ci
npm run build
PYTHONPATH=backend .venv/bin/python -m uvicorn scenic.api:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000**. The same server serves the prerendered frontend from `dist/` and the API. Node is needed for development and builds; no Node server runs in production. Stop with Ctrl+C. Run one worker: the geocoding rate limit is shared across requests within that process.

### From a clean checkout

Prerequisites: **Python 3.12** with pip and venv, and **Node.js 22.12+ on the 22.x line or 24+ on the 24.x line** with npm (tested on Node 24.12.0). On macOS, `brew install python@3.12` supplies it if needed.

```sh
npm ci
npm run build
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock.txt
PYTHONPATH=backend .venv/bin/python -m scenic.build_graph --all
.venv/bin/python -m pytest -q
PYTHONPATH=backend .venv/bin/python -m uvicorn scenic.api:app --host 127.0.0.1 --port 8000
```

The first data build downloads each city’s walking network and mapped surroundings from OpenStreetMap through Overpass and may take several minutes per city. The `--all` command builds cities sequentially; use `--city luxembourg`, `--city amsterdam`, or `--city athens` to prepare one city. Running without either flag retains the original Athens default. If the public server is busy, wait and rerun the build. Completed downloads are reused. The server never downloads the graph at startup; a missing dataset produces an actionable message. Reload the page after preparing a previously missing city. Restart the server to activate a replacement for a city already loaded in memory.

`requirements.txt` contains direct dependencies; `requirements.lock.txt` pins the tested environment. Frontend versions are pinned in `package.json` and `package-lock.json`: Vue **3.5.44**, Vite **8.3.5**, and MapLibre **6.16.0**. MapLibre is bundled locally and loaded after the page mounts; it no longer depends on a CDN script.

### Frontend development

Keep the Python server above running on port 8000. In a second terminal:

```sh
npm run dev
```

Open **http://127.0.0.1:5173** for Vue hot updates. Vite proxies `/api` to port 8000; set `API_PROXY_TARGET` if the backend runs elsewhere. The development page mounts Vue in the browser. Use **`npm run build` and port 8000** to verify prerendering and production hydration. If the backend was started before the first build, restart it afterward. The API remains available when the frontend is not built; `/` returns a 503 with build instructions.

`npm run preview` serves the built frontend on port 4173 with the same API proxy. Built assets can also be served directly by FastAPI, preserving the single-origin launch.

### Vercel multi-service configuration

The root `vercel.json` defines two independently built services on one domain:

| Service | Source root | Public paths | Build |
| --- | --- | --- | --- |
| `app` | Repository root (`.`) | `/` and all non-API paths | `npm ci`, download heatmaps, then `npm run build`; serves `dist` |
| `backend` | `backend` | `/api/*` | Python 3.12, `scenic.api:app`; runs `python prepare_vercel.py` |

Keep the Vercel project's Root Directory at `./` and select **Services**. Build settings belong to each service in `vercel.json`. The API rewrite precedes the frontend catch-all, and Vercel preserves `/api` when forwarding to FastAPI, matching the existing endpoint paths. Unknown API paths remain backend 404s.

There are **no internal service bindings**. The frontend is prerendered at build time and makes its API requests in the visitor's browser using same-origin `/api/...` URLs. It has no server function calling the backend. Binding URLs only exist in server functions at runtime; do not expose one through a `VITE_` variable or replace the browser URLs with a private service address. The localhost proxy in `vite.config.ts` is only for ordinary Vite development/preview. See [Services routing](https://vercel.com/docs/services/routing) and [service bindings](https://vercel.com/docs/services/bindings).

`backend/prepare_vercel.py` copies the authoritative `shared/cities.json` into a generated backend-local catalog, so the function can import without access to the repository's parent directories. On Vercel it also downloads the pinned compact routing artifacts from private Blob storage to `backend/deployment-data`. `backend/pyproject.toml` lists the cloud dependencies; the existing requirements files retain the complete offline rebuild environment. The generated files, Vercel metadata, local datasets, archives, and credentials are excluded from Git and CLI uploads.

The private store `scenic-routes-ivty-blob` is connected to project `scenic-routes`. Keep its `BLOB` prefix and OIDC authentication. Both service builds inherit the connection's environment variables; no browser-visible token or internal service binding is needed. Enable Development as well as Preview and Production for uploads from a linked local checkout.

`shared/datasets.json` pins the release, private Blob paths, file sizes, SHA-256 hashes, and portable city manifests. The backend downloads only the three compressed routing files (about 31 MiB), verifies each checksum, and bundles them with the function. Requests do not download datasets. The app build downloads and verifies the heatmaps (about 54 MiB) into ignored `frontend/public/datasets/<release>/`; Vite publishes those as public static files. `/api/niceness.geojson?city=...` redirects to the corresponding static overlay, avoiding large function responses. Private routing files remain private; the street overlays are intentionally public website assets.

To publish a new dataset release after rebuilding and preparing all three local runtime files:

```sh
.venv/bin/python backend/export_datasets.py
vercel link --project scenic-routes
vercel env pull .env.local
node --env-file=.env.local scripts/datasets.mjs upload
```

The export stages only active routing files and heatmaps under ignored `backend/data/deploy/<release>/`. It excludes raw inputs, GraphML fallbacks, archives, and search caches. Uploads use immutable release paths and refuse overwrites. Commit the updated descriptor with the code after verifying the upload; older release paths support deployment rollback. Keep local GraphML/raw files for rebuilding and fallback. Deployment mode validates the pinned source signature without requiring those large source files.

To test the services together without creating a cloud project or logging in, install frontend and Python dependencies as described above, activate the Python environment, and run:

```sh
source .venv/bin/activate
npx vercel dev --local
```

The service routing and build-time dataset provisioning are configured; **a full cloud deployment still needs these checks**:

- **Search and address lookup:** The current SQLite cache is written under `SCENIC_DATA_DIR`, and the shared request pacing exists only inside one Python process. A Vercel deployment needs a shared cache/limiter or a suitable hosted geocoding service. Merely relocating SQLite to temporary storage does not preserve the cache or coordinate multiple instances.
- **Bundle and memory:** Measure the actual Linux deployment bundle with its Python dependencies and data against the project's limits. Test cold starts and the two-city engine cache under load. The cloud configuration excludes OSMnx, raw rebuild inputs, and GraphML fallbacks; compact loading uses less memory, but the routing graph still occupies memory after decompression.

No cloud deployment is created by these preparation commands. Set `SITE_URL=https://scenic-routes-rose.vercel.app` for the production frontend when deploying to the existing project's domain.

### Prerendering and SEO

`npm run build` type-checks the app, builds browser assets, renders the initial Vue page at build time, and writes the resulting HTML to `dist/index.html`. The temporary server bundle is removed afterward. The heading, introductory copy, five suggested walks, attribution, and explanatory content are in the initial HTML without JavaScript. The browser hydrates that same content; MapLibre starts only after mounting. Custom route results are calculated on demand and are not prerendered.

The initial HTML includes a descriptive title, description, and social-sharing metadata. When a public domain is chosen, build with its origin:

```sh
SITE_URL=https://your-domain.example npm run build
```

Replace the example with the actual domain. This adds a canonical URL, `og:url`, and a one-page `sitemap.xml`; `robots.txt` references the sitemap and excludes `/api/`. With no `SITE_URL`, the build omits canonical/URL tags and the sitemap instead of inventing a production domain. Only root-path hosting is supported. Unknown paths return 404, not the app shell. Rebuild whenever public content changes. No public deployment or search-engine indexing is part of this local migration.

### Phone testing

The page adapts to phone widths. To open it on a physical phone on your trusted Wi-Fi, start with `--host 0.0.0.0` instead, then open `http://YOUR_MAC_LAN_IP:8000` on the phone. The default above is localhost-only. No deployment or authentication is included.

## Use it

- Select **Athens**, **Luxembourg City**, or **Amsterdam** from the header. Switching clears the old walk and street scores while preserving your route preference and distance allowance. Unavailable datasets are labeled explicitly.
- On the first visit, the browser asks for location access. The app selects a supported city and shows your current location as a blue dot without filling either endpoint. When the location is inside the selected city, the map centers on it once unless you have already moved the map or chosen a route point. It detects again on later visits when permission remains granted. **Find my city** retries detection; a manual city choice or a walk you start planning takes precedence over a delayed location result.
- The GPS crosshair beside **From** sets A to your current location and keeps B as entered. The map moves to A; choose your destination and press **Calculate walk**. If your current location is outside the selected city, choose a starting point there or change the city. Editing A, dragging A, resetting, or changing cities cancels a pending GPS result; edits to B are preserved.
- Location denial, failure, or an unsupported area keeps the remembered city, or Athens. Only the selected city and whether access was requested are stored in browser storage. Automatic GPS coordinates are matched against coverage in your browser and are not persisted or sent to a geocoding service. If you explicitly use GPS as A, its coordinates are sent to this app’s routing API when you calculate the walk; the field retains “Current location.” Deployed location detection requires HTTPS; localhost works for development. Plain HTTP on a phone over a LAN supports manual city selection.
- Select A and B on the map, drag either marker, or submit a place search. After calculation, map taps and pin dragging are locked; press **Change route** on the map to edit them while keeping the current endpoints. Focusing a search field chooses which endpoint the next map click sets.
- Map clicks and completed pin drags immediately select the exact coordinates, then send that manually selected point through this app to Nominatim for the nearest mapped address. Coordinates and address results are cached on this server. The field shows coordinates while loading and keeps them if lookup fails or finds no address. Address labels can describe a nearby building or street; they never move your selected point or delay route calculation. The automatic blue location dot does not trigger address lookup.
- Type a place or address in **From** or **To**, then press **Enter** or the search button. Searches only run on submission, with loading, empty, and error feedback beside the field. Use **↑/↓** to highlight a result and **Enter** to select it, or use Tab, click, or touch. **Escape** dismisses results without clearing your query. Selecting a result fills its address and centers the map; calculation still waits for **Calculate walk**.
- The slider allows **1.0×–2.0× the shortest distance**, default **1.3×**. Choose **Scenic** or **Shortest**, then press **Calculate walk**. Endpoint edits, dragging, swaps, examples, and slider changes wait for calculation; previous paths and places clear until you calculate again. The Scenic allowance expands above the map and keeps its value when you switch to Shortest.
- Vermilion is scenic; dashed grey is shortest. A shared path may cover the grey line. Sometimes the shortest walk is also the best scenic candidate.
- The route panel shows distance, estimated time, nearby places, and known stairs/gate/opening-hours warnings. Numbered, tappable map markers match the nearby list. Selecting a place from the list reveals it on the map. Switching between calculated routes updates the highlighted path and its places instantly without another request. Places are informational, not required stops.
- **Street scores** shows the heatmap. Click a colored street to inspect its score; turn the layer off to select endpoints there.
- Purple dotted lines show gaps between chosen points and nearby graph junctions. These links are **not validated walking paths** and are excluded from route distance/time. A point more than 200 m from the connected walking network is rejected.

Internet is needed for map tiles, fonts, and uncached place searches. Route calculations use the local dataset. This is route planning, not live turn-by-turn navigation; stops, hill effort, closures, and current access are not included.

## Where the data comes from

The routing data comes from **OpenStreetMap**, a community-maintained map database. Normal online builds use OSMnx to download two sets of information for the selected city through the **Overpass API**:

- **The walking network:** streets, pedestrian roads, footpaths, stairs, and the points where they connect.
- **The surroundings:** parks, museums, galleries, monuments, archaeological sites, squares, and major roads used to estimate traffic exposure.

The data build excludes paths marked as private, prohibited, or requiring admission where those restrictions are mapped. It also removes paths inside mapped restricted areas. New builds retain disconnected public components so outer neighborhoods are not silently discarded. A route between disconnected components returns a clear error. These filters depend on the completeness of OpenStreetMap; they do not establish whether a gate is open right now.

The initial validated build contained **29,067 junctions and 90,250 directed path segments**. A two-way path can have one segment for each direction, so this is not a count of distinct streets. Counts and routes may change with later OpenStreetMap snapshots.

Raw downloads and the processed network are cached separately for each city. Luxembourg City and Amsterdam use cached OSM municipal boundaries for endpoint validation and automatic city selection. Downloads cover the boundary’s rectangular envelope to keep public-server queries compact and retain connections through neighboring municipalities. Route calculations reuse prepared data without contacting Overpass. **OpenFreeMap** supplies the visible basemap, while **Nominatim** finds coordinates for submitted place names; neither calculates the walking routes. No paid APIs or API keys are used. Prepared raw caches may also come from [Geofabrik’s regional OpenStreetMap extracts](https://download.geofabrik.de/); a `source.json` beside those raw files records their origin. The local new-city datasets were prepared this way when public query servers were unavailable. The standard build uses Overpass when raw caches are absent.

### How scenic routes are chosen

Each path segment receives a **scenic score from 0 to 1** based on its street type and surroundings. Pedestrian streets, greenery, cultural places, squares, and archaeology increase the score; exposure to major-road traffic reduces it. The score is an estimate from mapped features, not a measured beauty rating or a live assessment of street conditions.

The app first calculates the shortest route, then generates alternatives using several strengths of scenic preference. It discards candidates exceeding your distance allowance and chooses the remaining route with the highest **length-weighted mean scenic score**: longer segments contribute proportionally more to the average. The shortest route remains a fallback and may itself be the best scenic candidate. See [DECISIONS.md](DECISIONS.md) for the weights, thresholds, and limitations.

## How walking time is estimated

Walking time is **calculated from route distance**, not measured from real journeys. The model assumes a constant speed of **4.8 km/h**, equivalent to **80 metres per minute**:

```text
Estimated walking time in minutes = route distance in metres / 80
```

Route distance is the sum of the selected path segments' geometry lengths, calculated in a coordinate system measured in metres. It follows the paths' bends rather than measuring a straight line between the start and destination. The backend returns an unrounded time estimate; the interface rounds it to whole minutes.

For example, the initial validated Thiseio → Acropolis Museum walk produced:

| Route | Distance | Calculation | Displayed time |
| --- | ---: | ---: | ---: |
| Shortest | 1,492 m | 1,492 / 80 = 18.65 min | 19 min |
| Scenic | 1,654 m | 1,654 / 80 = 20.68 min | 21 min |

The displayed **“+2 min”** is the rounded difference between the unrounded time estimates at the same assumed walking speed. Example distances above are rounded from that dataset; later data builds can produce different routes.

Time estimates exclude **hill and stair effort, traffic-light waits, crowds, stops, and current closures**. They also exclude the gaps between your selected points and the nearby walking junctions: the dotted connectors show those gaps but are not verified walking paths. This matters especially around hills and attractions with restricted access. The distance allowance also applies only to the route between snapped junctions, not to extra time spent sightseeing.

The walking-speed assumption lives in [backend/scenic/config.py](backend/scenic/config.py) as `WALK_METRES_PER_MINUTE`; route totals are calculated in [backend/scenic/routing.py](backend/scenic/routing.py). For consistent backend terminology, see [backend/context.md](backend/context.md).

## Build plan and architecture

```mermaid
flowchart LR
  O[OpenStreetMap / Overpass] --> R[Cached raw graph and features]
  R --> A[Public-access filtering]
  A --> S[Metric street scoring]
  S --> G[Scored GraphML + heatmap]
  G --> F[FastAPI / NetworkX routing]
  F --> U[Prerendered Vue interface + MapLibre]
  N[Nominatim] --> C[Rate-limited search + disk cache]
  C --> U
```

The implementation sequence is data and scores → routing and tests → API and map → real Athens validation. See `DECISIONS.md` for scoring weights, tuning, validation results, and limitations.

Each build automatically selects an appropriate metric UTM projection. Athens’s legacy graph uses EPSG:32634. Scoring and routing use the selected graph’s projection, including conversion of nearby places back to longitude/latitude. Feature queries use Shapely spatial indexes. Routes use positive edge costs `length × (1 − beta × niceness)` across a fixed beta sweep, keep candidates within the cap, then choose the highest length-weighted mean score. A single directed topology stores the selected parallel edge and cost for every beta, avoiding eleven complete network copies. Routing engines load on demand into a two-city LRU cache. Each engine caches up to 128 endpoint-pair candidate sets independently of the distance allowance, and 512 final results. Changing the allowance reuses the candidate search; switching between the displayed scenic and shortest routes only updates map styling and nearby places, without uploading unchanged route geometry again. Beta zero supplies the shortest path and a fallback at every cap. This is a candidate-search heuristic, not an exact solution to constrained scenic optimization.

## API

Interactive API documentation: **http://127.0.0.1:8000/docs**.

| Endpoint | Result |
| --- | --- |
| `GET /api/cities` | Names, map settings, exact coverage geometry, suggested walks, and dataset availability |
| `GET /api/health?city=amsterdam` | City, `status` (`ready` or `data_missing`), `bbox`, dataset timestamp |
| `GET /api/route?from=37.9767,23.7206&to=37.9685,23.7286&detour=1.3` | `fastest`, `scenic`, `snapped`, `detour`, `same_route`, `distance_ratio` |
| `GET /api/niceness.geojson?city=luxembourg` | Simplified scored streets, gzip when supported |
| `GET /api/search?q=Acropolis%20Museum` | Up to five results inside the selected city’s coverage |
| `GET /api/reverse?city=athens&lat=37.975&lon=23.73` | `result`: a nearest address (`name`, `label`, original `[longitude, latitude]`) or `null` when no address is found |

Health, route, search, reverse lookup, and heatmap endpoints accept `city=athens`, `city=luxembourg`, or `city=amsterdam`. Omitting it continues to select Athens. Unknown city IDs return **404**; unavailable city datasets return **503** without disabling other cities. Reverse lookup rejects invalid or out-of-coverage coordinates with **422**, and provider failures return **502**. Each request chooses its city independently.

Each route contains `geometry` (GeoJSON LineString), `length_m`, `duration_min`, `mean_niceness`, `features`, `streets`, `warnings`, and ordered, deduplicated `pois` (`id`, `name`, `type`, `coordinates`). API input pairs are **latitude,longitude**; GeoJSON and POI coordinates are **longitude,latitude**. Time assumes 4.8 km/h. The compatibility name `fastest` means shortest distance at that constant walking speed.

Invalid coordinates, points outside coverage, excessive snap distance, identical snapped nodes, invalid detours, or disconnected routes return **422** with readable `detail`. Missing data returns **503**. An unavailable search provider returns **502**. Local development CORS permits localhost/127.0.0.1 on port 5173; the normal same-origin setup needs no CORS configuration.

## Configuration and cache

Set environment variables consistently for the build and server:

| Variable | Default |
| --- | --- |
| `SCENIC_BBOX` | `23.68,37.94,23.78,38.01` (Athens only; west,south,east,north) |
| `SCENIC_DATA_DIR` | `backend/data` |
| `SCENIC_OVERPASS_URL` | OSMnx's default Overpass endpoint |
| `SCENIC_NOMINATIM_URL` | `https://nominatim.openstreetmap.org/search` |
| `SCENIC_NOMINATIM_REVERSE_URL` | `/reverse` alongside the configured search URL; set explicitly if your provider uses another path |

The shared catalog in `shared/cities.json` defines cities, search countries/languages, initial map settings, municipal lookup queries, and suggested walks. `SCENIC_BBOX` remains an Athens-only override; it does not redefine another city. `backend/data/` is ignored by Git. New artifacts live under `backend/data/<city>/`, with an atomic manifest published after unique graph and heatmap files are complete. The original root Athens manifest and raw cache remain readable. Raw files are keyed by city and coverage; scored builds include the city definition, boundary, projection, and scoring/build source in their fingerprint. A current second build performs no downloads or scoring. `--rescore` recomputes from raw cache. `--refresh` recreates raw files, while retaining OSMnx's HTTP response cache. For a genuinely new OSM snapshot, archive or remove the relevant raw cache and HTTP cache first, then rebuild. Search results persist in SQLite; remove that cache to refresh place names.

### Compact runtime datasets

New builds also write a versioned `.routing-v1.jsonl.gz` sidecar beside the scored GraphML. It retains all junctions and directed path segments, full-precision geometry, scores, street names, nearby places, and warnings needed by routing. Unused build attributes are omitted. The server reads records incrementally instead of constructing a large XML document in memory. No Python objects are unpickled.

Prepare sidecars for existing datasets without downloading or rescoring:

```sh
PYTHONPATH=backend .venv/bin/python -m scenic.runtime --all
# Or: --city amsterdam
```

Restart a running server without auto-reload to use the new loader. Runtime artifacts are written atomically and checked against the source GraphML's size and modification time. Missing, stale, or unreadable sidecars fall back to GraphML; regeneration is an offline operation, never part of a route request. Keep GraphML available for this fallback and future preparation.

Measured active files on 10 November 2026 (MiB):

| City | Scored GraphML | Routing sidecar | Optional street heatmap |
| --- | ---: | ---: | ---: |
| Athens | 78.1 | 6.5 | 11.9 |
| Luxembourg City | 33.7 | 3.4 | 5.3 |
| Amsterdam | 234.2 | 21.0 | 36.8 |

The data folder previously occupied approximately 1.8 GiB, including raw downloads and superseded builds. On 10 November 2026, 14 unused files (934.7 MiB of superseded scored graphs, heatmaps, and an older Amsterdam raw cache) were moved into a verified 91.6 MiB compressed archive under `backend/data-archives/2026-11-10-unused-datasets/`, saving approximately 843 MiB. The archive directory is excluded from Git and contains a checksum inventory and `RESTORE.txt` instructions. Each archived file was verified before its loose original was removed. All 25 protected files—including active manifests, GraphML fallbacks, heatmaps, runtime sidecars, boundary caches, and current raw rebuild inputs—were checksum-verified unchanged. Keep these current inputs available for offline rescoring and fallback. Heatmaps remain opt-in whole-city GeoJSON downloads and are separate from route selection.

## Verification

```sh
npm run lint
npm test
npm run build
.venv/bin/python -m pytest -q
PYTHONPATH=backend .venv/bin/python -m scenic.validate_city --all
```

Biome 2.6.3 checks frontend TypeScript, Vue components, HTML, CSS, build scripts, and configuration. `npm run lint` runs Biome (failing on warnings as well as errors) followed by a Prettier formatting check. `npm run lint:fix` applies safe Biome fixes and then formats with Prettier. `npm run format` formats frontend code, build scripts, and configuration; `npm run format:check` only checks. `.prettierrc.json` is the formatting source of truth (2 spaces, single quotes, semicolons, and a 100-column target). Biome’s formatter stays disabled. VS Code/Cursor workspace settings select the Prettier extension for frontend formatting on save; the extension must be installed in the editor. Vue template support is experimental, so `vue-tsc` remains part of the build. Local CSS suppressions document intentional hidden/reduced-motion rules and MapLibre styling overrides.

Frontend tests cover request cancellation, stale responses, explicit calculation and route selection, invalid endpoints, and map component lifecycle. Browser tests use the built app with the cached Athens dataset and external map tiles:

```sh
# Start the built app on port 8000 first.
npx playwright install chromium
npm run test:e2e
# Alternatively, use an installed Google Chrome:
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

Use `TEST_BASE_URL` for a different server address. Browser checks cover JavaScript-disabled content, hydration, all five Athens example walks, automatic city selection, remembered-city fallback, city switching, mobile map clicks and dragging, keyboard search, route controls, heatmap, warnings, places, and error recovery. Search UI tests use controlled responses rather than repeatedly querying Nominatim. The Python suite tests the real search adapter's caching and rate limiter. Browser verification screenshots are saved under `/tmp/scenic-routes-*.png`; existing documentation images remain unchanged.

Backend tests cover scenic limits, parallel-edge selection, score bounds, public-access filtering, traffic alignment, POI deduplication, GraphML round-trips, API errors, and search caching/rate limiting. Five real-data tests run when a dataset is present and skip otherwise. Real-data checks also cover the new cities when their datasets are available, including outer neighborhoods and Weesp. `scenic.validate_city --city amsterdam` (or `--all`) records loading time, process peak memory, route timings, street names, places, warnings, endpoint gaps, and geometries under `backend/data/<city>/validation.json` and `validation.geojson`. The original `scenic.validate_athens` command remains supported. On this machine, the validated Amsterdam municipality dataset has 103,976 junctions and 273,518 directed segments. With the compact runtime artifact, a cold router load measured 4.4 seconds and 979 MiB of process peak memory, compared with 13.7 seconds and 3,294 MiB using GraphML on the same machine. Sampled uncached routes calculated in 7–24 ms; changing only the distance allowance took 0.5–1.3 ms. These are local in-process measurements, not end-to-end latency guarantees. First calculations after loading or cache eviction still take longer than subsequent calculations. Full JSON responses matched GraphML for 64 combinations of example/outer-neighborhood walks and distance allowances across all three cities.

## Data and service etiquette

All route data comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL; retain attribution and applicable share-alike requirements if redistributing derived data. Map tiles come from [OpenFreeMap](https://openfreemap.org/).

Place search and map-address lookup follow the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/): explicit user submissions or map-point selections only, **no autocomplete**, identifying User-Agent, coverage validation, persistent caching, and one shared limiter spacing forward and reverse requests at least 1.05 seconds apart across the one server process. No requests run during pin movement, only after a drag finishes. Do not submit personal or confidential information. This localhost prototype is not a public geocoding service; reassess provider policy, traffic, identification, and rate limiting before deploying it publicly.
