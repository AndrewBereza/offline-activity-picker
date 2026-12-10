#!/usr/bin/env node
// Builds data/cities/<id>.json from OpenStreetMap, one file per city in data/cities.config.json.
// No dependencies. Usage:
//   node scripts/update-cities.mjs               all cities
//   node scripts/update-cities.mjs lviv kyiv     only these
//   node scripts/update-cities.mjs --force       write even if a pack shrinks a lot
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ENDPOINTS = (process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',');
const USER_AGENT = 'offline-activity-picker city packs (https://github.com/AndrewBereza/offline-activity-picker)';
export const MAX_PER_CATEGORY = 40;
export const CATEGORIES = ['library', 'museum', 'gallery', 'theatre', 'arts', 'community', 'market', 'shelter', 'zoo', 'viewpoint', 'ice_rink', 'hackerspace', 'bowling', 'sauna', 'climbing', 'pool', 'table_tennis', 'garden', 'park', 'second_hand', 'books'];
const NAME_OPTIONAL = new Set(['viewpoint', 'table_tennis']);

export function query(city) {
  const a = `(around:${Math.round(city.radius_km * 1000)},${city.lat},${city.lon})`;
  return `[out:json][timeout:180];
(
  nwr${a}[amenity~"^(library|theatre|arts_centre|community_centre|marketplace|animal_shelter)$"];
  nwr${a}[tourism~"^(museum|gallery|viewpoint|zoo)$"];
  nwr${a}[leisure~"^(ice_rink|hackerspace|bowling_alley|sauna)$"];
  nwr${a}[leisure~"^(sports_centre|sports_hall|fitness_centre|swimming_pool)$"][sport~"swimming|climbing"];
  nwr${a}[sport~"table_tennis"];
  wr${a}[leisure=park][name];
  nwr${a}[leisure=garden]["garden:type"=botanical];
  nwr${a}[shop~"^(second_hand|charity|books)$"];
);
out center tags qt;`;
}

// Which category a set of OSM tags belongs to, or null to leave the place out.
export function classify(t) {
  if (!t || t.access === 'private' || t.access === 'no') return null;
  const sport = (t.sport || '').split(';').map((s) => s.trim());
  const l = t.leisure;
  if (t.amenity === 'library') return 'library';
  if (t.tourism === 'museum') return 'museum';
  if (t.tourism === 'gallery') return 'gallery';
  if (t.amenity === 'theatre') return 'theatre';
  if (t.amenity === 'arts_centre') return 'arts';
  if (t.amenity === 'community_centre') return 'community';
  if (t.amenity === 'marketplace') return 'market';
  if (t.amenity === 'animal_shelter') return 'shelter';
  if (t.tourism === 'zoo') return 'zoo';
  if (t.tourism === 'viewpoint') return 'viewpoint';
  if (l === 'ice_rink') return 'ice_rink';
  if (l === 'hackerspace') return 'hackerspace';
  if (l === 'bowling_alley') return 'bowling';
  if (l === 'sauna') return 'sauna';
  if (sport.includes('climbing') && ['sports_centre', 'sports_hall', 'fitness_centre'].includes(l)) return 'climbing';
  if (sport.includes('swimming') && ['sports_centre', 'swimming_pool'].includes(l)) return 'pool';
  if (sport.includes('table_tennis')) return 'table_tennis';
  if (l === 'garden' && t['garden:type'] === 'botanical') return 'garden';
  if (l === 'park') return 'park';
  if (t.shop === 'second_hand' || t.shop === 'charity') return 'second_hand';
  if (t.shop === 'books') return 'books';
  return null;
}

