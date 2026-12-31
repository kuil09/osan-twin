"""Offline, bounded recheck of Osan footprints. No HTTP requests or credentials.

See docs/building-heights.md. Input is the UTF-8 mart_djy_03.txt title
register, optionally filtered by |41370|, from the November 2026 bulk file.
Writes a proposal, never changes the source package.
"""
import argparse
import csv
import hashlib
import gzip
import json
import math
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path


def data(name):
    return json.loads((Path("data") / name).read_text(encoding="utf8"))


# Published mart_djy_03 column order (zero-based), 77 fields in Nov 2026.
# 0 registry PK, 5 parcel, 6 road address, 8 city, 22 wing, 23 primary flag,
# 26 building area (not total floor area), 35 use, 42 metres, 43 floors,
# 60 use approval date. No owner, shop or tenant names in output.
def rows(path):
    def selected(lines):
        for line in lines:
            if b"|41370|" not in line:
                continue
            row = line.decode("utf8").rstrip("\r\n").split("|")
            if len(row) == 77 and row[8] == "41370":
                yield row

    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive, archive.open("mart_djy_03.txt") as lines:
            yield from selected(lines)
    else:
        with path.open("rb") as lines:
            yield from selected(lines)


def address(value):
    # Include the entire secondary number. Reject unfamiliar free-form suffixes.
    match = re.fullmatch(r"(?:경기도\s*)?(?:오산시\s*)?([가-힣0-9·]+(?:로|길))\s+(\d+(?:-\d+)?)(?:$|[\s,(].*)", value.strip())
    return " ".join(match.groups()) if match else None


def tower_id(name):
    parsed = re.fullmatch(r"제?(\d{1,4})동?", name.strip())
    return parsed[1] if parsed else None


def measure(ring):
    x0, y0 = ring[0]
    points = [((x-x0)*88800, (y-y0)*111000) for x, y in ring]
    area = abs(sum(a*d-b*c for (a,b),(c,d) in zip(points,points[1:]))) / 2
    x,y = zip(*ring)
    return area, (min(x)+max(x))/2, (min(y)+max(y))/2


def inside(x, y, ring, margin=1.5):
    # Boundary points and coordinates indistinguishable from the rounded
    # polygon edge are not sufficiently precise to geocode a building.
    odd = False
    for (a,b), (c,d) in zip(ring, ring[1:]):
        if (b > y) != (d > y) and x < (c-a)*(y-b)/(d-b)+a:
            odd = not odd
        dx,dy = (c-a)*88800,(d-b)*111000
        u,v = (x-a)*88800,(y-b)*111000
        t = max(0,min(1,(u*dx+v*dy)/(dx*dx+dy*dy or 1)))
        if math.hypot(u-t*dx,v-t*dy) < margin:
            return False
    return odd


def compatible(p, rec, area, spread):
    floors, h = int(rec[43]), float(rec[42] or 0)
    return (floors > 0 and rec[35] and re.fullmatch(r"(?:19|20)\d{6}", rec[60])
            and not (p.get("fl") and p["fl"] != floors)
            and (p.get("fl_min") or 0) <= floors
            and (h == 0 or 2.35 <= h/floors <= 6)
            and (not h or p["hs"] != "overture_measured" or abs(p["h"] - h) <= max(2.5,h*.09))
            and area > 0 and 1/spread <= float(rec[26] or 0)/area <= spread)


