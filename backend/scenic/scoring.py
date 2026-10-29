"""Explainable edge scores in metres, with indexed feature lookups."""

import json
import math

import numpy as np
from pyproj import Transformer
from shapely import STRtree

from .config import CRS

WEIGHTS = {"street": 0.32, "culture": 0.18, "green": 0.20, "square": 0.08,
           "archaeology": 0.10, "quiet": 0.12}
RADII = {"culture": 60, "green": 40, "square": 30, "archaeology": 60, "traffic": 25}
STREET_SCORES = {"pedestrian": 1.0, "footway": 0.95, "living_street": 0.9,
                 "steps": 0.85, "path": 0.85, "residential": 0.55, "service": 0.45,
                 "unclassified": 0.4, "tertiary": 0.3, "secondary": 0.12,
                 "primary": 0.06, "trunk": 0.02, "motorway": 0.0}
ARTERIALS = {"primary", "secondary", "trunk", "motorway", "primary_link", "secondary_link"}
BLOCKED_ACCESS = {"no", "private", "customers", "permit", "military"}
PAID = {"yes", "interval"}
TO_WGS = Transformer.from_crs(CRS, 4326, always_xy=True)


def values(value):
    if isinstance(value, (list, tuple, set)):
        return {str(v) for v in value}
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return set()
    return {str(value)}


def text(value):
    return "; ".join(sorted(values(value)))


def is_restricted(tags):
    """Foot-specific access overrides general access, but never an admission fee."""
    foot = values(tags.get("foot"))
    access = foot or values(tags.get("access"))
    return bool(access & BLOCKED_ACCESS or values(tags.get("fee")) & PAID)


def category(tags):
    if text(tags.get("historic")) == "archaeological_site":
        return "archaeology"
    if values(tags.get("leisure")) & {"park", "garden"} or values(tags.get("landuse")) & {"grass", "forest"} or values(tags.get("natural")) & {"wood", "tree", "tree_row"}:
        return "green"
    if text(tags.get("place")) == "square" or (text(tags.get("highway")) == "pedestrian" and text(tags.get("area")) == "yes"):
        return "square"
    if values(tags.get("tourism")) & {"museum", "gallery", "attraction", "artwork", "viewpoint"} or values(tags.get("amenity")) & {"theatre", "arts_centre"} or values(tags.get("historic")) - {"no", "neighbourhood", "district"}:
        return "culture"
    return None


def notable(record, kind):
    """Keep a visitor's list of places rather than an inventory of every fragment."""
    if values(record.get("tourism")) & {"museum", "gallery", "attraction", "artwork", "viewpoint"} or values(record.get("amenity")) & {"theatre", "arts_centre"}:
        return True
    if kind == "green":
        return bool(values(record.get("leisure")) & {"park", "garden"})
    if kind == "square":
        return True
    if kind == "archaeology":
        return record["geometry"].area >= 1000
    return bool(values(record.get("historic")) & {"memorial", "monument", "castle", "building", "city_gate", "church", "temple", "odeon"})


class FeatureIndex:
    def __init__(self, records):
        self.records = records
        self.geometries = [r["geometry"] for r in records]
        self.tree = STRtree(self.geometries)

    def nearby(self, geometry, radius):
        return [self.records[int(i)] for i in self.tree.query(geometry, predicate="dwithin", distance=radius)]


def feature_indexes(features):
    groups = {key: [] for key in ("culture", "green", "square", "archaeology", "traffic", "restrictions", "hours")}
    for osm_id, row in features.iterrows():
        record = row.to_dict()
        geometry = record["geometry"]
        if geometry is None or geometry.is_empty:
            continue
        record["id"] = str(osm_id)
        kind = category(record)
        if kind:
            record["kind"] = kind
            groups[kind].append(record)
        if values(record.get("highway")) & ARTERIALS:
            groups["traffic"].append(record)
        if geometry.geom_type in {"Polygon", "MultiPolygon"}:
            if is_restricted(record):
                # Preserve public paths along the outside of a fenced site.
                interior = geometry.buffer(-2)
                if not interior.is_empty:
                    groups["restrictions"].append({**record, "geometry": interior})
            if text(record.get("opening_hours")) or (kind == "green" and text(record.get("barrier"))):
                groups["hours"].append(record)
    return {key: FeatureIndex(rows) for key, rows in groups.items()}


