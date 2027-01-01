"""Prepare a non-destructive map overlay for addressed businesses, with the official address book.

See docs/map-data.md. --verify compares the saved file without modifying the checkout.
"""
from collections import Counter, defaultdict
from datetime import date
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener
from zipfile import ZipFile
import argparse
import json
import math
import os
import re
import runpy
import unicodedata

BASE = Path(__file__).resolve().parents[1]
HOME = runpy.run_path(str(BASE / "scripts/build-home-addresses.py"))
OUTPUT = BASE / "src/lib/map/facility-review.json"
REGISTRY = "https://openapi.gg.go.kr/FACTRYREGISTTM"
INPUTS = ("data/facilities.geojson", "src/lib/home-addresses.json", "src/lib/map/district-boundaries.json")
KINDS = {"factory", "sports_facility", "indoor_playground", "realtor", "indoor_air_facility", "goodprice_store"}
DERIVED = {"road_interpolated", "low_precision_centroid", "exact_road_match"}


def sha(data):
    return sha256(data).hexdigest()


def read(path):
    return json.loads((BASE / path).read_text(encoding="utf-8"))


def norm(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", value or ""))


def road(value):
    # Parse building numbers before removing spaces. Otherwise "100 2층" becomes "1002".
    value = re.sub(r"^(?:경기도|경기)?\s*오산시\s*", "", (value or "").strip())
    match = re.match(r"([^,()]+(?:로|길))\s*(\d+)(?:-(\d+))?", value)
    if not match:
        return ""
    name, main, sub = match.groups()
    return norm(name) + HOME["number"](main, sub)


def addresses(path):
    names = defaultdict(set)
    count = 0
    with ZipFile(path) as source, source.open("rnaddrkor_gyunggi.txt") as stream:
        for line in stream:
            if b"|41370" not in line:
                continue
            row = line.decode("cp949").rstrip("\r\n").split("|")
            if len(row) != 24:
                raise ValueError("도로명주소 한글 파일의 열 구성을 확인하세요.")
            if not row[1].startswith("41370") or row[3] != "오산시" or row[11] != "0":
                continue
            count += 1
            names[norm(row[10]) + HOME["number"](row[12], row[13])].add(row[15])
    if not count:
        raise ValueError("오산시 주소가 없습니다.")
    return {k: next(iter(v)) for k, v in names.items() if len(v) == 1}, count


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def download(output):
    # Private local projection only. A query key, contacts and request URLs never enter the report.
    key = (os.environ.get("GG_OPENAPI_KEY") or "").strip()
    if not key:
        raise SystemExit("GG_OPENAPI_KEY 설정을 확인하세요.")
    query = urlencode(dict(KEY=key, Type="json", pIndex=1, pSize=1000, ADMINIST_INST_NM="오산시"))
    try:
        with build_opener(NoRedirect()).open(REGISTRY+"?"+query, timeout=25) as response:
            table = json.load(response)["FACTRYREGISTTM"]
        rows = table[1]["row"]
        total = int(table[0]["head"][0]["list_total_count"])
        if not rows or len(rows) != total or any(row["ADMINIST_INST_NM"] != "경기도 오산시" for row in rows):
            raise ValueError
        cols = ("COMPNY_GRP_NM", "REFINE_ROADNM_ADDR", "REFINE_WGS84_LOGT", "REFINE_WGS84_LAT")
        data = [[row.get(col) for col in cols] for row in rows]
    except Exception:
        raise SystemExit("경기도 오산시 공장등록 API 응답·행 수·분류를 확인하세요.") from None
    with os.fdopen(os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as stream:
        json.dump(data, stream, ensure_ascii=False, separators=(",", ":"))


def diff(a, b):
    return math.hypot((a[0]-b[0])*88700, (a[1]-b[1])*110540)


def company(name, addr):
    return norm(name), road(addr)


def generate(args):
    inputs = {path: sha((BASE / path).read_bytes()) for path in INPUTS}
    fs = read(INPUTS[0])["features"]
    home = read(INPUTS[1])
    areas = list(HOME["districts"]())

    def district(point):
        return HOME["district"](areas, *point)

    book, count = addresses(args.addresses)
    homes = defaultdict(list)
    for h in home["rows"]:
        homes[road(h["road"])].append(h)
    companies = json.loads(args.factories.read_text(encoding="utf-8"))
    g = defaultdict(list)
    for name, addr, lon, lat in companies:
        if name and addr and road(addr):
            g[company(name, addr)].append([float(lon), float(lat)] if lon and lat else None)
    frequency = Counter(company(p["n"], p["addr"]) for f in fs if
                        (p := f["properties"])["t"] == "factory")
    results = []
    totals = Counter()
    for i, feature in enumerate(fs):
        p = feature["properties"]
        point = feature["geometry"]["coordinates"]
        original = district(point)
        if not original:
            totals["outside"] += 1
            if p["t"] != "cctv_official" or not p.get("reference_date", "").startswith("2020-"):
                raise ValueError(f"경계 밖 위치 재검토 {i}")
            continue
        mismatch = original != p["hd"]
        if mismatch:
            totals["disagreements"] += 1
        if p["t"] not in KINDS or p["cs"] not in DERIVED:
            if mismatch:
                raise ValueError(f"별도 출처 위치 재검토 {i}")
            continue
        totals["addressBased"] += 1
        key = road(p["addr"])
        admin = book.get(key)
        if not admin:
            totals["noAddress"] += 1
            if mismatch:
                raise ValueError(f"도로명주소와 행정동 대조 필요 {i}")
            continue
        totals["addressMatched"] += 1
        if mismatch:
            if admin not in (p["hd"], original):
                raise ValueError(f"세 행정동이 서로 다름 {i}")
            totals["supportsMap" if admin == original else "supportsRecord"] += 1
        # A new address may have a different entrance. For an exact road-address point retain
        # the existing placement within an 80 m site or on an uncorroborated entrance.
        candidates = []
        if p["t"] == "factory":
            fact = company(p["n"], p["addr"])
            hits = g.get(fact, [])
            if frequency[fact] == 1 and len(hits) == 1 and hits[0] and district(hits[0]) == admin:
                totals["companyMatches"] += 1
                candidates.append(("gg_factory", hits[0]))
        if len(homes[key]) == 1:
            h, = homes[key]
            address_point = [h["lon"], h["lat"]]
            if h["dong"] == admin and district(address_point) == admin:
                candidates.append(("address_book", address_point))
        change = dict(index=i, kind=p["t"], dong=admin)
        final = original
        if candidates:
            method, candidate = candidates[0]
            candidate = [round(v, 7) for v in candidate]
            if district(candidate) != admin:
                raise ValueError(f"경계에 걸친 좌표 확인 {i}")
            if p["prec"] != "exact" or original != admin or diff(point, candidate) > 80:
                change.update(point=candidate, source=method)
                totals[method] += 1
                final = admin
        if final != admin:
            # Keep the point. The app labels this as the reference address district.
            if p["prec"] != "exact" or not homes[key]:
                raise ValueError(f"보간 위치와 행정동 근거 충돌 {i}")
            change["boundaryDong"] = final
            totals["boundaryExceptions"] += 1
        if p["hd"] != admin:
            totals["changedDistricts"] += 1
        if p["hd"] != admin or "point" in change or "boundaryDong" in change:
            results.append(change)
    proof = dict(inputs=inputs, checkedOn=args.checked.isoformat(), total=len(fs),
                 addressBook=dict(month=args.month, osan=count, sha256=sha(args.addresses.read_bytes())),
                 companies=dict(reference=args.gg_date.isoformat(), osan=len(companies),
                                projection=sha(json.dumps(sorted(companies, key=lambda x: json.dumps(x)),
                                                          ensure_ascii=False, separators=(",", ":")).encode())),
                 totals=dict(sorted(totals.items())))
    # Stable one row per exception so a changed location is visible during review.
    head = json.dumps(proof, ensure_ascii=False, indent=2)[:-2]
    body = ",\n".join("    "+json.dumps(r, ensure_ascii=False) for r in results)
    return head + ',\n  "changes": [\n' + body + '\n  ]\n}\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("addresses", type=Path, help="도로명주소 한글 전체분 ZIP")
    parser.add_argument("factories", type=Path, help="외부 작업용 경기 공장등록 파일")
    parser.add_argument("--fetch", action="store_true", help="경기 API에서 새 파일 받기")
    parser.add_argument("--month", required=True, help="주소 파일 연월 YYYY-MM")
    parser.add_argument("--gg-date", type=date.fromisoformat, required=True, help="경기도 공장등록 메타정보의 기준일")
    parser.add_argument("--checked", type=date.fromisoformat, required=True, help="원본 대조일")
    parser.add_argument("--verify", action="store_true", help="원본과 저장된 대조 결과 비교")
    args = parser.parse_args()
    if date.fromisoformat(args.month+"-01") > args.checked or args.gg_date > args.checked:
        parser.error("원본 기간과 대조일을 확인하세요.")
    if args.fetch:
        download(args.factories)
    value = generate(args)
    if args.verify:
        if OUTPUT.read_text(encoding="utf-8") != value:
            raise SystemExit("입력 또는 대조 결과가 달라졌습니다.")
    else:
        OUTPUT.write_text(value, encoding="utf-8")
    print(json.loads(value)["totals"])


if __name__ == "__main__":
    main()
