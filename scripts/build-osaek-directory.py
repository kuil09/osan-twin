"""Rebuild local Osaek data with public SEMAS downloads 3060079 and 15083033.

python3 scripts/build-osaek-directory.py onnuri-20261031.csv shops-202609.zip
Never ship the raw files. Review the date, exceptions and geocodes on refresh.
"""
import csv
import io
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

# Geocoder-KR, WGS84, 2027-01-01. 11 missing, 5 ambiguous and 2 sharing a
# parcel with different building IDs. Checked full number and 4137010100.
RESOLVED = {
    "성호새싹길 37-1": (37.152407, 127.070139),
    "오산로278번길 9-16": (37.152415, 127.069891),
    "성호새싹길 7": (37.149594, 127.070121),
    "성호새싹길 13": (37.150162, 127.070061),
    "성호새싹길 28": (37.151416, 127.070415),
    "성호새싹길 49": (37.153236, 127.070247),
    "시장길 20-13": (37.150738, 127.069855),
    "오산로 272": (37.151338, 127.068692),
    "오산로 286": (37.152474, 127.068753),
    "오산로272번길 4": (37.151077, 127.068874),
    "오산로272번길 19-2": (37.151201, 127.070776),
    "오산로278번길 7": (37.151881, 127.069308),
    "오산로278번길 9-2": (37.151991, 127.069871),
    "오산로278번길 9-8": (37.152063, 127.069870),
    "오산로278번길 10": (37.151503, 127.069603),
    "오산로278번길 16": (37.151668, 127.070379),
    "오산로290번길 15": (37.152839, 127.070136),
    "오산로300번길 10-8": (37.153333, 127.069672),
}


def address(text):
    match = re.match(r"경기도 오산시\s*(\S+)\s+(\d+(?:\s*-\s*\d+)?)", text)
    if not match:
        raise ValueError(text)
    return match[1] + " " + match[2].replace(" ", "")


def product(category, raw):
    # Shorten registry categories without inferring products from the name.
    short = {
        "도매및소매업(슈퍼마켓/수입주류도소매/수입식품도소": "슈퍼마켓",
        "도매 및 소매업(여자용 겉옷 소매업)": "여성 의류",
        "소매(의류(여성외의))": "여성 의류", "소매업(내의류(속옷)및잡화)": "속옷·잡화",
        "소매(일용잡화)/ 소매(담배)": "생활잡화", "소매업(중국식품/담배)": "중국 식품",
        "소매/건설업(씽크대/도배/장판)": "싱크대·도배·장판",
        "소매업(커튼및천막/카페트)": "커튼·천막·카펫", "수산물 소매업": "수산물",
        "음식점업(간이음식점)": "간편식", "음식점업(간이음식)": "간편식",
        "음숙(한식)": "한식", "한식점업": "한식", "휴게음식": "간식",
        "의류 및 산업용부자재": "의류·부자재", "주방용품외농수산물": "주방용품·농수산물",
        "신선식품 음료등": "신선식품·음료", "미용업": "미용", "옷수선": "옷 수선",
        "염색 탈모 샴푸 두피영양": "염색·두피 관리", "전자및지류": "생활 서비스",
        "옷수선/ 건강기능식품": "옷 수선·건강식품", "근린상권서비스": "생활 서비스",
        "음식점업": "음식점", "일반음식점": "음식점", "음식": "음식점", "기타소매업": "소매점",
        "의류및신발": "의류·신발", "즉석식품판매": "즉석식품", "수입상품소매업": "수입상품",
        "커텐": "커튼", "식육업": "정육", "식육판매": "정육", "음료등": "음료",
    }
    value = raw.strip() or category
    value = short.get(value, value)
    value = re.sub(r"^(?:(?:도)?소매업?|서비스업?|음식점업?|제조업)\((.+)\)$", r"\1", value)
    value = short.get(value, value)
    if category == "음식점업" or value == "간식":
        group = "먹거리"
    elif category in ("농산물", "수산물", "축산물", "가공식품") or re.search(
            "식품|건어물|김치|뻥튀기|누룽지|반찬|수산물|슈퍼|식육|인삼|축산물|편의점|음료", value):
        group = "장보기"
    elif category == "의류및신발" or re.search("귀금속|시계|의류|옷|수선|털실|^실$", value):
        group = "옷·잡화"
    else:
        group = "생활"
    return group, re.sub(r"/\s*", "·", value)


def order(road):
    name, no = road.split()
    return name, tuple(map(int, no.split("-")))


