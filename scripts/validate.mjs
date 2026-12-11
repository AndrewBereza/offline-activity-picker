#!/usr/bin/env node
// Checks data/activities.json, data/cities.config.json and data/cities/*.json. Exits 1 on any error.
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { CATEGORIES, readCities } from './update-cities.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const KINDS = ['make', 'move', 'explore', 'people', 'fix', 'calm', 'learn'];
const NEEDS = ['daylight', 'dry', 'power', 'light'];
const ONLY = ['dark', 'rain'];
const TAGS = ['nostalgia'];
const LANGS = ['uk', 'en'];
const REQUIRED_LANG = 'uk';
const subset = (list, of) => Array.isArray(list) && list.every((x) => of.includes(x));

export function checkActivities(list) {
  const errors = [], ids = new Set();
  if (!Array.isArray(list)) return ['activities.json must be an array'];
  for (const a of list) {
    const at = (msg) => errors.push(`${a && a.id ? a.id : '(no id)'}: ${msg}`);
    if (!a || typeof a.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id)) { at('id must be lowercase letters, digits and hyphens'); continue; }
    if (ids.has(a.id)) at('duplicate id');
    ids.add(a.id);
    if (LANGS.includes(a.id)) at('id cannot be a language code');
    if (!KINDS.includes(a.kind)) at(`kind must be one of ${KINDS.join(', ')}`);
    if (!subset(a.time, [1, 2, 3]) || !a.time.length) at('time must list some of 1, 2, 3');
    if (typeof a.who !== 'string' || !/^[spgk]+$/.test(a.who)) at('who must be letters from s, p, g, k');
    if (!['i', 'o'].includes(a.where)) at('where must be "i" or "o"');
    if (!subset(a.energy, [1, 2, 3]) || !a.energy.length) at('energy must list some of 1, 2, 3');
    if (![0, 1, 2].includes(a.cost)) at('cost must be 0, 1 or 2');
    if (!subset(a.needs, NEEDS)) at(`needs must be from ${NEEDS.join(', ')}`);
    if (!subset(a.only, ONLY)) at(`only must be from ${ONLY.join(', ')}`);
    if (!subset(a.places, CATEGORIES)) at(`places must be from ${CATEGORIES.join(', ')}`);
    if (a.tags !== undefined && !subset(a.tags, TAGS)) at(`tags must be from ${TAGS.join(', ')}`);
    // Ukrainian is required. English is not shown on the site for now, so it is optional,
    // but when present it must be complete.
    for (const lang of LANGS) {
      if (lang !== REQUIRED_LANG && a[lang] === undefined) continue;
      for (const f of ['title', 'need', 'first']) {
        const v = a[lang] && a[lang][f];
        if (typeof v !== 'string' || !v.trim()) at(`missing ${lang}.${f}`);
      }
    }
  }
  return errors;
}

// Every company and place answer must have something free that needs nothing special.
export function checkCoverage(list) {
  const errors = [];
  for (const who of 'spgk') for (const where of 'io') {
    const n = list.filter((a) => a.who.includes(who) && a.where === where && a.cost === 0 && !a.only.length).length;
    if (n < 3) errors.push(`only ${n} free activities for who=${who}, where=${where}`);
  }
  return errors;
}

// A hobby is a path of at least three existing activities.
export function checkHobbies(list, activities) {
  const errors = [], ids = new Set(), known = new Set(activities.map((a) => a.id));
  if (!Array.isArray(list)) return ['hobbies.json must be an array'];
  for (const h of list) {
    if (!h || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(h.id || '')) { errors.push('hobby id must be lowercase letters, digits and hyphens'); continue; }
    if (ids.has(h.id)) errors.push(`${h.id}: duplicate hobby`);
    ids.add(h.id);
    if (!h.uk || typeof h.uk.title !== 'string' || !h.uk.title.trim()) errors.push(`${h.id}: missing uk.title`);
    if (!Array.isArray(h.steps) || h.steps.length < 3) { errors.push(`${h.id}: needs at least three steps`); continue; }
    if (new Set(h.steps).size !== h.steps.length) errors.push(`${h.id}: a step is listed twice`);
    for (const step of h.steps) if (!known.has(step)) errors.push(`${h.id}: no activity called ${step}`);
  }
  return errors;
}

export function checkCityConfig(list) {
  const errors = [], ids = new Set();
  if (!Array.isArray(list)) return ['cities.config.json must be an array'];
  for (const c of list) {
    if (!c || !/^[a-z0-9-]+$/.test(c.id || '')) { errors.push('city id must be lowercase letters, digits and hyphens'); continue; }
    if (ids.has(c.id)) errors.push(`${c.id}: duplicate city`);
    ids.add(c.id);
    if (!c.en || !c.uk) errors.push(`${c.id}: needs "en" and "uk" names`);
    if (typeof c.lat !== 'number' || typeof c.lon !== 'number') errors.push(`${c.id}: needs numeric lat and lon`);
    if (!(c.radius_km > 0 && c.radius_km <= 25)) errors.push(`${c.id}: radius_km must be between 0 and 25`);
  }
  return errors;
}

export function checkPack(pack, name) {
  const errors = [];
  if (!pack || typeof pack.places !== 'object') return [`${name}: no places`];
  for (const [cat, list] of Object.entries(pack.places)) {
    if (!CATEGORIES.includes(cat)) errors.push(`${name}: unknown category ${cat}`);
    for (const p of list) {
      if (typeof p.lat !== 'number' || typeof p.lon !== 'number') errors.push(`${name}: place without coordinates in ${cat}`);
      if (p.w && !/^https?:\/\//.test(p.w)) errors.push(`${name}: bad website ${p.w}`);
    }
  }
  return errors;
}

async function main() {
  const read = async (f) => JSON.parse(await readFile(path.join(ROOT, f), 'utf8'));
  const acts = await read('data/activities.json'), cfg = (await readCities()).all;
  const hobbies = await read('data/hobbies.json');
  const errors = [...checkActivities(acts), ...checkCoverage(acts), ...checkHobbies(hobbies, acts), ...checkCityConfig(cfg)];
  const files = (await readdir(path.join(ROOT, 'data/cities')).catch(() => [])).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    if (!cfg.some((c) => c.id + '.json' === f)) errors.push(`data/cities/${f}: no such city in cities.config.json or cities.auto.json`);
    errors.push(...checkPack(await read('data/cities/' + f), f));
  }
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`OK: ${acts.length} activities, ${hobbies.length} hobbies, ${cfg.length} cities configured, ${files.length} city packs`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
