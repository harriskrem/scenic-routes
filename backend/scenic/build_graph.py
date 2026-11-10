"""Download once, filter public access, score, and publish a cached routing dataset."""

import argparse
import hashlib
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import networkx as nx
import osmnx as ox
import pandas as pd
from osmnx._errors import InsufficientResponseError
from shapely import transform
from pyproj import Transformer
from shapely.geometry import box, mapping, shape

from . import scoring
from .config import DATA_DIR, RAW_KEY, USER_AGENT
from .cities import CITIES, city_config, coverage_geometry, data_directory
from .scoring import feature_indexes, is_restricted, score_edge, text
from .runtime import save_runtime

LOG = logging.getLogger(__name__)
TAGS = {
    "tourism": ["museum", "gallery", "attraction", "artwork", "viewpoint"],
    "amenity": ["theatre", "arts_centre"], "historic": True,
    "leisure": ["park", "garden"], "landuse": ["grass", "forest"],
    "natural": ["wood", "tree_row", "tree"], "place": "square",
    "highway": ["pedestrian", "primary", "secondary", "trunk", "motorway", "primary_link", "secondary_link"],
    "fee": "yes", "access": ["private", "no", "customers", "permit", "military"],
}
KEEP_TAGS = {"name", "name:en", "highway", "area", "tourism", "amenity", "historic", "leisure", "landuse",
             "natural", "place", "access", "foot", "fee", "opening_hours", "barrier", "lanes", "maxspeed"}


def fingerprint(city_id, coverage, crs):
    digest = hashlib.sha256(json.dumps([city_config(city_id), mapping(coverage), str(crs)], sort_keys=True).encode())
    for module in (Path(__file__), Path(scoring.__file__)):
        digest.update(module.read_bytes())
    return digest.hexdigest()[:16]


def load_coverage(city_id, refresh=False):
    city = city_config(city_id)
    if not city["boundaryQuery"]:
        return coverage_geometry(city_id)
    query_key = hashlib.sha256(json.dumps([city["boundaryQuery"], city.get("boundaryByOsmId", False)], sort_keys=True).encode()).hexdigest()[:12]
    path = data_directory(city_id) / f"boundary-{query_key}.json"
    if path.exists() and not refresh:
        return shape(json.loads(path.read_text()))
    configure_osmnx()
    # Offline, developer-initiated boundary lookups are cached and paced too.
    time.sleep(1.05)
    frame = ox.geocode_to_gdf(city["boundaryQuery"], by_osmid=city.get("boundaryByOsmId", False))
    geometry = frame.geometry.iloc[0]
    if geometry.geom_type not in {"Polygon", "MultiPolygon"} or not geometry.is_valid:
        raise RuntimeError(f"No valid municipal boundary found for {city['name']}")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(mapping(geometry)))
    temporary.replace(path)
    return geometry


def configure_osmnx():
    ox.settings.use_cache = True
    ox.settings.cache_folder = DATA_DIR / "overpass-cache"
    ox.settings.http_user_agent = USER_AGENT
    ox.settings.requests_timeout = 240
    ox.settings.log_console = True
    if os.getenv("SCENIC_OVERPASS_URL"):
        ox.settings.overpass_url = os.environ["SCENIC_OVERPASS_URL"]
    extra = ["name:en", "access", "foot", "fee", "opening_hours", "barrier", "lanes", "maxspeed"]
    ox.settings.useful_tags_way = list(set(ox.settings.useful_tags_way + extra))
    ox.settings.useful_tags_node = list(set(ox.settings.useful_tags_node + extra))


