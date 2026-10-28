"""Positive-cost candidate routing, preserving the exact selected parallel edges."""

import json
import math
from functools import lru_cache

import networkx as nx
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely import transform
from shapely.geometry import LineString

from .config import CRS, MAX_SNAP_METRES, WALK_METRES_PER_MINUTE, inside_bbox
from .scoring import TO_WGS, text

BETAS = (0.0, 0.1, 0.2, 0.3, 0.5, 0.65, 0.75, 0.82, 0.88, 0.92, 0.95)
TO_METRIC = Transformer.from_crs(4326, CRS, always_xy=True)


class RouteError(ValueError):
    pass


def decoded(value):
    # OSMnx restores GraphML strings that look like lists with literal_eval.
    return json.loads(value) if isinstance(value, str) else value


class Router:
    def __init__(self, graph):
        self.graph = graph
        self.nodes = list(graph.nodes)
        self.tree = cKDTree([(graph.nodes[n]["x"], graph.nodes[n]["y"]) for n in self.nodes])
        # A simple DiGraph per beta records which parallel edge supplied its cost.
        self.candidates = []
        for beta in BETAS:
            candidate = nx.DiGraph()
            candidate.add_nodes_from(self.nodes)
            for u, v, key, data in graph.edges(keys=True, data=True):
                cost = float(data["length"]) * (1 - beta * float(data["niceness"]))
                if not candidate.has_edge(u, v) or cost < candidate[u][v]["weight"]:
                    candidate.add_edge(u, v, weight=cost, key=key)
            self.candidates.append(candidate)

    def snap(self, latitude, longitude):
        if not math.isfinite(latitude) or not math.isfinite(longitude) or not inside_bbox(latitude, longitude):
            raise RouteError("Choose both places inside the central Athens coverage area.")
        x, y = TO_METRIC.transform(longitude, latitude)
        distance, index = self.tree.query([x, y])
        if distance > MAX_SNAP_METRES:
            raise RouteError("That point is too far from a mapped public walking path. Move it closer to a street.")
        node = self.nodes[int(index)]
        lon, lat = TO_WGS.transform(self.graph.nodes[node]["x"], self.graph.nodes[node]["y"])
        return node, {"coordinates": [lon, lat], "distance_m": round(float(distance), 1)}

    def route(self, start, end, detour):
        if not math.isfinite(detour) or not 1 <= detour <= 2:
            raise RouteError("The distance allowance must be between 1.0 and 2.0.")
        source, snapped_a = self.snap(*start)
        target, snapped_b = self.snap(*end)
        if source == target:
            raise RouteError("These places meet the same walking junction. Choose points farther apart.")
        fastest, scenic = self.paths(source, target, detour)
        return {"fastest": fastest, "scenic": scenic, "detour": detour,
                "snapped": {"from": snapped_a, "to": snapped_b},
                "same_route": fastest["geometry"] == scenic["geometry"],
                "distance_ratio": scenic["length_m"] / fastest["length_m"]}

    @lru_cache(maxsize=512)
    def paths(self, source, target, detour):
        options = []
        signatures = set()
        shortest_length = None
        for candidate in self.candidates:
            try:
                nodes = nx.bidirectional_dijkstra(candidate, source, target, weight="weight")[1]
            except nx.NetworkXNoPath as exc:
                raise RouteError("No connected public walking route was found between these points.") from exc
            edges = [(u, v, candidate[u][v]["key"]) for u, v in zip(nodes, nodes[1:])]
            signature = tuple(edges)
            if signature in signatures:
                continue
            signatures.add(signature)
            length = sum(self.graph[u][v][k]["length"] for u, v, k in edges)
            if shortest_length is None:
                shortest_length = length
            if length <= shortest_length * detour + 1e-8:
                mean = sum(self.graph[u][v][k]["length"] * self.graph[u][v][k]["niceness"] for u, v, k in edges) / length
                options.append((mean, length, edges))
        fastest = self.describe(options[0][2])
        best = max(options, key=lambda option: (option[0], -option[1]))
        return fastest, self.describe(best[2])

    def describe(self, edges):
        coordinates, pois, warnings, streets = [], [], set(), []
        seen_ids, seen_names = set(), set()
        length, nice, steps = 0.0, 0.0, 0.0
        features = {key: 0.0 for key in ("green", "culture", "quiet", "street", "archaeology", "square")}
        for u, v, key in edges:
            data = self.graph[u][v][key]
            metres = data["length"]
            line = data.get("geometry") or LineString([(self.graph.nodes[u]["x"], self.graph.nodes[u]["y"]), (self.graph.nodes[v]["x"], self.graph.nodes[v]["y"])])
            points = list(transform(line, TO_WGS.transform, interleaved=False).coords)
            coordinates.extend(points if not coordinates else points[1:])
            length += metres
            nice += metres * data["niceness"]
            if "steps" in text(data.get("highway")):
                steps += metres
            for feature in features:
                features[feature] += metres * float(data.get(f"feature_{feature}", 0))
            name = text(data.get("name:en")) or text(data.get("name"))
            if name and (not streets or streets[-1] != name):
                streets.append(name)
            warnings.update(decoded(data.get("warnings_json", "[]")))
            for poi in sorted(decoded(data.get("pois_json", "[]")), key=lambda p: p["position"]):
                identity = (poi["name"].casefold(), poi["type"])
                if poi["id"] not in seen_ids and identity not in seen_names:
                    pois.append({k: value for k, value in poi.items() if k != "position"})
                    seen_ids.add(poi["id"])
                    seen_names.add(identity)
        if steps:
            warnings.add(f"Includes approximately {round(steps)} m of stairs.")
        return {"geometry": {"type": "LineString", "coordinates": coordinates},
                "length_m": length, "duration_min": length / WALK_METRES_PER_MINUTE,
                "mean_niceness": nice / length, "pois": pois, "warnings": sorted(warnings),
                "streets": streets, "features": {key: value / length for key, value in features.items()}}
