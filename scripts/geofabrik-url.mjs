#!/usr/bin/env node
// Prints the download address of the latest OpenStreetMap extract for a region on
// download.geofabrik.de, looked up in Geofabrik's own index so that it survives address changes.
//   node scripts/geofabrik-url.mjs ukraine
const region = process.argv[2] || 'ukraine';
const fallback = `https://download.geofabrik.de/europe/${region}-latest.osm.pbf`;
try {
  const res = await fetch('https://download.geofabrik.de/index-v1-nogeom.json', { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const index = await res.json();
  const hit = index.features.find((f) => f.properties.id === region);
  if (!hit || !hit.properties.urls || !hit.properties.urls.pbf) throw new Error(`no region "${region}" in the index`);
  console.log(hit.properties.urls.pbf);
} catch (err) {
  console.error(`Could not read the Geofabrik index (${err.message}); using the usual address.`);
  console.log(fallback);
}
