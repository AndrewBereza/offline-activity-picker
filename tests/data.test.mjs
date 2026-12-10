import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkActivities, checkCoverage, checkCityConfig } from '../scripts/validate.mjs';

const read = async (f) => JSON.parse(await readFile(new URL('../' + f, import.meta.url), 'utf8'));

test('activities are valid and complete in both languages', async () => {
  assert.deepEqual(checkActivities(await read('data/activities.json')), []);
});

test('every company and place answer has free activities', async () => {
  assert.deepEqual(checkCoverage(await read('data/activities.json')), []);
});

test('city config is valid', async () => {
  assert.deepEqual(checkCityConfig(await read('data/cities.config.json')), []);
});

test('the checker catches a broken activity', () => {
  const errors = checkActivities([{ id: 'Bad Id' }, { id: 'ok', kind: 'nope', time: [], who: 'x', where: 'z', energy: [9], cost: 5, needs: ['sun'], only: [], places: ['pub'], en: {}, uk: {} }]);
  assert.ok(errors.length > 8);
});
