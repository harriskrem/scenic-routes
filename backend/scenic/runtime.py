"""Small, streaming routing artifacts; GraphML remains the rebuild source.

Prepare existing datasets offline with ``python -m scenic.runtime --all``.
The sidecar is data-only gzip/JSON, never executable Python serialization.
"""

import argparse
import gzip
import json
import os
import tempfile
from pathlib import Path

import networkx as nx
from shapely import from_wkb

from .cities import CITIES, artifact_file, read_manifest

VERSION = 1
EDGE_FIELDS = ('length', 'niceness', 'geometry', 'highway', 'name', 'name:en',
               'pois_json', 'warnings_json', 'feature_green', 'feature_culture',
               'feature_quiet', 'feature_street', 'feature_archaeology', 'feature_square')


def runtime_path(graph_path):
    return Path(graph_path).with_suffix('.routing-v1.jsonl.gz')


def source_signature(graph_path):
    stat = Path(graph_path).stat()
    return [stat.st_size, stat.st_mtime_ns]


def save_runtime(graph, graph_path):
    path = runtime_path(graph_path)
    header = {'version': VERSION, 'source': source_signature(graph_path),
              'crs': str(graph.graph['crs']), 'nodes': len(graph),
              'edges': graph.number_of_edges(), 'fields': EDGE_FIELDS}
    fd, temporary = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    os.close(fd)
    try:
        with gzip.open(temporary, 'wt', encoding='utf-8', compresslevel=1) as stream:
            def write(record):
                stream.write(json.dumps(record, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')
            write(header)
            for node, data in graph.nodes(data=True):
                write([node, data['x'], data['y']])
            for u, v, key, data in graph.edges(keys=True, data=True):
                values = [data.get(field) for field in EDGE_FIELDS]
                if values[2] is not None:
                    values[2] = values[2].wkb_hex
                write([u, v, key, values])
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)
    return path


def load_runtime(graph_path):
    return load_runtime_file(runtime_path(graph_path), source_signature(graph_path))


def load_runtime_file(path, expected_source):
    """Load a standalone artifact whose source signature is pinned by its manifest."""
    with gzip.open(path, 'rt', encoding='utf-8') as stream:
        header = json.loads(stream.readline())
        if (header['version'] != VERSION or header['fields'] != list(EDGE_FIELDS)
                or header['source'] != expected_source):
            raise ValueError('Runtime dataset version or source has changed')
        graph = nx.MultiDiGraph(crs=header['crs'])
        for _ in range(header['nodes']):
            line = stream.readline()
            if not line:
                raise ValueError('Incomplete runtime nodes')
            node, x, y = json.loads(line)
            graph.add_node(node, x=x, y=y)
        for _ in range(header['edges']):
            line = stream.readline()
            if not line:
                raise ValueError('Incomplete runtime edges')
            u, v, key, values = json.loads(line)
            if len(values) != len(EDGE_FIELDS) or u not in graph or v not in graph:
                raise ValueError('Invalid runtime edge record')
            data = {field: value for field, value in zip(EDGE_FIELDS, values) if value is not None}
            if 'geometry' in data:
                data['geometry'] = from_wkb(bytes.fromhex(data['geometry']))
            graph.add_edge(u, v, key=key, **data)
        if (stream.read(1) or len(graph) != header['nodes']
                or graph.number_of_edges() != header['edges']):
            raise ValueError('Invalid runtime record counts')
        return graph


def prepare(city_id):
    from .datasets import load_graphml
    manifest = read_manifest(city_id)
    if manifest is None:
        raise ValueError(f'Build {city_id} before preparing its runtime dataset')
    path = artifact_file(city_id, manifest, 'graph')
    output = save_runtime(load_graphml(path), path)
    print(f'{city_id}: {path.stat().st_size / 1024**2:.1f} MiB GraphML → '
          f'{output.stat().st_size / 1024**2:.1f} MiB runtime', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--city', choices=list(CITIES), default='athens')
    parser.add_argument('--all', action='store_true')
    args = parser.parse_args()
    for city in CITIES if args.all else [args.city]:
        prepare(city)
