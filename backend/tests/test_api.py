import httpx
from fastapi.testclient import TestClient

from scenic.api import create_app
from scenic.geocoding import Geocoder
from scenic.routing import Router
from scenic.scoring import TO_WGS


def test_routes_and_validation(tiny_graph):
    with TestClient(create_app(Router(tiny_graph))) as client:
        assert client.get('/api/health').json()['status'] == 'ready'
        coordinates = [','.join(map(str, reversed(TO_WGS.transform(tiny_graph.nodes[n]['x'], tiny_graph.nodes[n]['y'])))) for n in (1, 4)]
        response = client.get('/api/route', params={'from': coordinates[0], 'to': coordinates[1], 'detour': 1.3})
        assert response.status_code == 200
        assert response.json()['scenic']['geometry']['type'] == 'LineString'
        for value in ['bad', '0,0', 'nan,23.73', '37.97,23.73,4']:
            assert client.get('/api/route', params={'from': value, 'to': coordinates[1]}).status_code == 422
        assert client.get('/api/route', params={'from': coordinates[0], 'to': coordinates[1], 'detour': 2.1}).status_code == 422
        assert client.get('/').status_code == 200
        assert client.get('/api/search?q=ab').status_code == 422


def test_missing_dataset_is_actionable(monkeypatch):
    monkeypatch.setattr('scenic.api.load_dataset', lambda: (None, None))
    with TestClient(create_app()) as client:
        assert client.get('/api/health').json()['status'] == 'data_missing'
        response = client.get('/api/route?from=37.97,23.73&to=37.98,23.74')
        assert response.status_code == 503
        assert 'Build' in response.json()['detail']


def test_geocoder_cache_bounds_and_identification(tmp_path):
    requests = []
    def handler(request):
        requests.append(request)
        return httpx.Response(200, json=[{'lat': '37.975', 'lon': '23.73', 'display_name': 'Museum, Athens'},
                                         {'lat': '48.86', 'lon': '2.35', 'display_name': 'Outside'}])
    client = httpx.Client(transport=httpx.MockTransport(handler), headers={'User-Agent': 'ScenicRoutesAthens/test'})
    geocoder = Geocoder(tmp_path / 'cache.db', client=client)
    first = geocoder.search('  Museum  ')
    assert len(first) == 1
    assert geocoder.search('museum') == first
    assert len(requests) == 1
    assert requests[0].url.params['bounded'] == '1'
    assert requests[0].headers['User-Agent'].startswith('ScenicRoutes')
    geocoder.close()


def test_geocoder_paces_distinct_requests(tmp_path, monkeypatch):
    sleeps = []
    monkeypatch.setattr('scenic.geocoding.time.monotonic', lambda: 10.0)
    monkeypatch.setattr('scenic.geocoding.time.sleep', sleeps.append)
    client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=[])))
    geocoder = Geocoder(tmp_path / 'cache.db', client=client)
    geocoder.search('museum')
    geocoder.search('garden')
    assert sleeps[-1] == 1.05
    geocoder.close()
