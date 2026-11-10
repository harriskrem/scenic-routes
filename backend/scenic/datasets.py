"""Lazy, bounded routing engines; dataset preparation is always offline."""

import logging
import threading
import zlib
from collections import OrderedDict
from xml.etree.ElementTree import ParseError

import networkx as nx
import osmnx as ox
from pyproj import CRS
from shapely.errors import ShapelyError

from .cities import artifact_file, city_config, coverage_geometry, manifest_file, read_manifest
from .routing import Router
from .runtime import load_runtime, runtime_path


def load_graphml(path):
    return ox.load_graphml(path, edge_dtypes={"niceness": float,
        **{f"feature_{key}": float for key in ("green", "culture", "quiet", "street", "archaeology", "square")}})


def load_dataset(city_id="athens"):
    manifest = read_manifest(city_id)
    if manifest is None:
        return None, None
    path = artifact_file(city_id, manifest, "graph")
    graph = None
    if runtime_path(path).is_file():
        try:
            graph = load_runtime(path)
        except (OSError, EOFError, ValueError, KeyError, TypeError, zlib.error, ShapelyError):
            logging.warning("Ignoring invalid runtime dataset for %s; using GraphML", city_id)
    if graph is None:
        graph = load_graphml(path)
    if manifest.get("crs") and CRS(graph.graph["crs"]) != CRS(manifest["crs"]):
        raise ValueError("The dataset projection does not match its manifest. Rebuild this city.")
    return Router(graph, city_id, coverage_geometry(city_id, manifest)), manifest


class DatasetStore:
    def __init__(self, loader=load_dataset, capacity=2):
        self.loader = loader
        self.capacity = capacity
        self.cache = OrderedDict()
        self.lock = threading.RLock()
        self.failed = {}

    def signature(self, city_id):
        try:
            return manifest_file(city_id).stat().st_mtime_ns
        except OSError:
            return None

    def metadata(self, city_id):
        city_config(city_id)
        with self.lock:
            if city_id in self.cache:
                return self.cache[city_id][1]
        return read_manifest(city_id)

    def available(self, city_id):
        with self.lock:
            failed = city_id in self.failed and self.failed[city_id] == self.signature(city_id)
            return not failed and (city_id in self.cache or self.metadata(city_id) is not None)

    def get(self, city_id):
        city_config(city_id)
        # A single lock also prevents duplicate loads of a large graph.
        with self.lock:
            if city_id in self.cache:
                self.cache.move_to_end(city_id)
                return self.cache[city_id]
            if city_id in self.failed and self.failed[city_id] == self.signature(city_id):
                return None, None
            try:
                router, manifest = self.loader(city_id)
            except (OSError, ValueError, RuntimeError, KeyError, TypeError, ParseError, nx.NetworkXError):
                logging.exception("Could not load %s walking data", city_id)
                router, manifest = None, None
            if router is None:
                self.failed[city_id] = self.signature(city_id)
                return None, None
            self.failed.pop(city_id, None)
            self.cache[city_id] = (router, manifest)
            while len(self.cache) > self.capacity:
                _, (evicted, _) = self.cache.popitem(last=False)
                evicted.paths.cache_clear()
                evicted.candidates.cache_clear()
            return router, manifest
