"""Offline, address-verified 생활업종 for lists only.

python3 scripts/build-nearby-shops.py osan.csv 15033607.csv
Inputs: 2026-09-30 SEMAS 경기 (or its Osan subset), 2026-12-03 Osan hygiene
directory. Use public downloads 15083033 and 15033607 on data.go.kr.
The audited snapshot is date-pinned. Review names and source dates on refresh.
"""
import argparse
import csv
import io
import json
import math
import re
import runpy
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "src/lib"
bag_utils = runpy.run_path(str(ROOT / "scripts/link-bag-stores.py"))
outlet, street = bag_utils["outlet"], bag_utils["address"]

# Review shelf: identifiable walk-in names only. Never infer a service from
# the name. Category, branch, location and building all come from the row.
SERVICES = {
    "자전거 소매업": "자전거",
    "철물/공구 소매업": "철물·공구",
    "문구/회화용품 소매업": "문구·미술용품",
    "의류/이불 수선업": "옷 수선",
    "꽃집": "꽃집",
    "안경렌즈 소매업": "안경·렌즈",
    "서점": "서점",
    "사진촬영업": "사진 촬영",
    "셀프 빨래방": "셀프 빨래방",
}
SELECTION = {
    "중앙동": "경스바이크 한경종합공구 사거리공구 칸옷수선 현옷수선 드림디포오산점 여니플로라",
    "대원1동": "오산사진관필 바라보다안경원 대원공구철물 핑크플라워 문구네집 오로라플라워 신디사진관오산 세탁연구소셀프빨래방오산원동점",
    "대원2동": "자이문구 자이꽃농원 빵꾸똥꾸문구야오산점 은혜수선 정철물 위니아대우24크린샵오산고현점",
    "남촌동": "꽃마을 안경박사 드림디포 에덴바이크 워시테리아오산궐동점 더런드리오산궐동점 아셀라플라워 안영미옷수선 잇츠안경",
    "신장1동": "워시엔조이셀프빨래방세교2호점 현조경플라워 대박삼남매빨래방 열린문고 글라스타세교점 수청철물건재 워시팡팡무인셀프빨래방오산내삼미점",
    "신장2동": "포토스트리트오산대역점 아이원안경 으뜸50안경오산대역점 이츠글라시스안경원오산대역점 피어날현 오산또래어린이서점 로코코플라워 워시엔조이셀프빨래방오산수청점",
    "세마동": "안경진정성세마역점 워시팡팡무인셀프빨래방오산세교점 상진철물 빵꾸똥꾸문구야오산세교점 브아르플라워 잔차닷컴 워시엔조이셀프빨래방오산세교점",
    "초평동": "코코옷수선 밝은안경콘택트 신동아옷수선 플라워웨이 무한공구 아이앤디안경원 석희열린문구",
}
# Names used by the official store locators, matched to a single SEMAS id and address.
# A neighbouring business or a sales floor in the same building is not the repair shop.
STATION_SHOPS = {
    "MA010120220802460221": ("올리브영오산점", "대원로 16", "올리브영 오산점", "화장품"),
    "MA010120220802940074": ("으뜸50안경", "대원로 18", "으뜸50안경 오산점", "안경·렌즈"),
    "MA010120220811779539": ("다비치안경오산역2호점", "대원로 5", "다비치안경 오산역2호점", "안경·렌즈"),
    "MA0101202509A0040873": ("으뜸플러스안경오산역점", "운천로 57", "으뜸플러스안경 오산역점", "안경·렌즈"),
    "MA0106202201A0208221": ("삼성전자서비스모바일오산센터", "원동로 34", "삼성전자서비스 오산휴대폰센터", "전자제품 수리"),
    "MA0106202201A0056366": ("엘지전자오산서비스센터", "원동로 30-4", "LG전자 오산서비스센터", "전자제품 수리"),
}
LICENSED = {
    ("세탁업", "세탁소"): "세탁소", ("이용업", "미용실"): "이발소",
    ("네일미용업", "네일숍"): "네일숍", ("일반미용업", "미용실"): "미용실",
}


