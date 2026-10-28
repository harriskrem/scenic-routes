import json

import networkx as nx
import pytest
from shapely.geometry import LineString

from scenic.config import CRS
from scenic.routing import TO_METRIC


@pytest.fixture
def tiny_graph():
    """A short dull path, a 20% longer pleasant path, and a disconnected node."""
    graph = nx.MultiDiGraph(crs=CRS)
    x, y = TO_METRIC.transform(23.73, 37.975)
    for node, dx, dy in [(1, 0, 0), (2, 100, 0), (3, 100, 66.3325), (4, 200, 0), (5, 800, 800)]:
        graph.add_node(node, x=x + dx, y=y + dy)
    for u, v, length, niceness in [(1, 2, 100, .1), (2, 4, 100, .1), (1, 3, 120, .9), (3, 4, 120, .9)]:
        for a, b in [(u, v), (v, u)]:
            line = LineString([(graph.nodes[a]['x'], graph.nodes[a]['y']), (graph.nodes[b]['x'], graph.nodes[b]['y'])])
            graph.add_edge(a, b, length=length, niceness=niceness, geometry=line,
                           pois_json=json.dumps([{'id': 'node/7', 'name': 'A museum', 'type': 'museum', 'coordinates': [23.73, 37.975], 'position': 0}]),
                           warnings_json='[]', highway='footway')
    return graph
