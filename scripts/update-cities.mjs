#!/usr/bin/env node
// Builds data/cities/<id>.json from OpenStreetMap, one file per city in data/cities.config.json.
// No dependencies. Usage:
//   node scripts/update-cities.mjs               all cities
//   node scripts/update-cities.mjs lviv kyiv     only these
//   node scripts/update-cities.mjs --force       write even if a pack shrinks a lot
//   node scripts/update-cities.mjs --from places.jsonl [cities]
//
// There are two sources. CI uses --from: a file made by scripts/extract_places.py from a downloaded
// OpenStreetMap extract, which does not depend on any query server. Without --from the script asks
// the public Overpass servers. They are shared and often busy, so it asks for little (one small
// query per city), waits between requests, and comes back later to cities that failed.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// Tried in this order for every city. Override with OVERPASS_URL (comma-separated).
const ENDPOINTS = (process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter,https://overpass.osm.jp/api/interpreter').split(',').map((s) => s.trim()).filter(Boolean);
const USER_AGENT = 'offline-activity-picker city packs (https://github.com/AndrewBereza/offline-activity-picker)';
const REQUEST_TIMEOUT_MS = 75000;
// After the first pass, failed cities are tried again after these pauses.
const RETRY_PAUSES_MS = [120000, 300000];
export const MAX_PER_CATEGORY = 40;
export const CATEGORIES = ['library', 'museum', 'gallery', 'theatre', 'arts', 'community', 'market', 'shelter', 'zoo', 'viewpoint', 'ice_rink', 'hackerspace', 'bowling', 'sauna', 'climbing', 'pool', 'table_tennis', 'garden', 'park', 'second_hand', 'books'];
const NAME_OPTIONAL = new Set(['viewpoint', 'table_tennis']);

const km = (a, b) => {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

// The square around the city: south, west, north, east. Places outside the radius are dropped later.
export function bbox(city) {
  const dLat = city.radius_km / 111.32, dLon = city.radius_km / (111.32 * Math.cos((city.lat * Math.PI) / 180));
  return [city.lat - dLat, city.lon - dLon, city.lat + dLat, city.lon + dLon].map((n) => +n.toFixed(4));
}

// A bounding box, a short timeout and a small memory limit make the query cheap for the server to accept.
export function query(city) {
  return `[out:json][timeout:60][maxsize:134217728][bbox:${bbox(city).join(',')}];
(
  nwr[amenity~"^(library|theatre|arts_centre|community_centre|marketplace|animal_shelter)$"];
  nwr[tourism~"^(museum|gallery|viewpoint|zoo)$"];
  nwr[leisure~"^(ice_rink|hackerspace|bowling_alley|sauna)$"];
  nwr[leisure~"^(sports_centre|sports_hall|fitness_centre|swimming_pool)$"][sport~"swimming|climbing"];
  nwr[sport~"table_tennis"];
  wr[leisure=park][name];
  nwr[leisure=garden]["garden:type"=botanical];
  nwr[shop~"^(second_hand|charity|books)$"];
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

// Turns raw Overpass elements into { category: [place, ...] }, nearest to the centre first.
export function buildPlaces(city, elements, max = MAX_PER_CATEGORY) {
  const out = {}, seen = new Set();
  for (const el of elements || []) {
    const t = el.tags || {}, cat = classify(t);
    if (!cat) continue;
    if (cat === 'park' && el.type === 'node') continue; // a park is an area; a lone point is usually a mapping leftover
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    if (city.radius_km && km(city, { lat, lon }) > city.radius_km) continue;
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

// Reads an Overpass answer. A busy or broken server answers with an HTML or XML page, sometimes
// with status 200, so anything that is not the expected JSON becomes a readable error.
export function parseAnswer(status, text) {
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (status >= 200 && status < 300 && json && Array.isArray(json.elements)) {
    if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
    return json.elements;
  }
  const plain = String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const found = /(runtime error|rate_limited|too busy|error)\b.{0,180}/i.exec(plain);
  throw new Error(`HTTP ${status}: ${(found ? found[0] : plain).slice(0, 200) || 'empty answer'}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// For --from: every place in the extract, and the ones inside a city's box.
export function parseExtract(text) {
  return text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}
export function inBox(elements, city) {
  const [south, west, north, east] = bbox(city);
  return elements.filter((el) => el.lat >= south && el.lat <= north && el.lon >= west && el.lon <= east);
}

// One attempt per server, in order. The caller decides when to come back to a city that failed.
async function overpass(q) {
  let last = new Error('no Overpass servers configured');
  for (const url of ENDPOINTS) {
    const host = new URL(url).host;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT, Accept: 'application/json' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      const elements = parseAnswer(res.status, await res.text());
      return { elements, host };
    } catch (err) {
      last = err;
      console.warn(`  ${host}: ${err.name === 'TimeoutError' ? 'no answer in time' : err.message}`);
      await sleep(3000);
    }
  }
  throw last;
}

// Returns true when the city's pack is up to date afterwards.
async function updateCity(city, { force, today, extract }) {
  const file = path.join(ROOT, 'data/cities', city.id + '.json');
  let old = null;
  try { old = JSON.parse(await readFile(file, 'utf8')); } catch {}
  try {
    const { elements, host } = extract ? { elements: inBox(extract, city), host: 'extract' } : await overpass(query(city));
    const places = buildPlaces(city, elements);
    const n = count(places), before = count(old?.places);
    if (!n) throw new Error('no places returned');
    if (!force && before > 20 && n < before / 2) throw new Error(`only ${n} places, was ${before}; kept the old pack (use --force to accept)`);
    if (old && JSON.stringify(old.places) === JSON.stringify(places)) { console.log(`  unchanged, ${n} places (${host})`); return true; }
    await writeFile(file, serialize({ id: city.id, updated: today, source: '© OpenStreetMap contributors, ODbL 1.0', places }));
    console.log(`  wrote ${n} places, was ${before} (${host})`);
    return true;
  } catch (err) {
    console.warn(`  failed: ${err.message}`);
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2), force = args.includes('--force'), fromAt = args.indexOf('--from');
  const from = fromAt >= 0 ? args[fromAt + 1] : null;
  if (fromAt >= 0 && (!from || from.startsWith('--'))) throw new Error('--from needs a file made by scripts/extract_places.py');
  const only = args.filter((a, i) => !a.startsWith('--') && (fromAt < 0 || i !== fromAt + 1));
  const all = JSON.parse(await readFile(path.join(ROOT, 'data/cities.config.json'), 'utf8'));
  const unknown = only.filter((id) => !all.some((c) => c.id === id));
  if (unknown.length) throw new Error(`Not in data/cities.config.json: ${unknown.join(', ')}`);
  const cities = all.filter((c) => !only.length || only.includes(c.id));
  await mkdir(path.join(ROOT, 'data/cities'), { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  const extract = from ? parseExtract(await readFile(from, 'utf8')) : null;
  if (extract) console.log(`Extract: ${extract.length} places in ${from}`);

  let todo = cities;
  for (let pass = 0; todo.length; pass++) {
    const failed = [];
    for (const [i, city] of todo.entries()) {
      if (i && !extract) await sleep(5000);
      console.log(`${city.id}: ${extract ? 'reading the extract' : 'querying OpenStreetMap'}`);
      if (!(await updateCity(city, { force, today, extract }))) failed.push(city);
    }
    todo = failed;
    if (!todo.length || extract || pass >= RETRY_PAUSES_MS.length) break;
    console.log(`\n${todo.length} of ${cities.length} failed. Waiting ${RETRY_PAUSES_MS[pass] / 60000} minutes before trying them again.\n`);
    await sleep(RETRY_PAUSES_MS[pass]);
  }

  if (todo.length) {
    const names = todo.map((c) => c.id).join(' ');
    // Shows up as a warning on the workflow run page.
    console.log(`::warning title=City packs not updated::${names}. ${extract ? 'See the log for the reason.' : 'The OpenStreetMap servers did not answer. Run the workflow again later with these city ids.'}`);
    console.log(`\nNot updated: ${names}`);
  }
  console.log(`Updated or confirmed: ${cities.length - todo.length} of ${cities.length}`);
  if (todo.length === cities.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message || e); process.exit(1); });
