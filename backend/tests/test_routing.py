import math

import osmnx as ox
import pytest

from scenic.routing import BETAS, RouteError, Router
from scenic.scoring import TO_WGS


def endpoints(graph):
    return [tuple(reversed(TO_WGS.transform(graph.nodes[n]['x'], graph.nodes[n]['y']))) for n in (1, 4)]


@pytest.mark.parametrize('detour', [1, 1.1, 1.199, 1.2, 1.3, 2])
def test_cap_and_quality(tiny_graph, detour):
    router = Router(tiny_graph)
    result = router.route(*endpoints(tiny_graph), detour)
    assert result['scenic']['length_m'] <= detour * result['fastest']['length_m'] + 1e-8
    assert result['scenic']['mean_niceness'] >= result['fastest']['mean_niceness']
    assert result['fastest']['length_m'] == 200
    assert result['scenic']['length_m'] == (240 if detour >= 1.2 else 200)
    assert len(result['scenic']['pois']) == 1
    assert result['same_route'] == (detour < 1.2)


def test_parallel_edges_use_chosen_key(tiny_graph):
    original = dict(tiny_graph[1][2][0])
    original.update(length=110, niceness=.95)
    tiny_graph.add_edge(1, 2, key=1, **original)
    router = Router(tiny_graph)
    result = router.route(*endpoints(tiny_graph), 1.1)
    assert result['fastest']['length_m'] == 200
    assert result['scenic']['length_m'] == 210


def test_graphml_roundtrip_preserves_pois_and_scores(tiny_graph, tmp_path):
    path = tmp_path / 'graph.graphml'
    ox.save_graphml(tiny_graph, path)
    loaded = ox.load_graphml(path, edge_dtypes={'niceness': float})
    result = Router(loaded).route(*endpoints(tiny_graph), 1.3)
    assert result['scenic']['pois'][0]['name'] == 'A museum'
    assert result['scenic']['mean_niceness'] == pytest.approx(.9)


def test_disconnected_and_same_node(tiny_graph):
    router = Router(tiny_graph)
    with pytest.raises(RouteError, match='connected'):
        router.paths(1, 5, 1.3)
    a, _ = endpoints(tiny_graph)
    with pytest.raises(RouteError, match='same walking junction'):
        router.route(a, a, 1.3)


@pytest.mark.parametrize('point', [(0, 0), (math.nan, 23.73), (37.97, math.inf)])
def test_outside_or_nonfinite(tiny_graph, point):
    with pytest.raises(RouteError, match='coverage'):
        Router(tiny_graph).snap(*point)


@pytest.mark.parametrize('detour', [.9, 2.1, math.nan, math.inf])
def test_invalid_detour(tiny_graph, detour):
    with pytest.raises(RouteError, match='allowance'):
        Router(tiny_graph).route(*endpoints(tiny_graph), detour)


def test_paths_are_simple_positive_cost_and_cached(tiny_graph):
    router = Router(tiny_graph)
    assert all(0 <= beta < 1 for beta in BETAS)
    assert all(cost > 0 for _, _, data in router.network.edges(data=True) for cost in data['costs'])
    router.paths(1, 4, 1.3)
    before = router.paths.cache_info().hits
    router.paths(1, 4, 1.3)
    assert router.paths.cache_info().hits == before + 1


def test_snap_distance_limit(tiny_graph):
    with pytest.raises(RouteError, match='too far'):
        Router(tiny_graph).snap(37.96, 23.71)


def test_allowance_changes_reuse_candidates(tiny_graph, monkeypatch):
    import networkx as nx
    from unittest.mock import Mock
    search = Mock(wraps=nx.bidirectional_dijkstra)
    monkeypatch.setattr(nx, 'bidirectional_dijkstra', search)
    router = Router(tiny_graph)
    first = router.route(*endpoints(tiny_graph), 1.1)
    assert search.call_count == len(BETAS)
    second = router.route(*endpoints(tiny_graph), 1.3)
    assert search.call_count == len(BETAS)
    assert first['scenic']['length_m'] == 200
    assert second['scenic']['length_m'] == 240