def build(onnuri, stores):
    units = defaultdict(dict)
    missing = set()
    with open(onnuri, encoding="cp949", newline="") as f:
        for row in csv.DictReader(f):
            if row["소속 시장명(또는 상점가)"] != "오산오색시장(구 오산중앙시장)" or row["시군구"] != "오산시":
                continue
            road = address(row["주소"])
            if road == "대원로15번길 7":  # Outside the market south of Seongho-daero
                continue
            name = " ".join(row["가맹점명"].split())
            group, item = product(row["업종"], row["취급품목"])
            if not row["취급품목"].strip():
                missing.add((road, name))
            unit = " ".join(re.findall(r"\d+(?:-\d+)?호|\d+층", row["주소"].split("오산동)")[-1]))
            if road == "성호새싹길 31":
                # Commercial register has the official branch spelling. Only
                # the cutlet shop at unit 101 also matches the food permit.
                if name in ("남원공예사", "흥윤산업 (별미담)"):
                    unit = ""
                if name == "돈까스장 오산오색시장점":
                    name, group, item = "돈까스짱 오산오색시장점", "먹거리", "돈가스"
                if name == "땅쓰부대찌개오산오색시장점":
                    name, group, item = "땅스부대찌개 오산오색시장점", "먹거리", "부대찌개"
            if name in units[road]:
                if (road, name) != ("오산로278번길 10", "천안상회"):
                    raise ValueError((road, name))
                unit = ""  # conflicting unit numbers
            units[road][name] = {"name": name, "group": group, "item": item,
                                 **({"unit": unit} if unit and unit != "1층" else {})}

    # Use the business directory at this exact address when the registered
    # goods are blank or inconsistent. Keep any other generic categories.
    # These registered items conflict with the specific trade in the second
    # source. Do not let a broader industry code replace e.g. a mill or tofu.
    corrections = {
        ("성호새싹길 21", "오색떡갈비"), ("오산로278번길 17", "조약국"),
        ("오산로 286-3", "정화옷수선"), ("오산로290번길 3", "제일세탁"),
        ("성호새싹길 44", "광명홍두깨칼국수"),
    }
    reviewed = {
        "약국": ("생활", "약국"), "세탁소": ("생활", "세탁"),
        "의류/이불 수선업": ("옷·잡화", "옷 수선"),
        "반찬/식료품 소매업": ("장보기", "반찬·식료품"),
        "채소/과일 소매업": ("장보기", "채소·과일"),
        "국수/칼국수": ("먹거리", "국수·칼국수"),
        "빵/도넛": ("먹거리", "빵·도넛"),
        "돼지고기 구이/찜": ("먹거리", "돼지고기 요리"),
        "치킨": ("먹거리", "치킨"), "중국집": ("먹거리", "중식"),
    }
    points = defaultdict(set)
    fixed = set()
    branches = set()
    with ZipFile(stores) as z:
        source, = [name for name in z.namelist() if name.endswith("_경기_202609.csv")]
        with io.TextIOWrapper(z.open(source), encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                if row["시군구명"] == "오산시" and row["법정동명"] == "오산동":
                    road = address(row["도로명주소"])
                    points[road].add((round(float(row["위도"]), 6), round(float(row["경도"]), 6)))

                    if road == "성호새싹길 31":
                        branches.add(row["상호명"] + row["지점명"])
                    category = row["상권업종소분류명"]
                    for name, shop in units.get(road, {}).items():
                        if (road, name) not in missing | corrections:
                            continue
                        match = name.replace(" ", "") == row["상호명"].replace(" ", "")
                        if road == "오산로278번길 10" and name == "와싸다야채과일 오산2호":
                            match = row["상호명"] == "와싸다야채과일오산"
                        if match and category in reviewed:
                            shop["group"], shop["item"] = reviewed[category]
                            fixed.add((road, name))
    assert corrections <= fixed
    assert {"돈까스짱오산오색시장점", "땅스부대찌개오산오색시장점"} <= branches

    parcels = defaultdict(set)
    for r in units:
        for point in points[r]:
            parcels[point].add(r)
    unresolved = {r for r in units if len(points[r]) != 1}
    unresolved.update(r for roads in parcels.values() if len(roads) > 1 for r in roads)
    assert unresolved == set(RESOLVED)
    buildings = []
    for road in sorted(units, key=order):
        lat, lon = RESOLVED.get(road) or next(iter(points[road]))
        assert 37.1489 < lat < 37.1537 and 127.06855 < lon < 127.0712
        buildings.append({"address": road, "lat": lat, "lon": lon,
                          **({"geocoded": True} if road in RESOLVED else {}),
                          "shops": [units[road][n] for n in sorted(units[road])]})
    assert len(buildings) == 127 and sum(map(len, units.values())) == 282
    path = Path(__file__).resolve().parents[1] / "src/lib/map/osaek-shops.json"
    with path.open("w", encoding="utf-8") as out:
        out.write('{\n  "asOf": "2026-10-31", "coordinatesAsOf": "2026-09-30", "checked": "2027-01-01",\n  "buildings": [\n')
        out.write(",\n".join("    " + json.dumps(b, ensure_ascii=False) for b in buildings))
        out.write("\n  ]\n}\n")


if __name__ == "__main__":
    build(*sys.argv[1:])
