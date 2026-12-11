# Offline activity picker

A small, non-profit web page that helps people decide what to do with their free time away from the screen. You answer a few questions and get **one** activity, with what you need and a first step small enough to start right now.

The site is in Ukrainian, and city places cover Ukrainian cities.

English is switched off for now. The English interface text and the English activity texts are still in the repository, so it can come back with a one-line change: add `'en'` to `LANGS` in `src/index.html`, and the language switch reappears. New activities need Ukrainian text only.

## What it does

- **Six questions**: time, company, place, energy, budget, and what you feel like, including «Згадати дитинство» for nostalgic activities. The audience is adults of thirty and over.
- **Right now**: three switches for "dark outside", "bad weather" and "the power is out". Activities that cannot be done in those conditions are never suggested.
- **Learns locally**: rating an activity makes similar ones more or less likely.
- **Invite link**: a link that opens one specific activity, to send to the person you want to do it with.
- **City places**: choose a city and matching activities show real libraries, museums, parks, pools and more, from OpenStreetMap.
- **Works offline**: once opened from its own site, the page keeps working with no internet and can be installed on a phone.

## Privacy

There is no back-end. Nothing about the visitor is sent anywhere.

- Answers and ratings are stored in the visitor's browser (`localStorage`) and nowhere else.
- No accounts, cookies, analytics or third-party requests. Fonts and activities are inlined into `index.html`.
- The only download after the page loads is `cities/<id>.json`, a public static file, and only if the visitor chooses a city. The web host can see which city file was requested, as with any static file.
- Links to a place's website or map open other sites, and only when the visitor clicks them.

## Repository layout

| Path | What it is |
| --- | --- |
| `data/activities.json` | Every activity. This is the file to edit. |
| `data/cities.config.json` | The cities to build packs for: name, centre and radius. |
| `data/cities/*.json` | City packs, generated from OpenStreetMap by CI and committed here. |
| `src/index.html` | The page: markup, styles, script and interface text. |
| `src/sw.js`, `src/manifest.json`, `src/icons/` | Offline support and install metadata. |
| `scripts/build.mjs` | Builds `dist/` with activities and fonts inlined into one `index.html`. |
| `scripts/update-cities.mjs` | Rewrites the city packs, from an extract file or from the Overpass servers. |
| `scripts/extract_places.py` | Picks the places out of a downloaded OpenStreetMap extract (needs `pip install osmium`). |
| `scripts/geofabrik-url.mjs` | Finds the download address of the latest extract. |
| `scripts/validate.mjs` | Checks the data files. |
| `tests/` | Tests for the data and the city pack generator. |

There are no npm dependencies. Node 20 or newer is enough.

## Run it locally

```sh
npm test          # validate the data and run the tests
npm run build     # write dist/
npm run serve     # build, then serve dist/ at http://localhost:8080
npm run cities    # rebuild every city pack from OpenStreetMap
npm run cities -- lviv kyiv   # only these cities
```

`dist/index.html` also works when opened straight from disk, except for city places and offline mode, which need a web server.

## Hosting and CI

The site is built for GitHub Pages. In the repository settings, open **Pages** and set **Source** to **GitHub Actions**. After that:

- **Build and deploy** (`.github/workflows/deploy.yml`) checks the data on every pull request, and on `main` builds and publishes the site.
- **Update city packs** (`.github/workflows/update-cities.yml`) runs every Monday, rebuilds `data/cities/*.json` from OpenStreetMap, commits whatever changed, and the site is redeployed. It can also be started by hand from the **Actions** tab, for all cities or a few.

A city appears in the page only once its pack exists, so run **Update city packs** once after the first push.

The generator keeps the old pack if OpenStreetMap returns nothing or less than half of what was there, so a bad response cannot empty a city.

The workflow has two sources, chosen when you start it by hand:

- **extract** (the default, and what the weekly run uses). It downloads the Ukraine extract from [download.geofabrik.de](https://download.geofabrik.de), picks the places out of it with `scripts/extract_places.py`, and builds every pack from that one file. It does not depend on any query server.
- **overpass**. It asks the public Overpass servers, one small query per city. They are shared and often too busy to answer, so this is a fallback. Failed cities are retried after two and five minutes and then listed in a warning on the run page.

To do the same on your own computer:

```sh
pip install osmium
curl -L -o ukraine.osm.pbf "$(node scripts/geofabrik-url.mjs ukraine)"
python scripts/extract_places.py ukraine.osm.pbf places.jsonl
node scripts/update-cities.mjs --from places.jsonl
```

`npm run cities` without `--from` uses Overpass and needs nothing installed.

Any other static host works too: publish the contents of `dist/`.

## City packs

Each pack lists up to 40 places per category, nearest to the city centre first: libraries, museums, galleries, theatres, arts and community centres, markets, animal shelters, zoos, viewpoints, ice rinks, hackerspaces, bowling alleys, saunas, climbing gyms, pools, table tennis tables, botanical gardens, parks, second-hand shops and bookshops.

An activity shows places when its `places` field names one of those categories. The data is only as good as OpenStreetMap is for that city. To fix a wrong or missing place, edit it on [openstreetmap.org](https://www.openstreetmap.org) and the next weekly run picks it up.

To add a city, add one line to `data/cities.config.json` with its centre and radius. Pushing that change to `main` starts the update workflow, which builds the new pack and redeploys the site.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add or translate an activity.

## Credits and licences

- Code: [MIT License](LICENSE).
- Activity texts, translations and documentation: [CC BY 4.0](LICENSE-CONTENT.md). Reuse them freely, with credit.
- Places: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, under the Open Database License. The page shows this credit next to the places.
- Font: Sofia Sans Condensed, under the SIL Open Font License (`src/fonts/OFL.txt`).

[LICENSE-CONTENT.md](LICENSE-CONTENT.md) lists which licence covers which files.
