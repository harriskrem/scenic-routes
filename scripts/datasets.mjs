import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { get, put } from '@vercel/blob';

const root = fileURLToPath(new URL('../', import.meta.url));
const descriptor = JSON.parse(await readFile(join(root, 'shared/datasets.json'), 'utf8'));
if (descriptor.version !== 1 || !/^[a-f0-9]{16}$/.test(descriptor.release)) {
  throw new Error('Unsupported dataset release');
}

async function verify(path, record) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    size += chunk.length;
  }
  if (size !== record.size || hash.digest('hex') !== record.sha256) {
    throw new Error(`Dataset checksum mismatch: ${basename(path)}`);
  }
}

const action = process.argv[2];
if (!['upload', 'heatmaps'].includes(action)) throw new Error('Choose upload or heatmaps');
for (const [city, data] of Object.entries(descriptor.cities)) {
  if (!/^[a-z]+$/.test(city)) throw new Error('Invalid city');
  for (const kind of action === 'upload' ? ['runtime', 'heatmap'] : ['heatmap']) {
    const record = data[kind];
    const name = kind === 'runtime' ? `${city}.routing.jsonl.gz` : `${city}.geojson`;
    if (record.pathname !== `datasets/${descriptor.release}/${name}`) {
      throw new Error('Invalid dataset pathname');
    }
    if (action === 'upload') {
      const path = join(root, 'backend/data/deploy', descriptor.release, name);
      await verify(path, record);
      await put(record.pathname, createReadStream(path), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        multipart: true,
        contentType: kind === 'heatmap' ? 'application/geo+json' : 'application/gzip',
      });
      console.log(`Uploaded ${city} ${kind}`);
    } else {
      const path = join(root, 'frontend/public', record.pathname);
      await mkdir(dirname(path), { recursive: true });
      const temporary = `${path}.tmp`;
      try {
        const blob = await get(record.pathname, { access: 'private' });
        if (blob?.statusCode !== 200) throw new Error(`Missing ${record.pathname}`);
        await pipeline(blob.stream, createWriteStream(temporary));
        await verify(temporary, record);
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      console.log(`Verified ${city} heatmap`);
    }
  }
}
if (action === 'upload') {
  await put(`datasets/${descriptor.release}/datasets.json`, JSON.stringify(descriptor), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: 'application/json',
  });
}
