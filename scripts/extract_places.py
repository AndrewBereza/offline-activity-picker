#!/usr/bin/env python3
"""Pick the places and the towns the city packs need out of an OpenStreetMap extract.

Reads a .osm.pbf file (for example the Ukraine extract from download.geofabrik.de) and writes:

  places.jsonl  one place per line: {"type", "lat", "lon", "tags"}. That is the shape the
                Overpass API returns, so scripts/update-cities.mjs can use either source.
  towns.jsonl   (optional) one town per line, chosen by data/cities.policy.json: every city and
                town above a population threshold, outside the regions the policy leaves out.

    pip install osmium
    python scripts/extract_places.py ukraine.osm.pbf places.jsonl [towns.jsonl]

The place selection must stay in step with query() and classify() in scripts/update-cities.mjs.
"""
import json
import math
import os
import re
import sys

import osmium

AMENITY = {"library", "theatre", "arts_centre", "community_centre", "marketplace", "animal_shelter"}
TOURISM = {"museum", "gallery", "viewpoint", "zoo"}
LEISURE = {"ice_rink", "hackerspace", "bowling_alley", "sauna"}
SPORT_VENUES = {"sports_centre", "sports_hall", "fitness_centre", "swimming_pool"}
SHOP = {"second_hand", "charity", "books"}
KEYS = ("amenity", "tourism", "leisure", "shop", "sport")
POLICY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cities.policy.json")


def wanted(tags, is_node):
    leisure = tags.get("leisure")
    sport = tags.get("sport", "")
    if tags.get("amenity") in AMENITY or tags.get("tourism") in TOURISM or tags.get("shop") in SHOP:
        return True
    if leisure in LEISURE or "table_tennis" in sport:
        return True
    if leisure in SPORT_VENUES and ("swimming" in sport or "climbing" in sport):
        return True
    if leisure == "park" and not is_node and tags.get("name"):
        return True
    if leisure == "garden" and tags.get("garden:type") == "botanical":
        return True
    return False


def centre(points):
    """Middle of the bounding box, like Overpass "out center"."""
    lats = [p[0] for p in points]
    lons = [p[1] for p in points]
    if not lats:
        return None
    return (min(lats) + max(lats)) / 2, (min(lons) + max(lons)) / 2


def places(path):
    key_filter = osmium.filter.KeyFilter(*KEYS)
    reader = osmium.FileProcessor(path).with_areas(key_filter).with_filter(key_filter)
    for obj in reader:
        tags = {tag.k: tag.v for tag in obj.tags}
        if obj.is_node():
            kind, spot = "node", (obj.lat, obj.lon)
        elif obj.is_way():
            kind = "way"
            spot = centre([(n.lat, n.lon) for n in obj.nodes if n.location.valid()])
        elif obj.is_area():
            if obj.from_way():
                continue  # already seen as a way
            kind = "relation"
            spot = centre([(n.lat, n.lon) for ring in obj.outer_rings() for n in ring if n.location.valid()])
        else:
            continue
        if spot is None or not wanted(tags, kind == "node"):
            continue
        yield {"type": kind, "lat": round(spot[0], 6), "lon": round(spot[1], 6), "tags": tags}


# ---- towns -------------------------------------------------------------------------------------

def population(text):
    digits = re.sub(r"\D", "", text or "")
    return int(digits) if digits else None


def km(lat1, lon1, lat2, lon2):
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return math.hypot(x, y) * 6371


def segment_km(lat, lon, a, b):
    """Distance from a point to the line between two border points, on a flat local map."""
    kx, ky = 111.32 * math.cos(math.radians(lat)), 110.57
    ax, ay = (a[1] - lon) * kx, (a[0] - lat) * ky
    bx, by = (b[1] - lon) * kx, (b[0] - lat) * ky
    dx, dy = bx - ax, by - ay
    length = dx * dx + dy * dy
    t = 0.0 if length == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length))
    return math.hypot(ax + t * dx, ay + t * dy)


