import gzip
import json

import osmnx as ox
import pytest

from scenic.routing import Router
from scenic.runtime import load_runtime, runtime_path, save_runtime
from test_routing import endpoints


def test_runtime_preserves_complete_route_results(tiny_graph, tmp_path):
    graph_path = tmp_path / 'graph.graphml'
    tiny_graph[1][2][0]['name'] = ['First street', 'Second street']
    tiny_graph[1][2][0]['warnings_json'] = '["Check gate hours"]'
    tiny_graph.add_edge(1, 2, key=7, **{**tiny_graph[1][2][0], 'length': 110, 'niceness': .95})
    ox.save_graphml(tiny_graph, graph_path)
    save_runtime(tiny_graph, graph_path)
    restored = load_runtime(graph_path)
    assert list(restored.nodes) == list(tiny_graph.nodes)
    assert list(restored.edges(keys=True)) == list(tiny_graph.edges(keys=True))
    for detour in (1, 1.1, 1.3, 2):
        assert Router(restored).route(*endpoints(tiny_graph), detour) == Router(tiny_graph).route(*endpoints(tiny_graph), detour)


def test_runtime_rejects_stale_source_and_incomplete_records(tiny_graph, tmp_path):
    graph_path = tmp_path / 'graph.graphml'
    ox.save_graphml(tiny_graph, graph_path)
    save_runtime(tiny_graph, graph_path)
    graph_path.write_text(graph_path.read_text() + '\n')
    with pytest.raises(ValueError, match='source'):
        load_runtime(graph_path)
    save_runtime(tiny_graph, graph_path)
    with gzip.open(runtime_path(graph_path), 'rt') as stream:
        header = json.loads(stream.readline())
    with gzip.open(runtime_path(graph_path), 'wt') as stream:
        stream.write(json.dumps(header) + '\n')
    with pytest.raises(ValueError, match='Incomplete'):
        load_runtime(graph_path)


@pytest.mark.parametrize('state', ['valid', 'missing', 'corrupt', 'stale'])
def test_dataset_prefers_runtime_and_falls_back_to_graphml(tiny_graph, tmp_path, monkeypatch, state):
    from scenic.datasets import load_dataset
    from scenic.config import BBOX
    graph_path = tmp_path / 'graph.graphml'
    ox.save_graphml(tiny_graph, graph_path)
    save_runtime(tiny_graph, graph_path)
    if state == 'missing':
        runtime_path(graph_path).unlink()
    elif state == 'corrupt':
        runtime_path(graph_path).write_bytes(b'broken gzip')
    elif state == 'stale':
        graph_path.write_text(graph_path.read_text() + '\n')
    manifest = {'bbox': BBOX}
    monkeypatch.setattr('scenic.datasets.read_manifest', lambda city: manifest)
    monkeypatch.setattr('scenic.datasets.artifact_file', lambda *args: graph_path)
    if state == 'valid':
        monkeypatch.setattr('scenic.datasets.load_graphml', lambda path: pytest.fail('GraphML should not be parsed'))
    router, _ = load_dataset()
    assert router.route(*endpoints(tiny_graph), 1.3) == Router(tiny_graph).route(*endpoints(tiny_graph), 1.3)
