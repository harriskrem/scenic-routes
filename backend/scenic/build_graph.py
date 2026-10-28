"""Download once, filter public access, score, and publish a cached routing dataset."""

import argparse
import hashlib
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import networkx as nx
import osmnx as ox
from shapely import transform
from shapely.geometry import mapping

from . import scoring
from .config import BBOX, CRS, DATA_DIR, RAW_KEY, USER_AGENT
from .scoring import feature_indexes, is_restricted, score_edge, text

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


def fingerprint():
    digest = hashlib.sha256(json.dumps(BBOX).encode())
    for module in (Path(__file__), Path(scoring.__file__)):
        digest.update(module.read_bytes())
    return digest.hexdigest()[:16]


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


def load_raw(refresh=False):
    directory = DATA_DIR / f"raw-{RAW_KEY}"
    directory.mkdir(parents=True, exist_ok=True)
    graph_path, features_path = directory / "walk.graphml", directory / "features.geojson"
    configure_osmnx()
    if graph_path.exists() and not refresh:
        LOG.info("Using cached walking network")
        graph = ox.load_graphml(graph_path)
    else:
        graph = ox.graph_from_bbox(BBOX, network_type="walk", simplify=False, retain_all=True)
        ox.save_graphml(graph, graph_path)
    if features_path.exists() and not refresh:
        LOG.info("Using cached features")
        features = gpd.read_file(features_path).set_index("osm_ref")
    else:
        features = ox.features_from_bbox(BBOX, TAGS)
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
    return graph, features.to_crs(CRS)


def build(refresh=False, rescore=False):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = DATA_DIR / "manifest.json"
    version = fingerprint()
    if manifest_path.exists() and not refresh and not rescore:
        manifest = json.loads(manifest_path.read_text())
        if manifest.get("fingerprint") == version and all((DATA_DIR / manifest[k]).exists() for k in ("graph", "heatmap")):
            LOG.info("Scored dataset already current; no downloads or scoring needed")
            return manifest
    graph, features = load_raw(refresh)
    indexes = feature_indexes(features)
    forbidden_nodes = [n for n, tags in graph.nodes(data=True) if is_restricted(tags)]
    graph.remove_nodes_from(forbidden_nodes)
    graph.remove_edges_from([(u, v, k) for u, v, k, tags in graph.edges(keys=True, data=True) if is_restricted(tags)])
    graph.remove_nodes_from([n for n, degree in graph.degree() if degree == 0])
    # Gates stay explicit so their restrictions/warnings survive simplification.
    graph = ox.simplify_graph(graph, node_attrs_include=["barrier", "opening_hours"])
    graph = ox.project_graph(graph, to_crs=CRS)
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
        attributes.update(score_edge(attributes, line, indexes))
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
            geometry = transform(line.simplify(1.5), scoring.TO_WGS.transform, interleaved=False)
            heatmap.append((u, v, {"type": "Feature", "geometry": mapping(geometry), "properties": {
                "niceness": attributes["niceness"], "name": text(attributes.get("name:en")) or text(attributes.get("name")),
                **{key: attributes[f"feature_{key}"] for key in scoring.WEIGHTS}}}))
    graph.remove_edges_from(blocked)
    graph.remove_nodes_from([n for n, degree in graph.degree() if degree == 0])
    if not graph.number_of_edges():
        raise RuntimeError("No public walking edges remain in the configured area")
    # Isolated courtyards/indoor islands must not capture endpoint snapping.
    before_nodes = len(graph)
    graph = graph.subgraph(max(nx.weakly_connected_components(graph), key=len)).copy()
    manifest = {"fingerprint": version, "bbox": BBOX, "built_at": datetime.now(timezone.utc).isoformat(),
                "graph": f"athens-{version}.graphml", "heatmap": f"niceness-{version}.geojson",
                "nodes": graph.number_of_nodes(), "edges": graph.number_of_edges(), "features": len(features),
                "excluded_edges": len(blocked), "isolated_nodes_removed": before_nodes - len(graph),
                "weights": scoring.WEIGHTS, "radii_metres": scoring.RADII,
                "osmnx_version": ox.__version__}
    ox.save_graphml(graph, DATA_DIR / manifest["graph"])
    (DATA_DIR / manifest["heatmap"]).write_text(json.dumps({"type": "FeatureCollection", "features": [f for u, v, f in heatmap if u in graph and v in graph]}, ensure_ascii=False, separators=(",", ":")))
    # Publish only after every dataset file is complete.
    temporary = DATA_DIR / "manifest.tmp"
    temporary.write_text(json.dumps(manifest, indent=2))
    temporary.replace(manifest_path)
    LOG.info("Ready: %s nodes, %s edges; %s restricted edges excluded", manifest["nodes"], manifest["edges"], len(blocked))
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Rebuild raw files (OSMnx HTTP cache still applies)")
    parser.add_argument("--rescore", action="store_true", help="Recompute scores using cached raw files")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    build(args.refresh, args.rescore)
