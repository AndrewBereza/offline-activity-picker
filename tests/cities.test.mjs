// The elements below are invented test input in the shape Overpass returns. They are not real places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, buildPlaces, serialize, count, query } from '../scripts/update-cities.mjs';

const city = { id: 'testville', lat: 50, lon: 30, radius_km: 5 };
const elements = [
  { type: 'node', id: 1, lat: 50.001, lon: 30.001, tags: { amenity: 'library', name: 'Тестова бібліотека', 'name:en': 'Test Library', 'addr:street': 'вулиця Тестова', 'addr:housenumber': '1', opening_hours: 'Mo-Fr 10:00-18:00', website: 'example.org/library' } },
  { type: 'way', id: 2, center: { lat: 50.02, lon: 30.02 }, tags: { leisure: 'park', name: 'Тестовий парк' } },
  { type: 'node', id: 3, lat: 50.01, lon: 30.01, tags: { amenity: 'library' } },
  { type: 'node', id: 4, lat: 50.003, lon: 30.003, tags: { leisure: 'sports_centre', sport: 'swimming;fitness', name: 'Тестовий басейн' } },
  { type: 'node', id: 5, lat: 50.004, lon: 30.004, tags: { leisure: 'swimming_pool', sport: 'swimming', access: 'private', name: 'Приватний басейн' } },
  { type: 'node', id: 6, lat: 50.005, lon: 30.005, tags: { leisure: 'pitch', sport: 'table_tennis' } },
  { type: 'node', id: 7, lat: 50.0010, lon: 30.0010, tags: { amenity: 'library', name: 'Тестова бібліотека' } },
  { type: 'node', id: 8, lat: 50.2, lon: 30.2, tags: { amenity: 'library', name: 'Далека бібліотека', website: 'javascript:alert(1)' } },
  { type: 'node', id: 9, lat: 50.006, lon: 30.006, tags: { amenity: 'cafe', name: 'Тестова кав’ярня' } }
];

test('classify maps tags to categories', () => {
  assert.equal(classify({ tourism: 'museum' }), 'museum');
  assert.equal(classify({ leisure: 'fitness_centre', sport: 'climbing' }), 'climbing');
  assert.equal(classify({ leisure: 'garden' }), null);
  assert.equal(classify({ amenity: 'cafe' }), null);
  assert.equal(classify({ amenity: 'library', access: 'private' }), null);
});

test('buildPlaces keeps named public places, nearest first', () => {
  const places = buildPlaces(city, elements);
  assert.deepEqual(Object.keys(places), ['library', 'pool', 'table_tennis', 'park']);
  assert.deepEqual(places.library.map((p) => p.n), ['Тестова бібліотека', 'Далека бібліотека']);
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
  const many = Array.from({ length: 60 }, (_, i) => ({ type: 'node', id: 100 + i, lat: 50 + i / 1000, lon: 30, tags: { tourism: 'museum', name: 'Музей ' + i } }));
  assert.equal(buildPlaces(city, many, 40).museum.length, 40);
});

test('serialize round-trips and the query names the city centre', () => {
  const pack = { id: 'testville', updated: '2026-01-01', source: 'test', places: buildPlaces(city, elements) };
  assert.deepEqual(JSON.parse(serialize(pack)), pack);
  assert.match(query(city), /around:5000,50,30/);
});
