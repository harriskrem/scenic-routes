import { readFile, writeFile, rm } from 'node:fs/promises';
import { loadEnv } from 'vite';
import { render } from '../.prerender/entry-server.js';

const env = { ...loadEnv('production', process.cwd(), ''), ...process.env };
const escapeAttribute = (value) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
let metadata = '';
let robots = 'User-agent: *\nAllow: /\nDisallow: /api/\n';
// No guessed production hostname or localhost canonical. Set this when publishing.
if (env.SITE_URL) {
  const site = new URL(env.SITE_URL);
  if (
    !['https:', 'http:'].includes(site.protocol) ||
    site.username ||
    site.password ||
    site.pathname !== '/' ||
    site.search ||
    site.hash
  ) {
    throw new Error('SITE_URL must be an http(s) origin, e.g. https://your-domain.example');
  }
  const canonical = escapeAttribute(site.href);
  metadata = `<link rel="canonical" href="${canonical}">\n  <meta property="og:url" content="${canonical}">`;
  robots += `Sitemap: ${site.href}sitemap.xml\n`;
  await writeFile(
    'dist/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${canonical}</loc></url></urlset>\n`,
  );
}
const template = await readFile('dist/index.html', 'utf8');
if (!template.includes('<!--app-html-->')) throw new Error('Missing prerender placeholder');
const html = await render();
await writeFile(
  'dist/index.html',
  template.replace('<!--app-html-->', html).replace('<!--site-meta-->', metadata),
);
await writeFile('dist/robots.txt', robots);
await rm('.prerender', { recursive: true, force: true });
console.log('Prerendered / with headings, suggested walks, and explanatory content.');
