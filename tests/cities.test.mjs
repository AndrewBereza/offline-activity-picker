// The elements below are invented test input in the shape Overpass returns. They are not real places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, buildPlaces, serialize, count, query, bbox, parseAnswer, parseExtract, inBox, translit, slug, radiusFor, autoCities, serializeCities } from '../scripts/update-cities.mjs';

const city = { id: 'testville', lat: 50, lon: 30, radius_km: 5 };
const elements = [
  { type: 'node', id: 1, lat: 50.001, lon: 30.001, tags: { amenity: 'library', name: 'Тестова бібліотека', 'name:en': 'Test Library', 'addr:street': 'вулиця Тестова', 'addr:housenumber': '1', opening_hours: 'Mo-Fr 10:00-18:00', website: 'example.org/library' } },
  { type: 'way', id: 2, center: { lat: 50.02, lon: 30.02 }, tags: { leisure: 'park', name: 'Тестовий парк' } },
  { type: 'node', id: 3, lat: 50.01, lon: 30.01, tags: { amenity: 'library' } },
  { type: 'node', id: 4, lat: 50.003, lon: 30.003, tags: { leisure: 'sports_centre', sport: 'swimming;fitness', name: 'Тестовий басейн' } },
  { type: 'node', id: 5, lat: 50.004, lon: 30.004, tags: { leisure: 'swimming_pool', sport: 'swimming', access: 'private', name: 'Приватний басейн' } },
  { type: 'node', id: 6, lat: 50.005, lon: 30.005, tags: { leisure: 'pitch', sport: 'table_tennis' } },
  { type: 'node', id: 7, lat: 50.0010, lon: 30.0010, tags: { amenity: 'library', name: 'Тестова бібліотека' } },
  { type: 'node', id: 8, lat: 50.008, lon: 30.008, tags: { amenity: 'library', name: 'Друга бібліотека', website: 'javascript:alert(1)' } },
  { type: 'node', id: 9, lat: 50.006, lon: 30.006, tags: { amenity: 'cafe', name: 'Тестова кав’ярня' } },
  { type: 'node', id: 10, lat: 50.2, lon: 30.2, tags: { amenity: 'library', name: 'Далека бібліотека' } }
];

test('classify maps tags to categories', () => {
  assert.equal(classify({ tourism: 'museum' }), 'museum');
  assert.equal(classify({ leisure: 'fitness_centre', sport: 'climbing' }), 'climbing');
  assert.equal(classify({ leisure: 'garden' }), null);
  assert.equal(classify({ amenity: 'cafe' }), null);
  assert.equal(classify({ amenity: 'library', access: 'private' }), null);
});

test('buildPlaces keeps named public places inside the radius, nearest first', () => {
  const places = buildPlaces(city, elements);
  assert.deepEqual(Object.keys(places), ['library', 'pool', 'table_tennis', 'park']);
  assert.deepEqual(places.library.map((p) => p.n), ['Тестова бібліотека', 'Друга бібліотека']);
  assert.deepEqual(places.library[0], { n: 'Тестова бібліотека', e: 'Test Library', a: 'вулиця Тестова, 1', h: 'Mo-Fr 10:00-18:00', w: 'https://example.org/library', lat: 50.001, lon: 30.001 });
  assert.equal(places.pool.length, 1);
  assert.equal(places.table_tennis[0].n, '');
  assert.equal(count(places), 5);
});

test('websites are always http or https', () => {
  const places = buildPlaces(city, elements);
  for (const list of Object.values(places)) for (const p of list) if (p.w) assert.match(p.w, /^https?:\/\//);
  assert.equal(places.library[1].w, undefined);
});

test('the per-category cap is applied', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ type: 'node', id: 100 + i, lat: 50 + i / 10000, lon: 30, tags: { tourism: 'museum', name: 'Музей ' + i } }));
  assert.equal(buildPlaces(city, many, 40).museum.length, 40);
});

test('the query asks for a box around the city', () => {
  const [south, west, north, east] = bbox(city);
  assert.ok(south < 50 && north > 50 && west < 30 && east > 30);
  assert.ok(Math.abs(north - south - 2 * 5 / 111.32) < 0.001);
  assert.ok(east - west > north - south, 'a degree of longitude is shorter than a degree of latitude at 50° north');
  assert.ok(query(city).includes(`[bbox:${south},${west},${north},${east}]`));
  assert.ok(query(city).startsWith('[out:json][timeout:60]'));
});

