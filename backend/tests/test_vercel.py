"""Exercise the backend as an isolated service with no parent shared directory."""

import json
import os
import shutil
import subprocess
import sys
import hashlib
from contextlib import contextmanager
from pathlib import Path

import pytest
import osmnx as ox
from fastapi.testclient import TestClient

from prepare_vercel import prepare, download_datasets
from scenic.api import create_app
from scenic.cities import read_manifest
from scenic.config import BBOX
from scenic.datasets import DatasetStore
from scenic.runtime import save_runtime, source_signature
from test_routing import endpoints


def test_backend_imports_from_bundled_catalog_without_repo_root(tmp_path):
    root = Path(__file__).resolve().parents[2]
    source = tmp_path / 'checkout'
    backend = source / 'backend'
    shutil.copytree(root / 'backend' / 'scenic', backend / 'scenic',
                    ignore=shutil.ignore_patterns('__pycache__', '_cities.json'))
    (source / 'shared').mkdir()
    shutil.copyfile(root / 'shared' / 'cities.json', source / 'shared' / 'cities.json')
    bundled = prepare(backend)
    assert json.loads(bundled.read_text()) == json.loads((root / 'shared' / 'cities.json').read_text())
    shutil.rmtree(source / 'shared')
    code = '''
import sys
sys.modules['osmnx'] = None
from fastapi.testclient import TestClient
from scenic.api import app
with TestClient(app) as client:
    response = client.get('/api/cities')
    assert response.status_code == 200
    assert [city['id'] for city in response.json()['cities']] == ['athens', 'luxembourg', 'amsterdam']
    assert not any(city['available'] for city in response.json()['cities'])
    assert client.get('/api/health').json()['status'] == 'data_missing'
    assert client.get('/api/api/cities').status_code == 404
'''
    subprocess.run([sys.executable, '-c', code], cwd=backend, check=True,
                   env={**os.environ, 'PYTHONPATH': str(backend), 'SCENIC_DATA_DIR': str(tmp_path / 'no-data')},
                   capture_output=True, text=True)


@pytest.fixture
def deployment(tmp_path, tiny_graph):
    backend = tmp_path / 'backend'
    backend.mkdir()
    graph_path = tmp_path / 'source.graphml'
    ox.save_graphml(tiny_graph, graph_path)
    runtime = save_runtime(tiny_graph, graph_path)
    content = runtime.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    manifest = {'city': 'athens', 'bbox': BBOX, 'format': 'scenic-runtime-v1',
                'runtime': 'routing.jsonl.gz', 'runtime_sha256': digest,
                'runtime_source': source_signature(graph_path),
                'heatmap_url': '/datasets/0123456789abcdef/athens.geojson'}
    descriptor = {'version': 1, 'release': '0123456789abcdef', 'cities': {'athens': {
        'runtime': {'pathname': 'datasets/0123456789abcdef/athens.routing.jsonl.gz',
                    'size': len(content), 'sha256': digest}, 'manifest': manifest}}}
    shared = tmp_path / 'shared'
    shared.mkdir()
    (shared / 'datasets.json').write_text(json.dumps(descriptor))
    graph_path.unlink()
    runtime.unlink()
    return backend, content


def mock_download(content):
    @contextmanager
    def stream(path, *, access):
        assert access == 'private'
        yield [content[:20], content[20:]]
    return stream


def test_deployment_routes_without_graphml_and_redirects_large_heatmap(deployment, tiny_graph, monkeypatch):
    backend, content = deployment
    directory = download_datasets(backend, mock_download(content))
    monkeypatch.setattr('scenic.cities.DATA_DIR', directory)
    monkeypatch.setattr('scenic.datasets.load_graphml', lambda path: pytest.fail('No GraphML in cloud'))
    assert read_manifest('athens') is not None
    with TestClient(create_app()) as client:
        points = endpoints(tiny_graph)
        result = client.get('/api/route', params={
            'from': ','.join(map(str, points[0])), 'to': ','.join(map(str, points[1]))})
        assert result.status_code == 200
        assert result.json()['fastest']['length_m'] == 200
        response = client.get('/api/niceness.geojson', follow_redirects=False)
        assert response.status_code == 307
        assert response.headers['location'] == '/datasets/0123456789abcdef/athens.geojson'


def test_download_rejects_corruption_without_replacing_good_artifact(deployment):
    backend, content = deployment
    directory = download_datasets(backend, mock_download(content))
    with pytest.raises(ValueError, match='checksum'):
        download_datasets(backend, mock_download(content + b'corruption'))
    assert (directory / 'athens/routing.jsonl.gz').read_bytes() == content
    assert not list(directory.rglob('*.tmp'))


def test_runtime_corruption_marks_city_unavailable(deployment, monkeypatch):
    backend, content = deployment
    directory = download_datasets(backend, mock_download(content))
    monkeypatch.setattr('scenic.cities.DATA_DIR', directory)
    (directory / 'athens/routing.jsonl.gz').write_bytes(b'corrupt')
    store = DatasetStore()
    assert store.get('athens') == (None, None)
    assert not store.available('athens')


@pytest.mark.parametrize('key,value', [('runtime', '../routing.jsonl.gz'),
    ('heatmap_url', '//example.com/file'), ('runtime_sha256', 'invalid'),
    ('runtime_source', [1])])
def test_portable_manifest_rejects_invalid_paths_and_metadata(deployment, monkeypatch, key, value):
    backend, content = deployment
    directory = download_datasets(backend, mock_download(content))
    monkeypatch.setattr('scenic.cities.DATA_DIR', directory)
    path = directory / 'athens/manifest.json'
    manifest = json.loads(path.read_text())
    manifest[key] = value
    path.write_text(json.dumps(manifest))
    assert read_manifest('athens') is None
