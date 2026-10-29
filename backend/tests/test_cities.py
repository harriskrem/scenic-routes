import gc
import json
import weakref
from concurrent.futures import ThreadPoolExecutor

import networkx as nx
import pytest
import httpx
from fastapi.testclient import TestClient
from pyproj import Transformer
from shapely.affinity import translate
from shapely.geometry import Point, box, mapping

from scenic.api import create_app
from scenic.cities import CITIES, coverage_geometry, read_manifest
from scenic.config import BBOX
from scenic.datasets import DatasetStore
from scenic.geocoding import Geocoder
from scenic.routing import BETAS, Router
from scenic.scoring import feature_indexes, score_edge


def luxembourg_graph(graph):
    graph = graph.copy()
    to_metric = Transformer.from_crs(4326, 32632, always_xy=True)
    x, y = to_metric.transform(6.13, 49.611)
    dx, dy = x - graph.nodes[1]['x'], y - graph.nodes[1]['y']
    for _, node in graph.nodes(data=True):
        node['x'] += dx
        node['y'] += dy
    for _, _, edge in graph.edges(data=True):
        edge['geometry'] = translate(edge['geometry'], dx, dy)
    graph.graph['crs'] = 'EPSG:32632'
    return graph


def test_router_uses_its_own_projection_and_coverage(tiny_graph):
    graph = luxembourg_graph(tiny_graph)
    router = Router(graph, 'luxembourg', box(6.1, 49.6, 6.2, 49.65))
    start = (49.611, 6.13)
    end = tuple(reversed(router.to_wgs.transform(graph.nodes[4]['x'], graph.nodes[4]['y'])))
    result = router.route(start, end, 1.3)
    assert result['fastest']['length_m'] == 200
    assert result['scenic']['geometry']['coordinates'][0] == pytest.approx([6.13, 49.611])
    with pytest.raises(ValueError, match='coverage'):
        router.snap(37.975, 23.73)


def test_poi_projection_uses_the_build_crs():
    import geopandas as gpd
    to_metric = Transformer.from_crs(4326, 32632, always_xy=True)
    to_wgs = Transformer.from_crs(32632, 4326, always_xy=True)
    x, y = to_metric.transform(6.13, 49.611)
    point = Point(x, y)
    indexes = feature_indexes(gpd.GeoDataFrame([{'geometry': point, 'tourism': 'museum', 'name': 'Museum'}]))
    result = score_edge({'highway': 'footway'}, point.buffer(5).boundary, indexes, to_wgs)
    assert json.loads(result['pois_json'])[0]['coordinates'] == pytest.approx([6.13, 49.611])


def test_compact_network_selects_the_same_parallel_edges_as_original_algorithm(tiny_graph):
    tiny_graph.add_edge(1, 2, key=4, **{**tiny_graph[1][2][0], 'length': 105, 'niceness': .8})
    router = Router(tiny_graph)
    for index, beta in enumerate(BETAS):
        original = nx.DiGraph()
        original.add_nodes_from(tiny_graph.nodes)
        for u, v, key, edge in tiny_graph.edges(keys=True, data=True):
            cost = edge['length'] * (1 - beta * edge['niceness'])
            if not original.has_edge(u, v) or cost < original[u][v]['weight']:
                original.add_edge(u, v, weight=cost, key=key)
        before = nx.bidirectional_dijkstra(original, 1, 4, weight='weight')[1]
        after = nx.bidirectional_dijkstra(router.network, 1, 4, weight=lambda u, v, data: data['costs'][index])[1]
        assert before == after
        assert [original[u][v]['key'] for u, v in zip(before, before[1:])] == [
            router.network[u][v]['keys'][index] for u, v in zip(after, after[1:])]


