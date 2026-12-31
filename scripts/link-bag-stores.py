"""Match public bin-bag seller listings to the same outlet AND address.

Input: one Q3 2026 UTF-8 retail CSV (경기 or 오산 from the public SEMAS ZIP).
python3 scripts/link-bag-stores.py osan.csv --output /tmp/review.json
No external calls. Keep a listing with no point if it's ambiguous.
"""
import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "src/lib/bag-stores.json"


def outlet(raw):
    value = raw.upper().replace("(주)", "").replace("㈜", "").replace("주식회사", "")
    value = re.sub("[^A-Z0-9가-힣]", "", value)
    value = re.sub("^(?:지에스GS|지에스|GS)(?:이십오|25)", "GS25", value)
    value = re.sub("^(씨유CU|씨유|CU씨유|시유)", "CU", value)
    value = re.sub("^(세븐일레븐|세븐일래븐|세븐일레분|7ELEVEN)", "7ELEVEN", value)
    value = re.sub("^이마트이십사", "이마트24", value)
    value = re.sub("^(GS25|CU|7ELEVEN|이마트24)오산(?=.{2,})", r"\1", value)
    return value.removesuffix("점")


def address(raw):
    rest = re.sub(r"^(?:경기(?:도)?\s*)?오산시\s*", "", raw.strip())
    # Only a leading street/parcel and full base number are eligible.
    hit = re.match(r"^([가-힣0-9.·-]+(?:로|길|동))\s*(산?\d+(?:-\d+)?)(?=$|[ ,(])", rest)
    return hit.groups() if hit else None


def match(portal, retail, audit=None):
    refs = defaultdict(list)
    for row in retail:
        if row["시군구명"] != "오산시" or row["상권업종대분류명"] != "소매":
            continue
        name = outlet(row["상호명"] + row["지점명"])
        if name in ("CU", "GS25", "7ELEVEN", "이마트24", "마트", "슈퍼") or len(name) < 3:
            continue
        for field in ("도로명주소", "지번주소"):
            key = address(row[field])
            if key:
                refs[(name, key)].append(row)
    linked = []
    duplicates = defaultdict(list)
    for i, item in enumerate(portal["rows"]):
        label, addr = item["name"], item["address"]
        street = address(addr)
        candidates = refs.get((outlet(label), street), [])
        if not candidates:
            continue
        points = {(r["건물관리번호"], r["도로명주소"], r["경도"], r["위도"]) for r in candidates}
        if len(points) != 1:
            continue
        building, road, x, y = points.pop()
        if not building or not road or not x or not y:
            continue
        x, y = round(float(x), 6), round(float(y), 6)
        if not (126.98 < x < 127.15 and 37.1 < y < 37.23):
            continue
        duplicates[(outlet(label), building)].append(i)
        linked.append((i, road, x, y))
        if audit:
            audit.writerow([label, candidates[0]["상호명"] + candidates[0]["지점명"], addr, road])
    conflicts = {i for pair in duplicates.values() if len(pair) > 1 for i in pair}
    for row in portal["rows"]:
        for field in ("lat", "lon", "road"):
            row.pop(field, None)
    for index, road, x, y in linked:
        if index not in conflicts:
            portal["rows"][index].update(road=road, lat=y, lon=x)
    portal["locationSource"] = {
        "name": "소상공인시장진흥공단 상가(상권)정보",
        "url": "https://www.data.go.kr/data/15083033/fileData.do",
        "asOf": "2026-09-30",
        "matched": len(linked) - len(conflicts),
        "precision": "상호와 지번 또는 도로명 건물번호가 일치한 매장 대표점",
    }
    return portal


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("csv")
    cli.add_argument("--output", required=True)
    cli.add_argument("--audit")
    args = cli.parse_args()
    with open(args.csv, encoding="utf-8-sig", newline="") as reader:
        check = open(args.audit, "w", encoding="utf-8", newline="") if args.audit else None
        try:
            result = match(json.loads(source.read_text(encoding="utf-8")), csv.DictReader(reader),
                           csv.writer(check) if check else None)
        finally:
            if check:
                check.close()
    print(result["locationSource"])
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