def inside(lat, lon, ring):
    """Ray casting. Good enough at this scale without map projections."""
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        yi, xi = ring[i]
        yj, xj = ring[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


class Region:
    def __init__(self, tags, rings):
        self.code = tags.get("ISO3166-2", "")
        self.uk = tags.get("name:uk") or tags.get("name", "")
        self.en = tags.get("name:en", "")
        self.rings = rings
        lats = [p[0] for ring in rings for p in ring]
        lons = [p[1] for ring in rings for p in ring]
        self.box = (min(lats), min(lons), max(lats), max(lons))

    def contains(self, lat, lon):
        south, west, north, east = self.box
        if not (south <= lat <= north and west <= lon <= east):
            return False
        return any(inside(lat, lon, ring) for ring in self.rings)

    def within(self, lat, lon, limit_km):
        """True if the point is inside, or closer than limit_km to the border."""
        south, west, north, east = self.box
        pad = limit_km / 111.0
        if not (south - pad <= lat <= north + pad and west - 2 * pad <= lon <= east + 2 * pad):
            return False
        if self.contains(lat, lon):
            return True
        for ring in self.rings:
            thin = ring[::3] + [ring[0]]  # every third point is plenty for a 40 km question
            for a, b in zip(thin, thin[1:]):
                if segment_km(lat, lon, a, b) < limit_km:
                    return True
        return False


def read_towns_and_regions(path):
    reader = (osmium.FileProcessor(path)
              .with_areas(osmium.filter.TagFilter(("admin_level", "4")))
              .with_filter(osmium.filter.KeyFilter("place", "admin_level")))
    found, regions = [], []
    for obj in reader:
        if obj.is_node():
            tags = obj.tags
            if tags.get("place") not in ("city", "town"):
                continue
            name = tags.get("name:uk") or tags.get("name")
            if not name:
                continue
            found.append({"uk": name, "en": tags.get("name:en", ""), "lat": round(obj.lat, 5), "lon": round(obj.lon, 5),
                          "place": tags.get("place"), "population": population(tags.get("population"))})
        elif obj.is_area():
            tags = obj.tags
            if tags.get("boundary") != "administrative" or tags.get("admin_level") != "4":
                continue
            rings = [[(n.lat, n.lon) for n in ring if n.location.valid()] for ring in obj.outer_rings()]
            rings = [ring for ring in rings if len(ring) > 3]
            if rings:
                regions.append(Region({tag.k: tag.v for tag in tags}, rings))
    return found, regions


def choose_towns(found, regions, policy):
    """Applies data/cities.policy.json. Returns (accepted towns, {reason: [names]})."""
    minimum = policy.get("min_population", 10000)
    skip_regions = set(policy.get("skip_regions", []))
    skip_towns = set(policy.get("skip_towns", []))
    buffer_km = policy.get("buffer_km", 0)
    country = policy.get("country_prefix", "UA-")
    closed = [r for r in regions if r.code in skip_regions]
    accepted, skipped = [], {}

    def skip(reason, town):
        skipped.setdefault(reason, []).append(town["uk"])

    for town in found:
        size = town["population"]
        if size is None and town["place"] != "city":
            continue  # a town with no population figure: cannot tell its size
        if size is not None and size < minimum:
            continue
        home = [r for r in regions if r.contains(town["lat"], town["lon"])]
        codes = [r.code for r in home if r.code]
        if not codes:
            skip("no region found", town)
        elif any(code in skip_regions or not code.startswith(country) for code in codes):
            skip("in a region the policy leaves out", town)
        elif town["uk"] in skip_towns:
            skip("named in skip_towns", town)
        elif buffer_km and any(r.within(town["lat"], town["lon"], buffer_km) for r in closed):
            skip(f"within {buffer_km} km of such a region", town)
        else:
            region = next(r for r in home if r.code)
            accepted.append({**town, "region_code": region.code, "region_uk": region.uk, "region_en": region.en})
    return accepted, skipped


def write_towns(src, dst):
    with open(POLICY_FILE, encoding="utf-8") as f:
        policy = json.load(f)
    found, regions = read_towns_and_regions(src)
    codes = sorted(r.code or "?" for r in regions)
    print(f"Towns: {len(found)} cities and towns, {len(regions)} regions: {' '.join(codes)}")
    missing = [code for code in policy.get("skip_regions", []) if code not in codes]
    if missing:
        print(f"::warning title=Regions not found in the extract::{' '.join(missing)}. Their borders could not be used.")
    accepted, skipped = choose_towns(found, regions, policy)
    with open(dst, "w", encoding="utf-8") as out:
        for town in sorted(accepted, key=lambda t: (t["uk"], t["region_code"])):
            out.write(json.dumps(town, ensure_ascii=False) + "\n")
    print(f"Wrote {len(accepted)} towns to {dst}")
    for reason, names in sorted(skipped.items()):
        print(f"  left out, {reason}: {len(names)}: {', '.join(sorted(names))}")
    if not accepted:
        sys.exit("No towns chosen: check data/cities.policy.json")


def main():
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    count = 0
    with open(sys.argv[2], "w", encoding="utf-8") as out:
        for place in places(sys.argv[1]):
            out.write(json.dumps(place, ensure_ascii=False) + "\n")
            count += 1
    print(f"Wrote {count} places to {sys.argv[2]}")
    if count == 0:
        sys.exit("No places found: is this the right file?")
    if len(sys.argv) == 4:
        write_towns(sys.argv[1], sys.argv[3])


if __name__ == "__main__":
    main()