def test_city_requests_are_isolated_and_unknown_ids_are_rejected(tiny_graph):
    store = DatasetStore()
    athens = Router(tiny_graph)
    lux = Router(luxembourg_graph(tiny_graph), 'luxembourg', box(6.1, 49.6, 6.2, 49.65))
    store.cache['athens'] = (athens, None)
    store.cache['luxembourg'] = (lux, {'city': 'luxembourg', 'bbox': [6.1, 49.6, 6.2, 49.65], 'coverage': mapping(lux.coverage)})
    def params(router):
        points = [','.join(map(str, reversed(router.to_wgs.transform(router.graph.nodes[n]['x'], router.graph.nodes[n]['y'])))) for n in (1, 4)]
        return {'from': points[0], 'to': points[1]}
    with TestClient(create_app(store=store)) as client:
        assert client.get('/api/route', params=params(athens)).status_code == 200
        assert client.get('/api/route', params={**params(lux), 'city': 'luxembourg'}).status_code == 200
        assert client.get('/api/route', params={**params(athens), 'city': 'luxembourg'}).status_code == 422
        assert client.get('/api/health').json()['city'] == 'athens'
        assert client.get('/api/health?city=luxembourg').json()['city'] == 'luxembourg'
        assert len(client.get('/api/cities').json()['cities']) == 3
        for endpoint in ('health', 'search?q=museum', 'niceness.geojson', 'route?from=0,0&to=1,1'):
            separator = '&' if '?' in endpoint else '?'
            assert client.get(f'/api/{endpoint}{separator}city=unknown').status_code == 404


def test_lru_eviction_releases_router_and_result_cache(tiny_graph):
    calls = []
    def loader(city):
        calls.append(city)
        return Router(tiny_graph.copy()), None
    store = DatasetStore(loader)
    first, _ = store.get('athens')
    first.paths(1, 4, 1.3)
    reference = weakref.ref(first)
    del first
    store.get('luxembourg')
    store.get('amsterdam')
    gc.collect()
    assert len(store.cache) == 2
    assert reference() is None
    store.get('athens')
    assert calls == ['athens', 'luxembourg', 'amsterdam', 'athens']


def test_legacy_athens_manifest_remains_readable_and_bad_city_is_isolated(tmp_path, monkeypatch, tiny_graph):
    monkeypatch.setattr('scenic.cities.DATA_DIR', tmp_path)
    (tmp_path / 'graph.graphml').write_text('cached graph')
    (tmp_path / 'heatmap.json').write_text('{}')
    manifest = {'bbox': BBOX, 'graph': 'graph.graphml', 'heatmap': 'heatmap.json'}
    (tmp_path / 'manifest.json').write_text(json.dumps(manifest))
    directory = tmp_path / 'luxembourg'
    directory.mkdir()
    (directory / 'manifest.json').write_text('{broken')
    assert read_manifest('athens')['graph'] == 'graph.graphml'
    assert read_manifest('luxembourg') is None
    store = DatasetStore()
    with TestClient(create_app(store=store)) as client:
        assert client.get('/api/health').json()['status'] == 'ready'
        assert client.get('/api/health?city=luxembourg').json()['status'] == 'data_missing'
        assert client.get('/api/search?city=luxembourg&q=museum').status_code == 503
    # Publishing a v2 manifest must not break an already-loaded legacy heatmap.
    updated = tmp_path / 'athens'
    updated.mkdir()
    (updated / 'new.graphml').write_text('replacement graph')
    (updated / 'new.json').write_text('{"replacement": true}')
    (updated / 'manifest.json').write_text(json.dumps({**manifest, 'city': 'athens', 'graph': 'new.graphml', 'heatmap': 'new.json'}))
    assert read_manifest('athens')['graph'] == 'new.graphml'
    with TestClient(create_app(Router(tiny_graph), manifest)) as client:
        assert client.get('/api/niceness.geojson').json() == {}