def load_raw(city_id, coverage, refresh=False):
    # Download the envelope, but validate endpoints against the exact boundary.
    # This keeps Overpass queries short and retains paths connecting neighborhoods
    # through neighboring municipalities (including Amsterdam's Weesp district).
    query_area = box(*coverage.bounds)
    raw_key = hashlib.sha256(coverage.wkb).hexdigest()[:12]
    directory = data_directory(city_id) / f"raw-{raw_key}"
    legacy = DATA_DIR / f"raw-{RAW_KEY}"
    if city_id == "athens" and legacy.exists() and not refresh:
        directory = legacy
    directory.mkdir(parents=True, exist_ok=True)
    graph_path, features_path = directory / "walk.graphml", directory / "features.geojson"
    configure_osmnx()
    if graph_path.exists() and not refresh:
        LOG.info("Using cached walking network")
        graph = ox.load_graphml(graph_path)
    else:
        graph = ox.graph_from_polygon(query_area, network_type="walk", simplify=False, retain_all=True)
        ox.save_graphml(graph, graph_path)
    if features_path.exists() and not refresh:
        LOG.info("Using cached features")
        features = gpd.read_file(features_path).set_index("osm_ref")
    else:
        # Separate categories keep whole-city queries within public-server limits.
        frames = []
        for tag, values in TAGS.items():
            LOG.info("Downloading %s surroundings for %s", tag, city_id)
            try:
                frames.append(ox.features_from_polygon(query_area, {tag: values}))
            except InsufficientResponseError as exc:
                if "No matching features" not in str(exc):
                    raise
            time.sleep(1.05)
        if not frames:
            raise RuntimeError("No mapped surroundings were returned for this city")
        features = gpd.GeoDataFrame(pd.concat(frames), crs=4326)
        features = features.loc[~features.index.duplicated(keep="first")]
        # A small GeoJSON schema avoids mixed OSM tag types in database drivers.
        records = []
        for index, row in features.iterrows():
            if row.geometry is None or row.geometry.is_empty:
                continue
            properties = {k: text(row.get(k)) for k in KEEP_TAGS if text(row.get(k))}
            properties["osm_ref"] = "/".join(map(str, index))
            records.append({"type": "Feature", "geometry": mapping(row.geometry), "properties": properties})
        features_path.write_text(json.dumps({"type": "FeatureCollection", "features": records}, ensure_ascii=False))
        features = gpd.read_file(features_path).set_index("osm_ref")
    return graph, features