const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
function website(t) {
  let w = clean(t.website || t['contact:website'], 200);
  if (!w) return '';
  if (!/^https?:\/\//i.test(w)) w = 'https://' + w;
  try { return new URL(w).href; } catch { return ''; }
}
const km = (a, b) => {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

// Turns raw Overpass elements into { category: [place, ...] }, nearest to the centre first.
export function buildPlaces(city, elements, max = MAX_PER_CATEGORY) {
  const out = {}, seen = new Set();
  for (const el of elements || []) {
    const t = el.tags || {}, cat = classify(t);
    if (!cat) continue;
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    const n = clean(t['name:uk'] || t.name, 120);
    if (!n && !NAME_OPTIONAL.has(cat)) continue;
    const key = `${cat}|${n.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const p = { n };
    const e = clean(t['name:en'], 120);
    if (e && e !== n) p.e = e;
    const street = clean(t['addr:street'], 80), house = clean(t['addr:housenumber'], 12);
    if (street) p.a = house ? `${street}, ${house}` : street;
    const hours = clean(t.opening_hours, 200);
    if (hours && hours.length <= 80) p.h = hours;
    const w = website(t);
    if (w) p.w = w;
    p.lat = +lat.toFixed(5);
    p.lon = +lon.toFixed(5);
    (out[cat] ||= []).push(p);
  }
  const sorted = {};
  for (const cat of CATEGORIES) {
    if (!out[cat]) continue;
    sorted[cat] = out[cat].sort((a, b) => km(city, a) - km(city, b) || a.n.localeCompare(b.n)).slice(0, max);
  }
  return sorted;
}

export const count = (places) => Object.values(places || {}).reduce((s, list) => s + list.length, 0);

// One place per line, so a weekly update reads as a small diff.
export function serialize(pack) {
  const cats = Object.keys(pack.places).map((c) => `    ${JSON.stringify(c)}: [\n${pack.places[c].map((p) => '      ' + JSON.stringify(p)).join(',\n')}\n    ]`);
  return `{\n  "id": ${JSON.stringify(pack.id)},\n  "updated": ${JSON.stringify(pack.updated)},\n  "source": ${JSON.stringify(pack.source)},\n  "places": {\n${cats.join(',\n')}\n  }\n}\n`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function overpass(q) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT }, body: 'data=' + encodeURIComponent(q) });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
      const json = await res.json();
      if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
      return json.elements || [];
    } catch (err) {
      last = err;
      console.warn(`  attempt ${attempt + 1} failed: ${err.message}`);
      await sleep(15000 * (attempt + 1));
    }
  }
  throw last;
}

async function main() {
  const args = process.argv.slice(2), force = args.includes('--force'), only = args.filter((a) => !a.startsWith('--'));
  const cities = JSON.parse(await readFile(path.join(ROOT, 'data/cities.config.json'), 'utf8')).filter((c) => !only.length || only.includes(c.id));
  if (!cities.length) throw new Error('No matching cities in data/cities.config.json');
  await mkdir(path.join(ROOT, 'data/cities'), { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  let failed = 0;
  for (const [i, city] of cities.entries()) {
    if (i) await sleep(5000);
    console.log(`${city.id}: querying OpenStreetMap`);
    const file = path.join(ROOT, 'data/cities', city.id + '.json');
    let old = null;
    try { old = JSON.parse(await readFile(file, 'utf8')); } catch {}
    try {
      const places = buildPlaces(city, await overpass(query(city)));
      const n = count(places), before = count(old?.places);
      if (!n) throw new Error('no places returned');
      if (!force && before > 20 && n < before / 2) throw new Error(`only ${n} places, was ${before}; kept the old pack (use --force to accept)`);
      if (old && JSON.stringify(old.places) === JSON.stringify(places)) { console.log(`  unchanged, ${n} places`); continue; }
      await writeFile(file, serialize({ id: city.id, updated: today, source: '© OpenStreetMap contributors, ODbL 1.0', places }));
      console.log(`  wrote ${n} places (was ${before})`);
    } catch (err) {
      failed++;
      console.warn(`  skipped: ${err.message}`);
    }
  }
  if (failed === cities.length) { console.error('Every city failed.'); process.exit(1); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