test('an extract file is read line by line and cut to the city box', () => {
  const text = elements.map((el) => JSON.stringify({ type: el.type, lat: el.lat ?? el.center.lat, lon: el.lon ?? el.center.lon, tags: el.tags })).join('\n') + '\n\n';
  const all = parseExtract(text);
  assert.equal(all.length, elements.length);
  const near = inBox(all, city);
  assert.equal(near.length, elements.length - 1, 'the far library is outside the box');
  assert.deepEqual(buildPlaces(city, near), buildPlaces(city, elements));
});

test('a park mapped as a single point is left out', () => {
  const park = (type) => [{ type, lat: 50.001, lon: 30.001, tags: { leisure: 'park', name: 'Тестовий сквер' } }];
  assert.equal(count(buildPlaces(city, park('node'))), 0);
  assert.equal(count(buildPlaces(city, park('way'))), 1);
});

test('Ukrainian names become Latin ids', () => {
  assert.equal(translit('Золотоноша'), 'Zolotonosha');
  assert.equal(translit('Згурівка'), 'Zghurivka');
  assert.equal(translit('Яготин'), 'Yahotyn');
  assert.equal(translit('Кам’янець-Подільський'), 'Kamianets-Podilskyi');
  assert.equal(slug(translit('Біла Церква')), 'bila-tserkva');
  assert.deepEqual([15000, 27000, 60000, 150000, 300000].map(radiusFor), [3, 4, 5, 7, 9]);
});

test('automatic cities skip hand-written ones and tell namesakes apart', () => {
  const manual = [{ id: 'mykolaiv', lat: 46.975, lon: 31.9946 }, { id: 'kyiv', lat: 50.4501, lon: 30.5234 }];
  const town = (uk, en, lat, lon, region_uk, region_en) => ({ uk, en, lat, lon, population: 15000, region_uk, region_en });
  const auto = autoCities(manual, [
    town('Київ', 'Kyiv', 50.45, 30.5241, 'Київ', 'Kyiv'),
    town('Миколаїв', 'Mykolaiv', 49.52, 23.98, 'Львівська область', 'Lviv Oblast'),
    town('Тестоград', '', 49.78, 23.64, 'Львівська область', 'Lviv Oblast'),
    town('Тестоград', '', 49.16, 26.57, 'Хмельницька область', ''),
    town('Золотоноша', '', 49.6681, 32.0403, 'Черкаська область', 'Cherkasy Oblast')
  ]);
  assert.deepEqual(auto.map((c) => c.id), ['mykolaiv-lviv', 'testohrad-khmelnytska', 'testohrad-lviv', 'zolotonosha']);
  assert.equal(auto[0].uk, 'Миколаїв (Львівська область)');
  assert.deepEqual(auto[3], { id: 'zolotonosha', en: 'Zolotonosha', uk: 'Золотоноша', lat: 49.6681, lon: 32.0403, radius_km: 3 });
  assert.deepEqual(JSON.parse(serializeCities(auto)), auto);
});

test('serialize round-trips', () => {
  const pack = { id: 'testville', updated: '2026-01-01', source: 'test', places: buildPlaces(city, elements) };
  assert.deepEqual(JSON.parse(serialize(pack)), pack);
});

test('parseAnswer returns elements and turns error pages into readable errors', () => {
  assert.deepEqual(parseAnswer(200, '{"elements":[{"id":1}]}'), [{ id: 1 }]);
  assert.throws(() => parseAnswer(502, '<html><body><h1>502 Bad Gateway</h1></body></html>'), /HTTP 502: 502 Bad Gateway/);
  assert.throws(() => parseAnswer(200, '<?xml version="1.0"?><html><body><p><strong>Error</strong>: runtime error: open64: 2 No such file or directory</p></body></html>'), /HTTP 200: .*runtime error: open64/);
  assert.throws(() => parseAnswer(200, '{"elements":[],"remark":"runtime error: Query timed out"}'), /Query timed out/);
  assert.throws(() => parseAnswer(200, ''), /empty answer/);
  assert.throws(() => parseAnswer(429, '{"elements":[]}'), /HTTP 429/);
});