def test_search_cache_and_rate_limiter_are_shared_but_city_results_are_separate(tmp_path, monkeypatch):
    requests, sleeps = [], []
    monkeypatch.setattr('scenic.geocoding.time.monotonic', lambda: 10.)
    monkeypatch.setattr('scenic.geocoding.time.sleep', sleeps.append)
    def handler(request):
        requests.append(request)
        lon, lat = (23.73, 37.975) if request.url.params['countrycodes'] == 'gr' else (6.13, 49.611)
        return httpx.Response(200, json=[{'lon': str(lon), 'lat': str(lat), 'display_name': 'Museum'}])
    geocoder = Geocoder(tmp_path / 'search.db', client=httpx.Client(transport=httpx.MockTransport(handler)))
    manifest = {'coverage': mapping(box(6.1, 49.6, 6.2, 49.65))}
    athens = geocoder.search('museum')
    lux = geocoder.search('museum', 'luxembourg', manifest)
    assert athens != lux
    assert geocoder.search('museum', 'luxembourg', manifest) == lux
    assert len(requests) == 2
    assert sleeps[-1] == 1.05
    assert requests[1].url.params['accept-language'] == CITIES['luxembourg']['languages']
    assert coverage_geometry('luxembourg', manifest).covers(Point(*lux[0]['coordinates']))
    geocoder.close()


def test_concurrent_requests_share_one_city_load(tiny_graph):
    calls = []
    def loader(city):
        calls.append(city)
        return Router(tiny_graph.copy()), None
    store = DatasetStore(loader)
    with ThreadPoolExecutor(max_workers=4) as executor:
        loaded = list(executor.map(store.get, ['athens'] * 8))
    assert calls == ['athens']
    assert all(item[0] is loaded[0][0] for item in loaded)


def test_failed_dataset_isolated_and_new_manifest_allows_retry(tmp_path, monkeypatch, tiny_graph):
    import osmnx as ox
    monkeypatch.setattr('scenic.cities.DATA_DIR', tmp_path)
    directory = tmp_path / 'luxembourg'
    directory.mkdir()
    (directory / 'graph.graphml').write_text('broken XML')
    (directory / 'heatmap.json').write_text('{}')
    manifest = {'city': 'luxembourg', 'bbox': [6.1, 49.6, 6.2, 49.65], 'crs': 'EPSG:32632',
                'coverage': mapping(box(6.1, 49.6, 6.2, 49.65)), 'graph': 'graph.graphml', 'heatmap': 'heatmap.json'}
    path = directory / 'manifest.json'
    path.write_text(json.dumps(manifest))
    store = DatasetStore()
    store.cache['athens'] = (Router(tiny_graph), None)
    with TestClient(create_app(store=store)) as client:
        request = '/api/route?city=luxembourg&from=49.611,6.13&to=49.611,6.132'
        assert client.get(request).status_code == 503
        assert client.get('/api/health?city=luxembourg').json()['status'] == 'data_missing'
        assert client.get('/api/health').json()['status'] == 'ready'
        ox.save_graphml(luxembourg_graph(tiny_graph), directory / 'graph.graphml')
        replacement = directory / 'manifest.tmp'
        replacement.write_text(json.dumps({**manifest, 'built_at': 'replacement'}))
        replacement.replace(path)
        assert client.get('/api/health?city=luxembourg').json()['status'] == 'ready'
        assert client.get(request).status_code == 200


def test_boundary_lookup_uses_explicit_municipality_and_caches_by_query(tmp_path, monkeypatch):
    import geopandas as gpd
    from scenic.build_graph import load_coverage
    calls = []
    def lookup(query, by_osmid):
        calls.append((query, by_osmid))
        return gpd.GeoDataFrame({'geometry': [box(4.7, 52.2, 5.2, 52.5)]}, crs=4326)
    monkeypatch.setattr('scenic.build_graph.data_directory', lambda city: tmp_path / city)
    monkeypatch.setattr('scenic.build_graph.configure_osmnx', lambda: None)
    monkeypatch.setattr('scenic.build_graph.time.sleep', lambda seconds: None)
    monkeypatch.setattr('scenic.build_graph.ox.geocode_to_gdf', lookup)
    assert load_coverage('amsterdam').covers(Point(5.0437, 52.3105))
    load_coverage('amsterdam')
    assert calls == [('R47811', True)]
    monkeypatch.setitem(CITIES['amsterdam'], 'boundaryQuery', 'R123456')
    load_coverage('amsterdam')
    assert calls[-1] == ('R123456', True)
