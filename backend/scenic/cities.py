"""Shared city definitions and authoritative, dataset-specific coverage."""

import json
import math
from shapely.errors import ShapelyError
from shapely.geometry import Point, box, shape

from .config import BBOX, DATA_DIR, ROOT

CITIES = {city["id"]: city for city in json.loads((ROOT / "shared" / "cities.json").read_text())}
CITIES["athens"]["bbox"] = list(BBOX)


def city_config(city_id="athens"):
    return CITIES[city_id]


def data_directory(city_id):
    city_config(city_id)  # Never use an unchecked request value as a path.
    return DATA_DIR / city_id


def manifest_file(city_id):
    path = data_directory(city_id) / "manifest.json"
    legacy = DATA_DIR / "manifest.json"
    return legacy if city_id == "athens" and not path.exists() and legacy.exists() else path


def artifact_file(city_id, manifest, key):
    path = data_directory(city_id) / manifest[key]
    if city_id == "athens" and not path.is_file():
        return DATA_DIR / manifest[key]
    return path


def read_manifest(city_id):
    path = manifest_file(city_id)
    try:
        manifest = json.loads(path.read_text())
        if not isinstance(manifest, dict):
            return None
        west, south, east, north = manifest["bbox"]
        if not all(math.isfinite(value) for value in (west, south, east, north)) or not (
            -180 <= west < east <= 180 and -90 <= south < north <= 90
        ):
            return None
        if manifest.get("city", "athens") != city_id:
            return None
        if city_id == "athens" and tuple(manifest["bbox"]) != BBOX:
            return None
        if city_id != "athens" and not manifest.get("coverage"):
            return None
        for key in ("graph", "heatmap"):
            file = path.parent / manifest[key]
            if not file.resolve().is_relative_to(path.parent.resolve()) or not file.is_file():
                return None
        coverage_geometry(city_id, manifest)
        return manifest
    except (OSError, ValueError, KeyError, TypeError, ShapelyError):
        return None


def coverage_geometry(city_id, manifest=None):
    if manifest and manifest.get("coverage"):
        geometry = shape(manifest["coverage"])
        if geometry.is_empty or not geometry.is_valid or geometry.geom_type not in {"Polygon", "MultiPolygon"}:
            raise ValueError("Invalid city coverage polygon")
        return geometry
    if city_id == "athens":
        return box(*city_config(city_id)["bbox"])
    return None


def contains(coverage, latitude, longitude):
    return coverage is not None and coverage.covers(Point(longitude, latitude))
