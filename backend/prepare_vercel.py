"""Bundle the shared city catalog inside the independently built backend service."""

import json
import hashlib
import os
import re
import shutil
from pathlib import Path


def prepare(backend=Path(__file__).resolve().parent):
    source = backend.parent / 'shared' / 'cities.json'
    # Fail during the build, not on the first request, if the shared input is missing.
    catalog = json.loads(source.read_text())
    if not isinstance(catalog, list) or not catalog:
        raise ValueError('The shared city catalog must be a nonempty list')
    destination = backend / 'scenic' / '_cities.json'
    shutil.copyfile(source, destination)
    return destination


def download_datasets(backend=Path(__file__).resolve().parent, stream_blob=None):
    if stream_blob is None:
        from vercel.blob.sync import stream_blob
    descriptor = json.loads((backend.parent / 'shared' / 'datasets.json').read_text())
    release = descriptor['release']
    if descriptor['version'] != 1 or not re.fullmatch(r'[a-f0-9]{16}', release):
        raise ValueError('Unsupported dataset release')
    # Separate from local rebuild files, even when testing a cloud build locally.
    directory = backend / 'deployment-data'
    for city, data in descriptor['cities'].items():
        if not re.fullmatch(r'[a-z]+', city):
            raise ValueError('Invalid city')
        record = data['runtime']
        manifest = data['manifest']
        if (record['pathname'] != f'datasets/{release}/{city}.routing.jsonl.gz'
                or manifest['runtime'] != 'routing.jsonl.gz'
                or manifest['runtime_sha256'] != record['sha256']):
            raise ValueError('Invalid dataset record')
        destination = directory / city / 'routing.jsonl.gz'
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_suffix('.tmp')
        try:
            digest, size = hashlib.sha256(), 0
            with stream_blob(record['pathname'], access='private') as download, temporary.open('wb') as output:
                for chunk in download:
                    digest.update(chunk)
                    size += len(chunk)
                    output.write(chunk)
            if size != record['size'] or digest.hexdigest() != record['sha256']:
                raise ValueError(f'{city}: dataset checksum mismatch')
            temporary.replace(destination)
            (destination.parent / 'manifest.json').write_text(json.dumps(manifest))
        finally:
            temporary.unlink(missing_ok=True)
        print(f'Verified {city} routing dataset')
    return directory


if __name__ == '__main__':
    print(f'Bundled city catalog: {prepare().name}')
    if os.getenv('VERCEL') == '1':
        download_datasets()
