import httpx
import pytest
from fastapi.testclient import TestClient

from scenic.api import create_app
from scenic.geocoding import Geocoder
from scenic.routing import Router


def geocoder(tmp_path, handler):
    return Geocoder(tmp_path / 'geocoding.db', reverse_url='https://example.test/reverse',
                    client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_reverse_caches_labels_and_preserves_selected_coordinates(tmp_path):
    requests = []
    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={'name': 'Museum', 'display_name': 'Museum, Example Street 15, Athens',
                                        'lat': '37.976', 'lon': '23.731'})
    lookup = geocoder(tmp_path, handler)
    first = lookup.reverse(37.975, 23.73)
    assert first == {'name': 'Museum', 'label': 'Museum, Example Street 15, Athens',
                     'coordinates': [23.73, 37.975]}
    assert lookup.reverse(37.975, 23.73) == first
    assert len(requests) == 1
    assert requests[0].url.host == 'example.test'
    assert requests[0].url.params['lat'] == '37.975'
    assert requests[0].url.params['lon'] == '23.73'
    assert requests[0].url.params['format'] == 'jsonv2'
    lookup.close()


@pytest.mark.parametrize('status, body', [(404, {'error': 'Unable to geocode'}), (200, {'error': 'Unable to geocode'})])
def test_reverse_no_match_is_cached(tmp_path, status, body):
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(status, json=body)
    lookup = geocoder(tmp_path, handler)
    assert lookup.reverse(37.975, 23.73) is None
    assert lookup.reverse(37.975, 23.73) is None
    assert len(calls) == 1
    lookup.close()


def test_search_and_reverse_share_pacing_and_cache(tmp_path, monkeypatch):
    sleeps = []
    monkeypatch.setattr('scenic.geocoding.time.monotonic', lambda: 10.0)
    monkeypatch.setattr('scenic.geocoding.time.sleep', sleeps.append)
    lookup = geocoder(tmp_path, lambda request: httpx.Response(200, json=(
        [] if request.url.path == '/search' else {'display_name': 'Example Street, Athens'})))
    lookup.search('Museum')
    lookup.reverse(37.975, 23.73)
    assert sleeps[-1] == 1.05
    lookup.reverse(37.975, 23.73)
    assert len(sleeps) == 2
    lookup.close()


def test_reverse_api_validation_and_provider_failures(tmp_path, tiny_graph):
    app = create_app(Router(tiny_graph))
    app.state.geocoder.close()
    requests = []
    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={'display_name': 'Example Street, Athens'})
    app.state.geocoder = geocoder(tmp_path, handler)
    with TestClient(app) as client:
        response = client.get('/api/reverse?city=athens&lat=37.975&lon=23.73')
        assert response.status_code == 200
        assert response.json()['result']['label'] == 'Example Street, Athens'
        for query in ['lat=nan&lon=23.73', 'lat=91&lon=23.73', 'lat=37.975&lon=inf', 'lat=48.86&lon=2.35', 'lat=bad&lon=23.73']:
            assert client.get('/api/reverse?' + query).status_code == 422
        assert client.get('/api/reverse?city=unknown&lat=37.975&lon=23.73').status_code == 404
        assert len(requests) == 1


@pytest.mark.parametrize('provider_status, expected', [(404, 200), (429, 502), (500, 502)])
def test_reverse_api_handles_no_match_and_upstream_errors(tmp_path, tiny_graph, provider_status, expected):
    app = create_app(Router(tiny_graph))
    app.state.geocoder.close()
    app.state.geocoder = geocoder(tmp_path, lambda _: httpx.Response(provider_status, json={'error': 'Unavailable'}))
    with TestClient(app) as client:
        response = client.get('/api/reverse?lat=37.975&lon=23.73')
        assert response.status_code == expected
        if expected == 200:
            assert response.json() == {'result': None}


@pytest.mark.parametrize('failure', ['timeout', 'invalid_json', 'invalid_shape'])
def test_reverse_api_does_not_treat_provider_failures_as_invalid_user_coordinates(tmp_path, tiny_graph, failure):
    def handler(request):
        if failure == 'timeout':
            raise httpx.ReadTimeout('Provider timed out', request=request)
        if failure == 'invalid_json':
            return httpx.Response(200, text='<html>Unavailable</html>')
        return httpx.Response(200, json={'display_name': 42})
    app = create_app(Router(tiny_graph))
    app.state.geocoder.close()
    app.state.geocoder = geocoder(tmp_path, handler)
    with TestClient(app) as client:
        response = client.get('/api/reverse?lat=37.975&lon=23.73')
        assert response.status_code == 502
        assert 'still ready to use' in response.json()['detail']


def test_reverse_rejects_unavailable_city_without_contacting_provider(tmp_path, monkeypatch):
    monkeypatch.setattr('scenic.datasets.read_manifest', lambda city: None)
    app = create_app()
    app.state.geocoder.close()
    app.state.geocoder = geocoder(tmp_path, lambda request: pytest.fail('Must not contact provider'))
    with TestClient(app) as client:
        assert client.get('/api/reverse?city=amsterdam&lat=52.37&lon=4.895').status_code == 503
