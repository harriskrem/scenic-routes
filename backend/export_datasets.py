"""Stage only active deployment artifacts; never include raw data or search caches.

Run with the local rebuild environment: python backend/export_datasets.py
Then upload with: node --env-file=.env.local scripts/datasets.mjs upload
"""

import gzip
import hashlib
import json
import shutil
from pathlib import Path

from scenic.cities import CITIES, artifact_file, read_manifest
from scenic.runtime import runtime_path, source_signature

ROOT = Path(__file__).resolve().parents[1]


def describe(path):
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return {'size': path.stat().st_size, 'sha256': digest}


def export():
    cities, files = {}, {}
    for city in CITIES:
        original = read_manifest(city)
        if original is None or original.get('format'):
            raise ValueError(f'{city}: a complete local source dataset is required')
        graph = artifact_file(city, original, 'graph')
        runtime = runtime_path(graph)
        with gzip.open(runtime, 'rt') as stream:
            header = json.loads(stream.readline())
        if header['source'] != source_signature(graph):
            raise ValueError(f'{city}: regenerate the stale runtime artifact')
        heatmap = artifact_file(city, original, 'heatmap')
        files[city] = {'runtime': runtime, 'heatmap': heatmap}
        manifest = {key: value for key, value in original.items() if key not in ('graph', 'heatmap')}
        manifest.update(city=city, format='scenic-runtime-v1', runtime='routing.jsonl.gz',
                        runtime_source=header['source'], runtime_sha256=describe(runtime)['sha256'])
        cities[city] = {'manifest': manifest, 'runtime': describe(runtime), 'heatmap': describe(heatmap)}
    release = hashlib.sha256(json.dumps(cities, sort_keys=True).encode()).hexdigest()[:16]
    staging = ROOT / 'backend' / 'data' / 'deploy' / release
    for city, record in cities.items():
        record['manifest']['heatmap_url'] = f'/datasets/{release}/{city}.geojson'
        for kind, file in files[city].items():
            name = f'{city}.routing.jsonl.gz' if kind == 'runtime' else f'{city}.geojson'
            record[kind]['pathname'] = f'datasets/{release}/{name}'
            staging.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, staging / name)
    descriptor = {'version': 1, 'release': release, 'cities': cities}
    output = json.dumps(descriptor, indent=2) + '\n'
    (ROOT / 'shared' / 'datasets.json').write_text(output)
    (staging / 'datasets.json').write_text(output)
    total = sum(item[kind]['size'] for item in cities.values() for kind in ('runtime', 'heatmap'))
    print(f'Staged {len(cities)} cities, {total / 1024**2:.1f} MiB, release {release}')


if __name__ == '__main__':
    export()