def parallel_exposure(line, road):
    """Local tangent avoids penalizing a perpendicular crossing as parallel traffic."""
    if road.geom_type != "LineString" or line.length < 1:
        return 0.0
    mid = line.interpolate(0.5, normalized=True)
    at = road.project(mid)
    a, b = road.interpolate(max(0, at - 10)), road.interpolate(min(road.length, at + 10))
    c, d = line.interpolate(0.25, normalized=True), line.interpolate(0.75, normalized=True)
    v, w = np.array([b.x - a.x, b.y - a.y]), np.array([d.x - c.x, d.y - c.y])
    denominator = np.linalg.norm(v) * np.linalg.norm(w)
    alignment = abs(float(v @ w)) / denominator if denominator else 0
    return alignment * max(0, 1 - line.distance(road) / RADII["traffic"]) if alignment >= 0.7 else 0.0


def score_edge(tags, geometry, indexes, to_wgs=TO_WGS):
    highway = values(tags.get("highway"))
    nearby = {key: indexes[key].nearby(geometry, RADII[key]) for key in ("culture", "green", "square", "archaeology", "traffic")}
    # Distance-weighting gives a smooth edge-to-edge transition around features.
    def proximity(key):
        return max((1 - geometry.distance(r["geometry"]) / RADII[key] for r in nearby[key]), default=0.0)

    traffic = 1.0 if highway & ARTERIALS else max((parallel_exposure(geometry, r["geometry"]) for r in nearby["traffic"]), default=0)
    # Mapped lane count and speed can increase exposure on otherwise smaller roads.
    def numeric(value):
        numbers = []
        for v in values(value):
            try:
                numbers.append(float(v))
            except ValueError:
                pass
        return max(numbers, default=0)

    if highway - {"footway", "pedestrian", "path", "steps"}:
        traffic = max(traffic, min(1, max(0, numeric(tags.get("lanes")) - 1) / 4),
                      min(1, max(0, numeric(tags.get("maxspeed")) - 30) / 50))
    raw = {
        "street": min((STREET_SCORES.get(h, 0.4) for h in highway), default=0.4),
        "culture": min(1, sum(1 - geometry.distance(r["geometry"]) / RADII["culture"] for r in nearby["culture"]) / 3),
        "green": proximity("green"), "square": proximity("square"),
        "archaeology": proximity("archaeology"), "quiet": 1 - traffic,
    }
    score = sum(raw[key] * weight for key, weight in WEIGHTS.items())
    pois = []
    for kind in ("culture", "archaeology", "green", "square"):
        for r in nearby[kind]:
            name = text(r.get("name:en")) or text(r.get("name"))
            if not name or not notable(r, kind):
                continue
            point = r["geometry"].representative_point()
            lon, lat = to_wgs.transform(point.x, point.y)
            pois.append({"id": r["id"], "name": name, "type": text(r.get("tourism")) or text(r.get("historic")) or text(r.get("leisure")) or kind,
                         "coordinates": [round(lon, 6), round(lat, 6)],
                         "position": round(geometry.project(point), 2)})
    warnings = set()
    hours = text(tags.get("opening_hours"))
    if hours and hours != "24/7":
        warnings.add(f"Path opening hours: {hours}")
    if text(tags.get("access")) == "permissive":
        warnings.add("A path has permissive access; access may change.")
    for record in indexes["hours"].nearby(geometry, 0):
        if geometry.intersection(record["geometry"]).length > 2:
            name = text(record.get("name:en")) or text(record.get("name")) or "A public park"
            opening = text(record.get("opening_hours"))
            if opening != "24/7":
                warnings.add(f"{name}: {opening or 'gates may close; check access on arrival'}. Access is not verified live.")
    return {**{f"feature_{k}": round(v, 5) for k, v in raw.items()}, "niceness": round(max(0, min(1, score)), 5),
            "pois_json": json.dumps(pois, ensure_ascii=False), "warnings_json": json.dumps(sorted(warnings), ensure_ascii=False)}
