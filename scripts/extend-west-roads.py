"""Merge west.json from extract-sema.py. Requires shapely 2."""
from collections import Counter
from hashlib import sha256
import json
from math import cos, hypot, radians
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1] / "data"
SEAM = 127.004722
REPLACE = {71708915, 188045939, 323260719, 323260726}


def load(name):
    return json.loads((ROOT / name).read_text())


def endpoints(feature):
    line = feature["geometry"]["coordinates"]
    return tuple(line[0]), tuple(line[-1])


def sliced(coords, junctions):
    start = 0
    for i in range(1, len(coords)):
        if i == len(coords)-1 or coords[i] in junctions:
            yield coords[start:i+1]
            start = i


def merge(source):
    from shapely.geometry import box, LineString, shape
    network = load("roads.geojson")
    b = load("terrain.json")["bounds"]
    frame = box(b["west"], b["south"], b["east"], b["north"])
    sema, = (shape(f["geometry"]) for f in load("dong_stats.json")["features"]
             if shape(f["geometry"]).bounds[0] < SEAM)
    west = sema.intersection(box(b["west"], b["south"], SEAM, b["north"]))
    assert frame.covers(sema), "Extend the display terrain first"
    old = network["features"] = [f for f in network["features"]
                                 if f["properties"].get("osm") not in REPLACE
                                 and not f["properties"].get("west")]
    connections = {frozenset(endpoints(f)) for f in old if f["properties"]["c"] != "motorway"}
    local_nodes = set().union(*connections)
    pieces, hits = [], Counter()
    for way in source["ways"]:
        highway = way["tags"].get("highway")
        if not highway:
            continue
        line = LineString(way["geometry"])
        main = highway in ("motorway", "motorway_link")
        if main:
            # Keep the whole western junction and both carriageways through
            # the frame. Southern interchanges in neighbouring cities are out.
            if line.bounds[0] >= SEAM or not line.intersects(frame):
                continue
            if highway == "motorway_link" and line.bounds[3] <= 37.162:
                continue
            clipped = line.intersection(frame)
        else:
            if not line.intersects(west):
                continue
            # Follow the city boundary, then match at the original road network's
            # precision. Don't terminate a road at the former tile edge.
            clipped = line.intersection(sema)
        for part in getattr(clipped, "geoms", [clipped]):
            if part.geom_type != "LineString" or part.length == 0:
                continue
            pts = []
            for x, y in part.coords:
                match = (round(x, 5), round(y, 5))
                point = match if not main and match in local_nodes else (x, y)
                if not pts or point != pts[-1]:
                    pts.append(point)
            if len(pts) > 1:
                hits.update(pts)
                pieces.append((way, main, pts))

    assert REPLACE.issubset(w["id"] for w, _, _ in pieces)
    junctions = {pt for pt, count in hits.items() if count >= 2} | local_nodes
    added = []
    for way, main, pts in pieces:
        tags = way["tags"]
        for coords in sliced(pts, junctions):
            if not main and frozenset((coords[0], coords[-1])) in connections:
                continue
            length = sum(hypot(111320*cos(radians((y1+y2)/2))*(x2-x1), 110540*(y2-y1))
                         for (x1,y1), (x2,y2) in zip(coords,coords[1:]))
            speed = tags.get("maxspeed", "")
            middle = LineString(coords).interpolate(.5, normalized=True)
            p = dict(n=tags.get("name", ""), st="road", c="motorway" if main else tags["highway"],
                     spd=int(speed) if speed.isdecimal() else None, len=round(length,1),
                     d="세마동" if sema.covers(middle) else "", osm=way["id"], west=True)
            if tags.get("ref"):
                p["ref"] = tags["ref"]
            if tags["highway"] == "motorway_link":
                p["link"] = True
            for flag in ("bridge", "tunnel"):
                if tags.get(flag) not in (None, "no"):
                    p[flag] = True
            added.append(dict(type="Feature", properties=p, geometry=dict(type="LineString", coordinates=coords)))
    old.extend(added)
    degree = Counter(pt for f in old for pt in endpoints(f))
    for f in added:
        f["properties"]["deg"] = sum(degree[pt] for pt in endpoints(f))
        if f["properties"].get("link"):
            assert all(degree[pt] >= 2 or pt[0] == b["west"] for pt in endpoints(f)), f["properties"]
    network["westernSource"] = {k: network["motorwaySource"][k] for k in ("attribution", "url", "license")}
    network["westernSource"].update(
        asOf=source["asOf"], via="https://download.geofabrik.de/asia/south-korea.html",
        note="west가 있는 구간은 서오산 분기점 일대 고속도로와 세마동 서쪽 일반도로를 추출해 접속점에서 분할했습니다.")
    (ROOT / "roads.geojson").write_text(json.dumps(network, ensure_ascii=False, separators=(",", ":")))
    print(len(old), "segments,", len(added), "western segments", len({f["properties"]["osm"] for f in added}), "ways")


def manifest():
    doc = load("manifest.json")
    for row in doc["files"]:
        if row["file"] in ("terrain.json", "roads.geojson"):
            blob = (ROOT / row["file"]).read_bytes()
            row.update(bytes=len(blob), size_mb=round(len(blob)/1e6,3), sha256=sha256(blob).hexdigest())
    doc["total_bytes"] = sum(f["bytes"] for f in doc["files"])
    doc["total_mb"] = round(doc["total_bytes"]/1e6,3)
    doc["max_file_mb"] = max(f["size_mb"] for f in doc["files"])
    (ROOT / "manifest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2)+"\n")


if __name__ == "__main__":
    merge(json.loads(Path(sys.argv[1]).read_text()))
    manifest()
