#!/usr/bin/env python3
"""Pick the places the city packs need out of an OpenStreetMap extract.

Reads a .osm.pbf file (for example the Ukraine extract from download.geofabrik.de) and writes
one JSON object per line: {"type", "lat", "lon", "tags"}. That is the shape the Overpass API
returns, so scripts/update-cities.mjs can use either source.

    pip install osmium
    python scripts/extract_places.py ukraine.osm.pbf places.jsonl

The selection below must stay in step with query() and classify() in scripts/update-cities.mjs.
"""
import json
import sys

import osmium

AMENITY = {"library", "theatre", "arts_centre", "community_centre", "marketplace", "animal_shelter"}
TOURISM = {"museum", "gallery", "viewpoint", "zoo"}
LEISURE = {"ice_rink", "hackerspace", "bowling_alley", "sauna"}
SPORT_VENUES = {"sports_centre", "sports_hall", "fitness_centre", "swimming_pool"}
SHOP = {"second_hand", "charity", "books"}
KEYS = ("amenity", "tourism", "leisure", "shop", "sport")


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


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    count = 0
    with open(sys.argv[2], "w", encoding="utf-8") as out:
        for place in places(sys.argv[1]):
            out.write(json.dumps(place, ensure_ascii=False) + "\n")
            count += 1
    print(f"Wrote {count} places to {sys.argv[2]}")
    if count == 0:
        sys.exit("No places found: is this the right file?")


if __name__ == "__main__":
    main()