def match(dataset, ledger, profiles, addresses):
    by_road = defaultdict(list)
    for r in ledger:
        key = address(r[6])
        if key and r[23] == "0":
            by_road[key].append(r)
    candidates = defaultdict(list)
    for apt in profiles:
        key = address(apt["address"])
        if not key or apt.get("coord_source") != "exact_road_match" or not apt.get("beopjeong_dong") or not apt.get("lat"):
            continue
        for r in by_road[key]:
            if (r[35] == "공동주택" and int(r[43]) >= 4 and tower_id(r[22])
                    and r[60] == apt["approval_date"].replace("-", "")
                    and r[5].startswith("경기도 오산시 " + apt["beopjeong_dong"] + " ")):
                candidates[tower_id(r[22])].append((apt,r))

    proposals = {}
    counts = Counter()
    geometries = {}
    for f in dataset["features"]:
        p, geom = f["properties"], f["geometry"]
        if geom["type"] != "Polygon" or len(geom["coordinates"]) != 1:
            continue
        ring = geom["coordinates"][0]
        area, lon, lat = measure(ring)
        geometries[p["id"]] = (p,ring,area,lon,lat)
        if p["c"] != "apartments" or not tower_id(p["n"]):
            continue
        nearby = []
        for apt,r in candidates[tower_id(p["n"])]:
            dist = math.hypot((apt["lon"]-lon)*88800, (apt["lat"]-lat)*111000)
            if dist <= 400:
                nearby.append((dist,r))
        if len(nearby) == 1 and nearby[0][0] <= 300:
            dist,r = nearby[0]
            if compatible(p,r,area,1.40):
                proposals[p["id"]] = (r,"apartment_complex_dong_number",round(dist))
                counts[r[0]] += 1
    # One register per building, with at least two independently corroborating
    # siblings in the same development. No nearest-only assignments.
    neighbors = Counter(address(r[6]) for r,_,_ in proposals.values() if counts[r[0]] == 1)
    proposals = {uid:v for uid,v in proposals.items() if counts[v[0][0]] == 1 and neighbors[address(v[0][6])] >= 3}
    # Match a single address, cadastral parcel and primary building. Exclude
    # complexes even if only one of their shops happens to have a coordinate.
    grid = defaultdict(set)
    premises = defaultdict(set)
    for m in addresses:
        name = address(m["도로명주소"])
        if name:
            premises[name].add((m["건물관리번호"],m["지번주소"],float(m["경도"]),float(m["위도"])))
    for name,values in premises.items():
        if len(values) != 1 or len(by_road[name]) != 1:
            continue
        r = by_road[name][0]
        code,parcel,x,y = next(iter(values))
        if not code or r[5].replace("번지","").strip() != parcel or not (126.9<x<127.2 and 37<y<37.3):
            continue
        grid[int(x*1000),int(y*1000)].add((name,x,y))
    overlaps = defaultdict(list)
    for uid, (p,ring,area,_,_) in geometries.items():
        xs, ys = zip(*ring)
        for a in range(int(min(xs)*1000),int(max(xs)*1000)+1):
            for b in range(int(min(ys)*1000),int(max(ys)*1000)+1):
                for name,x,y in grid[a,b]:
                    if inside(x,y,ring,0):
                        overlaps[uid].append((name,x,y))
    hits = Counter(key for results in overlaps.values() for key,_,_ in results)
    for uid, values in overlaps.items():
        p,ring,area,_,_ = geometries[uid]
        if len(values)!=1 or p["c"] not in {"commercial","yes","retail","office"}:
            continue
        name,x,y = values[0]
        r = by_road[name][0]
        if hits[name] == 1 and inside(x,y,ring) and compatible(p,r,area,1.25):
            proposals[uid] = (r,"address_point_in_footprint",0)
    # The original package has no register IDs. Avoid adding a second match
    # where a nearby existing record has the same plausible signature.
    reserved = set()
    for uid, (r, method, _) in proposals.items():
        p,_,_,x,y = geometries[uid]
        if p.get("rg_match"):
            continue
        for other,_,_,ox,oy in geometries.values():
            if not other.get("rg_match") or other["rg_fl"] != int(r[43]) or other["rg_use"] != r[35]:
                continue
            if other["rg_year"] not in (None, int(r[60][:4])):
                continue
            if method == "apartment_complex_dong_number" and tower_id(other["n"]) not in (None,tower_id(p["n"])):
                continue
            if math.hypot((x-ox)*88800,(y-oy)*111000) <= (180 if p["c"]=="apartments" else 45):
                reserved.add(uid)
                break
    return {k:v for k,v in proposals.items() if k not in reserved}, geometries



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("register", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("stores", type=Path)
    parser.add_argument("--base", type=Path, required=True)
    args = parser.parse_args()
    raw = args.base.read_bytes()
    if hashlib.sha256(raw).hexdigest() != "7110e8ce8f549c3150e8df0001ada3b20e9565e5d0b50999ec0329657a115cf3":
        raise ValueError("Expected the unmodified baseline from 7d0f355")
    if args.output.resolve() == Path("data").resolve():
        raise ValueError("Select a separate review directory")
    dataset = json.loads(raw)
    ledger = list(rows(args.register))
    if len(ledger) != 14592 or len({r[0] for r in ledger}) != 14592:
        raise ValueError("Check the November 2026 Osan register")
    with args.stores.open(encoding="utf-8-sig") as f:
        stores = [r for r in csv.DictReader(f) if r["시군구코드"] == "41370"]
    if len(stores) != 11316:
        raise ValueError("Check the 2026-09-30 Osan address file")
    proposals, geo = match(dataset, ledger, data("apt_profiles.json")["complexes"], stores)
    print("matched",len(proposals),Counter(geo[k][0]["hs"] for k in proposals))
    print("new",Counter(geo[k][0]["hs"] for k in proposals if not geo[k][0].get("rg_match")))
    # Geumam-dong 517: the legacy 2012 one-storey commercial attribution
    # contradicts the 16-floor footprint, and no such register exists there.
    suspect = geo["4f9f8807-20c6-4bb6-9f69-e1197c005d6b"][0]
    parcel = [r for r in ledger if r[5] == "경기도 오산시 금암동 517번지"]
    if not parcel or any(r[60].startswith("2012") and r[35] == suspect["rg_use"] for r in parcel):
        raise ValueError("Recheck Geumam-dong 517 manually")
    for k in ("rg_match","rg_fl","rg_year","rg_use"):
        del suspect[k]
    preview, used = [], set()
    for uid,(r,method,distance) in proposals.items():
        p,_,area,_,_ = geo[uid]
        floors, height = int(r[43]),float(r[42] or 0)
        if r[0] in used:
            raise ValueError("Duplicate title register "+r[0])
        used.add(r[0])
        if p.get("rg_match"):
            if p["rg_fl"] != floors or p["rg_year"] != int(r[60][:4]):
                raise ValueError("Legacy record conflict "+uid)
            continue
        preview.append([uid,address(r[6]),r[22],p["n"],p["h"],p["hs"],r[0],r[42],r[43],r[60],round(area),r[26],distance])
        p.update(rg_fl=floors,rg_use=r[35],rg_year=int(r[60][:4]),rg_match=method,rg_pk=r[0])
        # Retain an independent Overture height. A zero height in the
        # register is missing information, not a zero-height structure.
        if p["hs"] != "overture_measured":
            p.update(h=height or round(3.2*floors,1), fl=floors,
                     hs="bldrgst_height" if height else "bldrgst_floors")
            p.pop("h_est",None)
            p.pop("fl_min",None)
    dataset["height_notes"].update(
        overture_measured="Overture/OSM 기재 높이. 개별 측정 방식은 확인되지 않음.",
        bldrgst_height="국토교통부 건축HUB 표제부 기재 높이(m). 주소와 건물 윤곽 또는 아파트 단지·동 번호를 대조함.",
        rg_pk="국토교통부 건축HUB 건축물대장 표제부(2026년 11월, data.go.kr 15044720) 추가 대조분의 관리건축물대장PK. 소상공인시장진흥공단 상가정보(2026-09-30, 15083033) 및 오산시 공동주택 현황과 대조. 기존 연결분은 15134735.",
    )
    print("after",Counter(t["properties"]["hs"] for t in dataset["features"]))
    print("methods",Counter(t["properties"].get("rg_match") for t in dataset["features"]))
    print("added",Counter(("tower" if i[-1] else "address",i[5],i[7]=="0") for i in preview))
    args.output.mkdir(exist_ok=True)
    (args.output / "review.json").write_text(json.dumps(preview, ensure_ascii=False), encoding="utf8")
    result = json.dumps(dataset, ensure_ascii=False, separators=(",",":")).encode()
    (args.output / "buildings.geojson").write_bytes(result)
    print("bytes",len(result),"gzip-4",len(gzip.compress(raw,4)),len(gzip.compress(result,4)))


if __name__ == "__main__":
    main()
