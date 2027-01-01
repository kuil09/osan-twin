"""python3 scripts/build-home-addresses.py 상가정보_20260930.zip 승강기설치건물_20251212.csv

소상공인시장진흥공단 상가(상권)정보 https://www.data.go.kr/data/15083033/fileData.do
한국승강기안전공단 승강기 설치 건물 좌표 https://www.data.go.kr/data/15156424/fileData.do
Read the unmodified ZIP and CSV locally. Keep building addresses only, never unit or shop details.
"""
from collections import defaultdict
from datetime import date
import calendar
import csv
import io
import json
import math
from pathlib import Path
import re
import sys
import zipfile

LIB = Path(__file__).resolve().parents[1] / "src/lib"


def in_ring(ring, x, y):
    inside = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > y) != (d > y) and x < a + (y-b)*(c-a)/(d-b):
            inside = not inside
        a, b = c, d
    return inside


def districts():
    data = json.loads((LIB / "map/district-boundaries.json").read_text(encoding="utf8"))
    for area in data["features"]:
        for outer, *holes in area["geometry"]["coordinates"]:
            xs, ys = zip(*outer)
            yield min(xs), min(ys), max(xs), max(ys), area["properties"]["name"], outer, holes


def district(areas, x, y):
    for west, south, east, north, name, outer, holes in areas:
        if (west <= x <= east and south <= y <= north and in_ring(outer, x, y)
                and not any(in_ring(h, x, y) for h in holes)):
            return name
    return None


def number(main, sub):
    return str(int(main)) + ("-" + str(int(sub)) if sub and int(sub) else "")


def build(source, lifts):
    grouped = defaultdict(set)
    with zipfile.ZipFile(source) as archive:
        member, = [p for p in archive.namelist() if re.search(r"_경기_\d{6}\.csv$", p)]
        month = re.search(r"_(\d{6})\.csv$", member)[1]
        # Public quarterly snapshots are dated the last day of the reference month.
        year, m = int(month[:4]), int(month[4:])
        as_of = date(year, m, calendar.monthrange(year, m)[1]).isoformat()
        with archive.open(member) as data:
            reader = csv.reader(io.TextIOWrapper(data, encoding="utf-8-sig", newline=""))
            header = next(reader)
            city = header.index("시군구코드")
            cols = [header.index(k) for k in
                    "도로명 건물본번지 건물부번지 법정동명 대지구분명 지번본번지 지번부번지 경도 위도".split()]
            for row in reader:
                if not row or row[city] != "41370":
                    continue
                street, main, sub, dong, kind, lot, part, lon, lat = (row[i] for i in cols)
                if not re.fullmatch(r"경기도 오산시 [가-힣0-9ㆍ.]+[로길]", street) or not main or not lon or not lat:
                    continue
                road = street.removeprefix("경기도 오산시 ") + " " + number(main, sub)
                land = dong + " " + ("산" if kind == "산" else "") + number(lot, part) if lot else dong
                grouped[road].add((round(float(lon), 6), round(float(lat), 6), land))

    # Augment gaps only. Never substitute an older address for a recently
    # reported but ambiguous one. Match whole street numbers, without units.
    commercial = set(grouped)
    building = re.compile(
        r"경기(?:도)?\s*오산시\s+([가-힣0-9.ㆍ]+[로길])\s*(\d+(?:-\d+)?)"
        r"\s*(?:[(]\s*([가-힣]+동).*?[)])?\s*")
    with Path(lifts).open(encoding="utf-8-sig", newline="") as data:
        for row in csv.DictReader(data):
            match = building.fullmatch(row["건물주소"].strip())
            if not match:
                continue
            street, no, local = match.groups()
            road = street + " " + no
            if road in commercial or not row["경도"] or not row["위도"]:
                continue
            grouped[road].add((round(float(row["경도"]), 6), round(float(row["위도"]), 6), local or ""))

    areas = list(districts())
    rows = []
    for road, points in sorted(grouped.items()):
        # Prefer a real point near the centre. Do not average entrances across
        # a road or move an address to a different district to make it fit.
        positions = sorted(set((x, y) for x, y, _ in points))
        def distance(a, b):
            return math.hypot((a[0]-b[0])*88700, (a[1]-b[1])*110540)
        center = min(positions, key=lambda p: sum(distance(p, q) for q in positions))
        x, y = center
        admin = district(areas, x, y)
        if not admin or any(distance(center, p) > 80 for p in positions):
            continue
        lots = {land for _, _, land in points}
        land = min(lots) if len(lots) == 1 else min(lots).partition(" ")[0]
        rows.append(dict(road=road, lot=land, dong=admin, lon=x, lat=y))
    if len(rows) < 4500:
        raise ValueError("Unexpected drop in the number of Osan addresses")
    out = LIB / "home-addresses.json"
    out.write_text(json.dumps(dict(shopsAsOf=as_of, liftsAsOf="2025-12-12", rows=rows), ensure_ascii=False, separators=(",", ":")) + "\n",
                   encoding="utf8")
    print(as_of, sum(r["road"] in commercial for r in rows), "commercial data,",
          sum(r["road"] not in commercial for r in rows), "elevator data,", len(rows), "usable points")


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2])