def build(refresh=False, rescore=False, city_id="athens"):
    directory = data_directory(city_id)
    directory.mkdir(parents=True, exist_ok=True)
    coverage = load_coverage(city_id, refresh)
    _, crs = ox.projection.project_geometry(coverage)
    to_wgs = Transformer.from_crs(crs, 4326, always_xy=True)
    manifest_path = directory / "manifest.json"
    version = fingerprint(city_id, coverage, crs)
    if manifest_path.exists() and not refresh and not rescore:
        manifest = json.loads(manifest_path.read_text())
        if manifest.get("fingerprint") == version and all((directory / manifest[k]).exists() for k in ("graph", "heatmap")):
            LOG.info("Scored dataset already current; no downloads or scoring needed")
            return manifest
    graph, features = load_raw(city_id, coverage, refresh)
    features = features.to_crs(crs)
    indexes = feature_indexes(features)
    forbidden_nodes = [n for n, tags in graph.nodes(data=True) if is_restricted(tags)]
    graph.remove_nodes_from(forbidden_nodes)
    graph.remove_edges_from([(u, v, k) for u, v, k, tags in graph.edges(keys=True, data=True) if is_restricted(tags)])
    graph.remove_nodes_from([n for n, degree in graph.degree() if degree == 0])
    # Gates stay explicit so their restrictions/warnings survive simplification.
    graph = ox.simplify_graph(graph, node_attrs_include=["barrier", "opening_hours"])
    graph = ox.project_graph(graph, to_crs=crs)
    edges = ox.graph_to_gdfs(graph, nodes=False)
    blocked, heatmap = [], []
    LOG.info("Scoring %s directed edges against %s mapped features", len(edges), len(features))
    seen = set()
    for (u, v, key), row in edges.iterrows():
        line = row.geometry
        if line.length < 0.01 or any(line.intersection(r["geometry"]).length > 1 for r in indexes["restrictions"].nearby(line, 0)):
            blocked.append((u, v, key))
            continue
        attributes = graph[u][v][key]
        # Ensure every edge has an explicit oriented geometry and metric length.
        start = graph.nodes[u]
        if (line.coords[-1][0] - start["x"]) ** 2 + (line.coords[-1][1] - start["y"]) ** 2 < (line.coords[0][0] - start["x"]) ** 2 + (line.coords[0][1] - start["y"]) ** 2:
            from shapely.geometry import LineString
            line = LineString(list(line.coords)[::-1])
        attributes["geometry"] = line
        attributes["length"] = float(line.length)
        attributes.update(score_edge(attributes, line, indexes, to_wgs))
        warnings = set(json.loads(attributes["warnings_json"]))
        for node in (u, v):
            tags = graph.nodes[node]
            if text(tags.get("barrier")) in {"gate", "lift_gate", "swing_gate"}:
                warnings.add("A mapped gate is on this walk; check access on arrival.")
            hours = text(tags.get("opening_hours"))
            if hours and hours != "24/7":
                warnings.add(f"Gate opening hours: {hours}. Access is not verified live.")
        attributes["warnings_json"] = json.dumps(sorted(warnings), ensure_ascii=False)
        identity = (min(u, v), max(u, v), round(line.length, 2))
        if identity not in seen:
            seen.add(identity)
            geometry = transform(line.simplify(1.5), to_wgs.transform, interleaved=False)
            heatmap.append((u, v, {"type": "Feature", "geometry": mapping(geometry), "properties": {
                "niceness": attributes["niceness"], "name": text(attributes.get("name:en")) or text(attributes.get("name")),
                **{key: attributes[f"feature_{key}"] for key in scoring.WEIGHTS}}}))
    graph.remove_edges_from(blocked)
    graph.remove_nodes_from([n for n, degree in graph.degree() if degree == 0])
    if not graph.number_of_edges():
        raise RuntimeError("No public walking edges remain in the configured area")
    # Keep disconnected public neighborhoods; never invent links between them.
    build_id = f"{version}-{time.time_ns():x}"
    manifest = {"city": city_id, "crs": str(crs), "coverage": mapping(coverage),
                "fingerprint": version, "bbox": list(coverage.bounds), "built_at": datetime.now(timezone.utc).isoformat(),
                "graph": f"{city_id}-{build_id}.graphml", "heatmap": f"niceness-{build_id}.geojson",
                "nodes": graph.number_of_nodes(), "edges": graph.number_of_edges(), "features": len(features),
                "excluded_edges": len(blocked), "components": nx.number_weakly_connected_components(graph),
                "weights": scoring.WEIGHTS, "radii_metres": scoring.RADII,
                "osmnx_version": ox.__version__}
    ox.save_graphml(graph, directory / manifest["graph"])
    save_runtime(graph, directory / manifest["graph"])
    (directory / manifest["heatmap"]).write_text(json.dumps({"type": "FeatureCollection", "features": [f for u, v, f in heatmap if u in graph and v in graph]}, ensure_ascii=False, separators=(",", ":")))
    # Publish only after every dataset file is complete.
    temporary = directory / "manifest.tmp"
    temporary.write_text(json.dumps(manifest, indent=2))
    temporary.replace(manifest_path)
    LOG.info("Ready: %s nodes, %s edges; %s restricted edges excluded", manifest["nodes"], manifest["edges"], len(blocked))
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Rebuild raw files (OSMnx HTTP cache still applies)")
    parser.add_argument("--rescore", action="store_true", help="Recompute scores using cached raw files")
    parser.add_argument("--city", choices=list(CITIES), default="athens")
    parser.add_argument("--all", action="store_true", help="Build all configured cities sequentially")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    for city_id in CITIES if args.all else [args.city]:
        build(args.refresh, args.rescore, city_id)
