#!/usr/bin/env python3
"""Build the local map's street services from reviewed public releases.

No runtime requests. Read the national files in memory or use --directory with
original downloads kept outside the repo. See docs/service-street.md.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from decimal import Decimal
from hashlib import sha256
import io
import json
import math
from pathlib import Path
import re
import runpy
import sys
import time
from urllib.request import Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "src/lib/local-services/street.json"
CHECKED = "2027-01-02"  # Date of the pinned source review, not the time of the next build.
ICE = "15067396"
GRIT = "15114125"
YELLOW = "15139216"
CROSSINGS = "15028201"
ICE_URL = ("https://www.data.go.kr/cmm/cmm/fileDownload.do?"
           "atchFileId=FILE_000000007808242&fileDetailSn=1&insertDataPrcus=N")
ICE_SHA = "3e31762c4cfd17d326227916c43de51d5811dedff0c136529a47a418e1728fae"
# Reviewed dates, local counts, SHA-256 of header and page hashes joined by '|'.
RELEASES = {
    GRIT: ("2026-08-28", 105, "98b9c46195f6c9955a7dd500f5a853a625d8e415487c59baabac3c56972568ee"),
    YELLOW: ("2026-11-23", 25, "2f957a379599b5d72bc09241e0ee5a7edb88815d7385a1cef1cc821c016bc3c0"),
    CROSSINGS: ("2026-09-30", 1439, "99fdeb911b8b0102eee1ca40269e75c1f2afef52e53c05f9e83a0c09bf633acf"),
}
# Portal search API 15160586, useScopeCode per STD record at CHECKED.
LICENSES = {
    GRIT: "저작자표시",
    YELLOW: "저작자표시",
    CROSSINGS: "이용허락범위 제한 없음",
}
NOTES = {
    GRIT: "같은 좌표의 제설함을 한곳으로 묶었습니다. 현재 제설제 잔량은 제공되지 않습니다.",
    YELLOW: "원본의 학교명과 위치가 일치하지 않아 지번과 좌표를 사용했습니다. 가까운 학교는 직선거리로 구분합니다.",
    CROSSINGS: "옐로카펫과 가까운 횡단보도 중심점만 대조했습니다. 전국 배포본은 5만 건까지입니다.",
}
CITY_MARGIN_M = 30
ROAD_LIMIT_M = 30
CROSSING_LIMIT_M = 30

SHARED = runpy.run_path(str(ROOT / "scripts/import-daily-services.py"))
HOME = runpy.run_path(str(ROOT / "scripts/build-home-addresses.py"))
require = SHARED["require"]
Point = tuple[float, float]


def source_rows(cid, directory):
    meta, rows = SHARED["load_standard"](cid, directory)
    as_of, count, expected_hash = RELEASES[cid]
    fingerprint = sha256("|".join([meta["headerSha256"], *meta["sha256"]]).encode()).hexdigest()
    require(fingerprint == expected_hash, f"{cid} 배포본이 바뀌었습니다. 범위와 좌표를 다시 검토하세요.")
    local = [r for r in rows if r.get("제공기관코드") == "4000000"]
    require(len(local) == count, f"{cid} 오산시 제공 행 수 변경")
    for row in local:
        require(row.get("시군구명","오산시") == "오산시" and
                row.get("시도명","경기도") == "경기도" and
                any(re.match(r"^(?:경기(?:도)?\s*)?오산시(?:\s|$)", row.get(k, ""))
                    for k in ("소재지도로명주소", "소재지지번주소")) and row["데이터기준일자"] == as_of,
                f"{cid} 오산시 주소 또는 기준일 불일치")
    meta.update(provider="경기도 오산시", asOf=as_of, checked=CHECKED, local=count,
                license=LICENSES[cid], note=NOTES[cid])
    return meta, local


def ice_rows(directory):
    if directory is None:
        request = Request(ICE_URL, headers={"Accept": "text/csv,application/octet-stream",
                          "Referer": "https://www.data.go.kr/en/data/15067396/fileData.do"})
        with build_opener(SHARED["NoRedirect"]()).open(request, timeout=35) as response:
            require(response.status == 200 and response.geturl() == ICE_URL, "결빙구간 배포 파일 오류")
            payload = response.read(15_000_001)
    else:
        with (directory / f"{ICE}.csv").open("rb") as stream:
            payload = stream.read(15_000_001)
    digest = sha256(payload).hexdigest()
    require(digest == ICE_SHA, "결빙구간 배포본 변경. 도로명과 좌표를 다시 검토하세요.")
    try:
        text = payload.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = payload.decode("cp949")
    rows = list(csv.DictReader(io.StringIO(text, newline="")))
    local = [r for r in rows if "오산시" in r["대표지역"] and "오산시" in r["관리청"]]
    require((len(rows), len(local)) == (3505, 11), "결빙구간 행 수 변경")
    return {
        "id": ICE, "title": "행정안전부_상습 결빙구간", "provider": "행정안전부",
        "url": f"https://www.data.go.kr/data/{ICE}/fileData.do", "checked": CHECKED,
        "asOf": "2026-12-21", "sha256": [digest], "total": len(rows), "local": len(local),
        "license": "이용허락범위 제한 없음",
        "note": "겨울철에 자주 어는 도로의 기점과 종점을 표시합니다. 자료일은 파일 기준이며 현재 결빙 여부는 제공되지 않습니다.",
    }, local


def point(row, endpoint="") -> Point:
    key = endpoint + " {}(WGS84(4326))" if endpoint else "{}"
    return float(row[key.format("경도")]), float(row[key.format("위도")])


def key(prefix, *parts):
    token = "|".join(str(p) for p in parts)
    return prefix + "-" + sha256(token.encode()).hexdigest()[:14]


def clean(value):
    s = " ".join(value.split())
    require(len(s) <= 150 and not re.search(r"[\x00-\x1f<>@]|0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}", s),
            "공개 위치 문자열을 다시 검토하세요.")
    return s


def address(row):
    return clean(row["소재지도로명주소"] or row["소재지지번주소"])


def distance_to_edge(point, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    t = ((point[0]-a[0])*dx + (point[1]-a[1])*dz) / (dx*dx + dz*dz)
    t = max(0, min(1, t))
    return math.hypot(point[0]-a[0]-t*dx, point[1]-a[1]-t*dz)


class AppMap:
    """Use original geographic locations, not displaced 3D model positions."""

    def __init__(self):
        self.bounds = json.loads((ROOT / "data/terrain.json").read_bytes())["bounds"]
        self.areas = list(HOME["districts"]())
        b = self.bounds
        self.lon0 = b.get("originLon", (b["west"] + b["east"]) / 2)
        self.lat0 = (b["north"] + b["south"]) / 2
        self.x_scale = 111320 * math.cos(math.radians(self.lat0))
        edges = Counter()
        names = set()
        for _, _, _, _, name, outer, holes in self.areas:
            names.add(name)
            for ring in [outer, *holes]:
                require(ring[0] == ring[-1], "행정동 경계 고리가 닫혀 있지 않습니다.")
                for i, j in zip(ring, ring[1:]):
                    edges[tuple(sorted((tuple(i), tuple(j))))] += 1
        require(len(names) == 8 and set(edges.values()) == {1, 2}, "행정동 구성 변경")
        self.border = [(self.xz(i), self.xz(j)) for (i, j), n in edges.items() if n == 1 and i != j]
        self.roads = []
        for road in json.loads((ROOT / "data/roads.geojson").read_bytes())["features"]:
            if road["properties"].get("st") != "road":
                continue
            pts = [self.xz(p) for p in road["geometry"]["coordinates"]]
            self.roads.extend((a, b) for a, b in zip(pts, pts[1:]) if a != b)

    def xz(self, p):
        # src/lib/map/project.ts uses +X east and +Z south.
        return (p[0] - self.lon0) * self.x_scale, -(p[1] - self.lat0) * 110540

    def district(self, p):
        b = self.bounds
        require(b["west"] <= p[0] <= b["east"] and b["south"] <= p[1] <= b["north"], "지도 밖 좌표")
        dong = HOME["district"](self.areas, *p)
        require(dong, "오산 행정구역 밖 좌표")
        return dong

    def near_border(self, p):
        pos = self.xz(p)
        return any(distance_to_edge(pos, i, j) <= CITY_MARGIN_M for i, j in self.border)

    def road(self, p):
        pos = self.xz(p)
        d, i, j = min((distance_to_edge(pos, a, b), a, b) for a, b in self.roads)
        # Three.js rotation.y aligning the model's local X axis to the street, modulo half a turn.
        angle = math.atan2(i[1] - j[1], j[0] - i[0]) % math.pi
        return d, round(angle, 6)


def make_ice(app, rows, as_of):
    result = []
    used = set()
    for row in rows:
        name = clean(row["도로(노선)명"])
        # 구간번호 alone is not unique, even within Osan.
        sid = key("ice", row["구간번호"].strip(), name)
        start, end = point(row, "기점"), point(row, "종점")
        ends = [("기점·종점", start)] if start == end else [("기점", start), ("종점", end)]
        points, dongs = [], []
        for label, p in ends:
            dong = app.district(p)
            if app.near_border(p) or app.road(p)[0] > ROAD_LIMIT_M:
                continue
            require(p not in used, "결빙구간 위치 중복")
            used.add(p)
            if dong not in dongs:
                dongs.append(dong)
            suffix = {"기점": "start", "종점": "end", "기점·종점": "both"}[label]
            points.append({"id": f"{sid}-{suffix}", "label": label, "lat": p[1], "lon": p[0]})
        require(points, "표시할 수 있는 결빙구간 위치가 없습니다.")
        metres = int(Decimal(row["총길이(km)"]) * 1000)
        require(metres > 0, "결빙구간 연장 오류")
        result.append({
            "id": sid, "name": name, "asOf": as_of,
            "address": "경기도 오산시 " + "·".join(dongs) + " · " + clean(row["도로분류"]),
            "lat": points[0]["lat"], "lon": points[0]["lon"], "points": points, "lengthM": metres,
            "detail": "비나 눈이 그친 뒤 기온이 내려가면 노면이 다시 얼기 쉬운 구간입니다.",
        })
    require(len(used) == 19 and sum(r["lengthM"] for r in result) == 12130,
            "결빙구간 지점 수 또는 연장이 달라졌습니다.")
    return result


def make_grit(app, rows, as_of):
    groups = defaultdict(list)
    require(len({r["관리번호"] for r in rows}) == len(rows), "제설함 관리번호 중복")
    for row in rows:
        groups[point(row)].append(row)
    require(len(groups) == 86, "제설함 위치 수가 달라졌습니다.")
    result = []
    for p, group in groups.items():
        app.district(p)
        require(not app.near_border(p), "제설함 시 경계 인접")
        addresses = sorted({address(r) for r in group})
        locations = sorted({clean(r["상세위치"]) for r in group if r.get("상세위치")})
        count = len(group)
        # One landmark can appear with different spacing on the same site.
        locations = sorted({s.replace(" ", ""): s for s in reversed(locations)}.values())
        if len(locations) > 1 and "도로 옆" in locations:
            locations.remove("도로 옆")
        name = "제설함"
        if len(locations) == 1 and len(locations[0]) <= 24:
            name = locations[0] if "제설함" in locations[0] else locations[0] + " 제설함"
        if name == "도로 옆 제설함":
            dong = re.match(r"^경기도 오산시 ([가-힣]+동)\s", addresses[0])
            if dong:
                name = dong[1] + " " + name
        detail = " · ".join(locations) if len(locations) > 1 or name == "제설함" else ""
        result.append({
            "id": key("grit", *p), "name": name, "asOf": as_of,
            "address": " / ".join(addresses), "lat": p[1], "lon": p[0], "count": count,
            "detail": detail or "제설제 잔량은 현장에서 확인해 주세요.",
        })
    return result


def elementary_schools():
    schools = {}
    for feature in json.loads((ROOT / "data/facilities.geojson").read_bytes())["features"]:
        props = feature["properties"]
        if props.get("t") == "school_official" and props["n"].endswith("초등학교"):
            require(props["source_id"] == "15021148" and props["prec"] == "exact", "초등학교 좌표 출처 확인")
            schools[props["n"]] = tuple(feature["geometry"]["coordinates"])
    require(len(schools) == 27, "초등학교 위치 파일을 다시 대조하세요.")
    return schools


def school_distance(p, school):
    # Same straight-line metric as the user-selected starting point.
    x1, y1, x2, y2 = map(math.radians, (*p, *school))
    a = math.sin((y2-y1)/2)**2 + math.cos(y1)*math.cos(y2)*math.sin((x2-x1)/2)**2
    return 12_742_000 * math.asin(math.sqrt(a))


def make_yellow(app, rows, crossings, as_of):
    centres = {point(r) for r in crossings}
    require(len(centres) == 870, "횡단보도 중심점 수가 달라졌습니다.")
    for p in centres:
        app.district(p)
    projected = {q: app.xz(q) for q in centres}
    schools = elementary_schools()
    mismatches = 0
    result = []
    for row in rows:
        p = point(row)
        app.district(p)
        road_distance, angle = app.road(p)
        require(not app.near_border(p) and road_distance <= ROAD_LIMIT_M, "옐로카펫 위치 재검토 필요")
        nearest, centre = min((math.dist(app.xz(p), q), k) for k, q in projected.items())
        near = nearest <= CROSSING_LIMIT_M

        # This release pairs school + street-address columns with unrelated
        # lot + coordinate columns. Never reassign a pad to the nearest school.
        claimed = clean(row["시설명"])
        school = schools.get(claimed) or schools.get("오산" + claimed)
        require(school, "옐로카펫 원문 학교명 재검토 필요")
        mismatches += school_distance(p, school) > 500
        lot = clean(row["소재지지번주소"])
        require(re.fullmatch(r"경기도 오산시 [가-힣]+동 \d+(?:-\d+)?", lot), "옐로카펫 지번 검증 필요")
        names = sorted({clean(r["도로명"]) for r in crossings
                        if near and r["도로명"] and point(r) == centre and r["소재지지번주소"] == lot},
                       key=lambda s: (-len(s), s))
        close = sorted((round(school_distance(p, q)), n) for n, q in schools.items())
        nearby = [{"name": n, "meters": d} for d, n in close if d <= 400]
        result.append({
            "id": key("yellow", *p), "address": lot, "lat": p[1], "lon": p[0], "asOf": as_of,
            "crossingNearby": near, "crossingCoincident": p in centres,
            "crossingDistanceM": round(nearest, 2) if near else None, "roads": names,
            "nearbySchools": nearby, "roadAngle": angle,
            "detail": "노란 바닥은 어린이가 길을 건너기 전에 기다리는 공간이에요.",
        })
    require(mismatches == 24, "옐로카펫의 학교명·도로명주소 정합성 재검토 필요")
    require(sum(bool(x["roads"]) for x in result) == 22, "횡단보도 지번 대조 결과 변경")
    # Repeated street names do not identify a location. Use the lot instead.
    counts = Counter(x["roads"][0] for x in result if x["roads"] and x["crossingCoincident"])
    for item in result:
        road = item["roads"][0] if item["roads"] and item["crossingCoincident"] else ""
        label = road if counts[road] == 1 else item["address"].removeprefix("경기도 오산시 ")
        item["name"] = label + " 옐로카펫"
    require(len({r["name"] for r in result}) == len(rows), "옐로카펫 표시명 중복")
    require(sum(x["crossingNearby"] for x in result) == 23, "횡단보도 인접 집계 변경")
    require(sum(x["crossingCoincident"] for x in result) == 19, "횡단보도 좌표 일치 집계 변경")
    return result


def build(directory):
    app = AppMap()
    ice_meta, ice_rows_local = ice_rows(directory)
    ice = make_ice(app, ice_rows_local, ice_meta["asOf"])
    if directory is None:
        time.sleep(SHARED["INTERVAL"])
    grit_meta, grit_rows = source_rows(GRIT, directory)
    grit = make_grit(app, grit_rows, grit_meta["asOf"])
    yellow_meta, yellow_rows = source_rows(YELLOW, directory)
    crossing_meta, crossings = source_rows(CROSSINGS, directory)
    yellow = make_yellow(app, yellow_rows, crossings, yellow_meta["asOf"])
    records = sorted(ice + grit + yellow, key=lambda x: x["id"])
    require(len(records) == len({x["id"] for x in records}) == 122, "시설 키 또는 위치 수 불일치")
    require(all(x["name"] and x["address"] and x["detail"] for x in records), "시설 정보 누락")
    return {
        "sources": [ice_meta, grit_meta, yellow_meta, crossing_meta],
        "ice": sorted(ice, key=lambda x: x["name"]),
        "grit": sorted(grit, key=lambda x: (x["address"], x["id"])),
        "yellow": sorted(yellow, key=lambda x: x["name"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, help="저장소 밖의 기존 공식 파일만 사용")
    parser.add_argument("--check", action="store_true", help="배포본과 대조하고 저장하지 않음")
    args = parser.parse_args()
    directory = args.directory.resolve(strict=True) if args.directory else None
    if directory:
        require(directory.is_dir() and ROOT not in (directory, *directory.parents),
                "국가 원본은 저장소 외부에서만 읽습니다.")
    result = build(directory)
    payload = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.check:
        require(TARGET.read_text(encoding="utf8") == payload, "street.json과 배포본 불일치")
    else:
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        TARGET.write_text(payload, encoding="utf8")
    print("오산시 결빙 11구간 19지점 · 제설함 105개 86지점 · 옐로카펫 25곳 중 횡단보도 인접 23곳")


if __name__ == "__main__":
    main()