def read_csv(path):
    b = path.read_bytes()
    try:
        s = b.decode("utf-8-sig")
    except UnicodeDecodeError:
        s = b.decode("cp949")
    return list(csv.DictReader(io.StringIO(s)))


def compact(s):
    return re.sub(r"[^가-힣A-Z0-9]", "", s.upper())


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def inside(x, y, ring):
    hit = False
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a:
            hit = not hit
    return hit


def build(retail, hygiene):
    existing = load(ROOT / "data/places.json")["items"]
    for file in ("local-groceries", "marts", "branches", "vets"):
        existing += load(LIB / ("map/" + file + ".json"))
    names = {compact(x["name"]) for x in existing}
    addresses = {street(x["address"]) for x in existing}
    polygons = {f["properties"]["name"]: f["geometry"]["coordinates"]
                for f in load(LIB / "map/district-boundaries.json")["features"]}
    catalog = load(LIB / "osan-catalog.json")
    price = next(t for t in catalog["items"] if t["id"] == "3082153")
    bags = load(LIB / "bag-stores.json")
    if bags["asOf"] != "2026-12-31" or bags["locationSource"]["asOf"] != "2026-09-30":
        raise ValueError("Review seller snapshot dates")
    license_index = defaultdict(list)
    for item in hygiene:
        license_index[compact(item["업소명"]), street(item["영업소주소(도로명)"])].append(item)
    discount = {}
    for name, detail, date in price["rows"]:
        if not detail.startswith("이미용업 · ") or compact(name) in names:
            continue
        _, addr, *offers = detail.split(" · ")
        # The catalog prints '464 31'; SEMAS and the hygiene roster both
        # identify the same business at 464-31. Do not extrapolate to others.
        if name == "까까뽀까" and addr == "남부대로464 31,1층14호":
            addr = "남부대로 464-31"
        if date != "2026-10-13" or not all(re.fullmatch(r".+ [\d,]+원", v) for v in offers):
            raise ValueError(name)
        discount[compact(name), street(addr)] = (name, offers)
    sellers = {(outlet(x["name"]), x["road"], x["lat"], x["lon"]): x
               for x in bags["rows"] if x.get("road")}
    chains = defaultdict(set)
    for x in retail:
        if x["상권업종소분류명"] == "편의점":
            chains[x["도로명주소"]].add(outlet(x["상호명"] + x["지점명"]))
    civic = [json.loads(line.strip().rstrip(",")) for line in (LIB / "map/civic-places.ts").read_text().splitlines()
             if line.strip().startswith(('["community_center"', '["school"'))]
    centers = {c[1].split()[0]: c[3:5] for c in civic if c[0] == "community_center"}
    candidates = []
    for x in retail:
        dong, road = x["행정동명"], x["도로명주소"]
        raw, kind = x["상호명"] + x["지점명"], x["상권업종소분류명"]
        key = compact(raw), street(road)
        if not key[1] or key[0] in names or not x["건물관리번호"] or dong not in centers:
            continue
        if key[1] in addresses and key not in discount:
            continue
        lng, lat = round(float(x["경도"]), 6), round(float(x["위도"]), 6)
        if not any(inside(lng, lat, outer) and not any(inside(lng, lat, h) for h in holes)
                   for outer, *holes in polygons[dong]):
            continue
        record = dict(id="shop-" + x["상가업소번호"], name=raw, road=road, dong=dong,
                      lat=lat, lon=lng, industry=kind)
        licensed = license_index.get(key, [])
        category = LICENSED.get((licensed[0]["업종명"], kind)) if len(licensed) == 1 else None
        if x["상가업소번호"] in STATION_SHOPS:
            expected, address, title, label = STATION_SHOPS[x["상가업소번호"]]
            if raw != expected or road != "경기도 오산시 " + address or category:
                raise ValueError("Check station shop identity: " + raw)
            record.update(name=title, category=label, evidence="market")
        elif key in discount:
            if kind not in ("미용실", "네일숍"):
                raise ValueError(raw)
            label, offers = discount[key]
            record.update(name=label, category=kind, evidence="price", offers=offers)
        elif category:
            record.update(name=licensed[0]["업소명"], category=category, evidence="hygiene")
        elif raw in SELECTION[dong].split() and kind in SERVICES:
            record.update(category=SERVICES[kind], evidence="market")
            # Chain branch directory, address verified 2026-12-31.
            if raw == "으뜸50안경오산대역점" and road == "경기도 오산시 내삼미로79번길 11":
                record.update(name="으뜸50안경 오산대역점", phone="031-374-9786", evidence="optical")
        elif kind == "편의점" and len(chains[road]) == 1 and (outlet(raw), road, lat, lng) in sellers:
            if not re.match(r"^(GS25|CU|7ELEVEN|이마트24).+", outlet(raw)):
                continue
            label = sellers[outlet(raw), road, lat, lng]["name"]
            record.update(name=label, category="편의점", evidence="bags")
        else:
            continue
        if category:
            info = licensed[0]
            phone = info["소재지전화"].strip()
            if re.fullmatch(r"031-[1-9]\d{2,3}-\d{4}", phone):
                record["phone"] = phone
            record["address"] = info["영업소주소(도로명)"].strip()
        else:
            building = x["건물명"].strip()
            unit = x["층정보"].strip()
            parts = [b for b in (building if re.fullmatch("[가-힣A-Za-z0-9 ]{2,25}", building)
                                 and building not in ("일부호", "주건축물제1동") else "",
                                 unit + "층" if re.fullmatch("[1-9][0-9]?", unit) else "") if b]
            if parts:
                record["address"] = road + ", " + " ".join(parts)
        a, b = centers[dong]
        distance = ((lng - a) * 88800) ** 2 + ((lat - b) * 111000) ** 2
        priority = {"price": 0, "optical": 1, "market": 2, "hygiene": 3, "bags": 4}[record["evidence"]]
        candidates.append((priority, not record.get("phone"), distance, record["id"], record))
    result, counts, used = [], Counter(), set()
    for *_, rec in sorted(candidates):
        key = rec["dong"], rec["category"]
        base = street(rec["road"])
        if base in used or compact(rec["name"]) in names:
            continue
        if rec["evidence"] == "hygiene" and counts[key] >= {"미용실": 5, "네일숍": 2}.get(rec["category"], 10):
            continue
        used.add(base)
        names.add(compact(rec["name"]))
        counts[key] += 1
        lat = math.radians(rec["lat"])
        lng = math.radians(rec["lon"])
        dist, ref = min((2 * 6371000 * math.asin(math.sqrt(
            math.sin((math.radians(y) - lat) / 2) ** 2 +
            math.cos(lat) * math.cos(math.radians(y)) * math.sin((math.radians(x) - lng) / 2) ** 2)), title)
                        for _, title, _, x, y, _ in civic)
        if dist <= 800:
            rec.update(landmark=ref, meters=round(dist / 10) * 10)
        result.append(rec)
    if sum(x["evidence"] == "price" for x in result) != 6:
        raise ValueError("Review price list, address or boundary changes")
    if not {"shop-" + key for key in STATION_SHOPS}.issubset(r["id"] for r in result):
        raise ValueError("Review missing or duplicate station shops")
    return sorted(result, key=lambda x: (x["dong"], x["name"]))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("market", type=Path)
    cli.add_argument("hygiene", type=Path)
    cli.add_argument("--output", type=Path, default=LIB / "nearby-shops.json")
    args = cli.parse_args()
    commercial = [x for x in read_csv(args.market) if x["시군구명"] == "오산시"]
    public = read_csv(args.hygiene)
    if len(commercial) != 11316 or len(public) != 1112:
        raise ValueError("Expected Osan 2026-09-30 and 2026-12-03 snapshots")
    rows = build(commercial, public)
    print(len(rows), Counter(x["dong"] for x in rows), Counter(x["category"] for x in rows))
    args.output.write_text("[\n" + ",\n".join("  " + json.dumps(row, ensure_ascii=False)
                                              for row in rows) + "\n]\n", encoding="utf-8")
