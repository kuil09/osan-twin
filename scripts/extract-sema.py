"""Read a South Korea Geofabrik extract locally. No API or local service key.
Usage: python extract-sema.py south-korea-latest.osm.pbf west.json
Dependency: osmium 4.4.0
"""
from pathlib import Path
import json
import sys
import osmium

def extract(source):
    paths = []
    ways = osmium.FileProcessor(source).with_locations("sparse_mem_array").with_filter(
        osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(
        osmium.filter.KeyFilter("highway", "building", "landuse"))
    for way in ways:
        if not way.nodes or not way.nodes[0].location.valid():
            continue
        # Keep complete ways around the seam, including long highway sections.
        lon, lat = way.nodes[0].lon, way.nodes[0].lat
        if not (126.955 < lon < 127.045 and 37.13 < lat < 37.215) and \
                way.tags.get('highway') not in ('motorway','motorway_link'):
            continue
        geo = [[p.lon, p.lat] for p in way.nodes if p.location.valid()]
        highway = way.tags.get("highway") in ("motorway","motorway_link")
        if len(geo) != len(way.nodes) or not any(
                126.982 < x < 127.011 and (37.094 if highway else 37.155) < y < 37.199
                for x,y in geo):
            continue
        keys = {"highway", "building", "building:levels", "height", "landuse", "name",
                "bridge", "tunnel", "maxspeed", "oneway", "ref", "layer"}
        paths.append(dict(id=way.id, geometry=geo, tags={k:v for k,v in way.tags if k in keys}))
    return {"asOf": ways.header.get("osmosis_replication_timestamp"), "ways": paths}


if __name__ == "__main__":
    result = extract(sys.argv[1])
    Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False))
    print(result["asOf"], len(result["ways"]))
