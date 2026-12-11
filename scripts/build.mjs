#!/usr/bin/env node
// Builds dist/: one self-contained index.html (activities and fonts inlined) plus the city packs,
// the service worker, the manifest and the icons. No dependencies.
import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { readCities } from './update-cities.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const at = (...p) => path.join(ROOT, ...p);
const json = async (f) => JSON.parse(await readFile(at(f), 'utf8'));
// Safe to place inside a <script> element.
const inline = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

await rm(at('dist'), { recursive: true, force: true });
await mkdir(at('dist/cities'), { recursive: true });
await mkdir(at('dist/icons'), { recursive: true });

const activities = await json('data/activities.json');
const config = (await readCities()).all;
const cities = [];
for (const c of config) {
  let pack;
  try { pack = await json(`data/cities/${c.id}.json`); } catch { continue; }
  const n = Object.values(pack.places || {}).reduce((s, l) => s + l.length, 0);
  if (!n) continue;
  await writeFile(at('dist/cities', c.id + '.json'), JSON.stringify(pack));
  cities.push({ id: c.id, en: c.en, uk: c.uk });
}

const font = async (f) => (await readFile(at('src/fonts', f))).toString('base64');
let html = await readFile(at('src/index.html'), 'utf8');
const put = (mark, value) => {
  if (!html.includes(mark)) throw new Error(`src/index.html is missing ${mark}`);
  html = html.replace(mark, () => value);
};
put('__FONT_LATIN__', await font('sofia-sans-condensed-latin-700-normal.woff2'));
put('__FONT_CYRILLIC__', await font('sofia-sans-condensed-cyrillic-700-normal.woff2'));
put('/*__ACTIVITIES__*/[]', inline(activities));
put('/*__CITIES__*/[]', inline(cities));
put('/*__HOBBIES__*/[]', inline(await json('data/hobbies.json')));
await writeFile(at('dist/index.html'), html);

// The service worker gets a version made from the build, so a new deploy replaces the old cache.
const version = Date.now().toString(36);
await writeFile(at('dist/sw.js'), (await readFile(at('src/sw.js'), 'utf8')).replace('__VERSION__', version));
await copyFile(at('src/manifest.json'), at('dist/manifest.json'));
for (const f of await readdir(at('src/icons'))) await copyFile(at('src/icons', f), at('dist/icons', f));

console.log(`Built dist/: ${activities.length} activities, ${cities.length} city packs, index.html ${(html.length / 1024).toFixed(0)} KB`);
