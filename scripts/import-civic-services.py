"""Build or verify the reviewed Osan civic snapshot. See docs/service-civic.md."""
import argparse
from collections import Counter
import csv
from datetime import date, datetime
from hashlib import sha256
import io
import json
import math
import os
from pathlib import Path
import re
import runpy
from tempfile import NamedTemporaryFile
from urllib.parse import unquote
from urllib.request import build_opener, HTTPRedirectHandler, Request


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src/lib/local-services/civic.json"
ADDRESS_FILE = ROOT / "src/lib/home-addresses.json"
GEOMETRY = runpy.run_path(str(ROOT / "scripts/build-home-addresses.py"))
DISTRICTS = tuple(GEOMETRY["districts"]())
LOCAL = "https://file.localdata.go.kr/file/"
CHECKED = "2027-01-02"
SAFETY_MAP = "https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=235"
# The Wi-Fi feed supplies only a municipal building reference, never a kiosk location.
FILES = {
    "15076764": ("kiosk_info/installation_info", "무인민원발급기정보_설치정보조회_경기오산시.csv",
                 21, 35, "3efddc0b586c55cf6442ffddfbb7ac51cc50915afcb4081e7332019ea35ae78c"),
    "15044951": ("civil_defense_shelter_info/info", "민방위대피시설_경기오산시.csv",
                 71, 26, "bdbb2e0008622f7e40e39b4ebbe99229289129a40d419afae1cab8a7c86e6c71"),
    "15075537": ("free_wifi_info/info", "무료와이파이정보_경기오산시.csv",
                 132, 20, "561b1c8048352d10c16a1a7334c3942a2f81fd9ddaa675504c990fa7904e23fd"),
}
ACCESS = {
    "시각장애인용키패드": ("제공", "시각장애인용 키패드"),
    "시각장애인용음성안내": ("제공", "음성 안내"),
    "청각장애인용화면안내": ("제공", "화면 안내"),
    "점자라벨부착": ("부착", "점자 라벨"),
    "이어폰소켓": ("제공", "이어폰 소켓"),
    "촉각(전자)모니터": ("제공", "촉각 모니터"),
    "화면확대기능": ("제공", "화면 확대"),
    "휠체어사용자조작": ("가능", "휠체어 사용자 조작"),
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def urls(code):
    path = FILES[code][0]
    return LOCAL + path, LOCAL + "download/" + path + "?orgCode=4000000"


def read_file(code, folder):
    _, filename, count, width, digest = FILES[code]
    if folder:
        path = (folder / filename).resolve()
        require(path.parent == folder and path.stat().st_size < 500_000,
                "Provide intact, small city CSV files outside the repository")
        raw = path.read_bytes()
    else:
        page, url = urls(code)
        request = Request(url, headers={"Referer": page})
        with build_opener(NoRedirect()).open(request, timeout=25) as response:
            require(response.status == 200 and response.geturl() == url and
                    filename in unquote(response.headers.get("Content-Disposition", "")) and
                    "html" not in response.headers.get("Content-Type", "").lower(),
                    f"{code} did not return the published city file")
            raw = response.read(500_000)
    actual = sha256(raw).hexdigest()
    require(actual == digest, f"{code} changed. Audit separately before replacing snapshot. SHA-256 {actual}")
    reader = csv.DictReader(io.StringIO(raw.decode("cp949"), newline=""))
    require(len(reader.fieldnames or []) == width == len(set(reader.fieldnames)), f"{code} columns changed")
    rows = []
    for row in reader:
        require(None not in row and None not in row.values(), f"{code} malformed CSV")
        item = {k: v.strip() for k, v in row.items()}
        require(item["개방자치단체코드"] == "4000000" and item["관리번호"], f"{code} invalid scope")
        rows.append(item)
    require(len(rows) == count == len({r["관리번호"] for r in rows}), f"{code} invalid row count or keys")
    return rows


def road(address):
    match = re.match(r"^경기도 오산시 ([가-힣0-9·.]+[로길])\s*(\d+(?:-\d+)?)(?=$|[\s,(])", address)
    require(match, "Unexpected Osan address format")
    return match[1] + " " + match[2]


def city_point(lon, lat):
    require(math.isfinite(lon) and math.isfinite(lat) and
            GEOMETRY["district"](DISTRICTS, lon, lat), "Point outside Osan")
    return lon, lat


def common(row, prefix, name, address, detail):
    stamp = datetime.strptime(row["최종수정시점"], "%Y-%m-%d %H:%M:%S")
    update = datetime.strptime(row["데이터갱신시점"], "%Y-%m-%d %H:%M:%S")
    require(stamp.date() <= update.date() <= date.fromisoformat(CHECKED), "Check update dates")
    road(address)
    require(name and detail and not re.search(r"[\r\n<>]|0\d{1,2}-\d{3,4}-\d{4}|@", name + detail + address),
            "Review the public name, location and address")
    key = sha256(row["관리번호"].encode("utf-8")).hexdigest()[:16]
    return dict(id=prefix + "-" + key, name=name, address=address, detail=detail,
                asOf=stamp.date().isoformat(), updated=update.date().isoformat())


def hours(row, kind):
    start, end = (row[kind + "운영" + token + "시각"] for token in ("시작", "종료"))
    if not start and not end and kind == "공휴일":
        return None
    end = "24:00" if end == "2400" else end
    time_pattern = r"(?:[01]\d|2[0-3]):[0-5]\d"
    require(re.fullmatch(time_pattern, start) and (end == "24:00" or re.fullmatch(time_pattern, end))
            and start < end, "Invalid or partial kiosk operating hours")
    return start + "–" + end


# Manually reviewed building points for the only two absent street numbers.
# Match exact official names AND full addresses. These are not booth locations.
# See docs/service-civic.md for the independent parcel and municipal evidence.
BUILDINGS = {
    ("남촌동 행정복지센터", "경기도 오산시 청학로 80, 남촌동 복합청사 (궐동)"):
        (127.0654768, 37.1562238, "18119-413703198045-st-69af9b53129ffcf5de6c193b"),
    ("부산동 생활문화센터", "경기도 오산시 부산중앙로 49, 부산동 생활문화센터 (부산동)"):
        (127.0914765, 37.1526558, "18148-413703351514-st-69af9b5e129ffcf5de6c6134"),
}


def kiosk(row, addresses, wifi, counts):
    require(row["사용여부명"] == "사용" and row["도로시군구코드"] == "41370", "Review kiosk status")
    name = row["발급기명"]
    # Only the left-hand machine has this exact original name and detail.
    if name == "대원1동 주민센터2 KIOSK" and "좌측" in row["설치장소상세위치"]:
        name = "대원1동 행정복지센터 (좌측)"
    address = re.sub(r"\s+", " ", row["설치장소주소"])
    item = common(row, "kiosk", name, address, row["설치장소상세위치"])
    key = road(address)
    lon = lat = None
    basis = "none"
    if key in addresses:
        h = addresses[key]
        lon, lat = city_point(h["lon"], h["lat"])
        basis = "address"
    elif name == "차량등록사업소" and key == "청학로 98":
        # Same official facility and street number. Not the kiosk or the outdoor booth.
        ref, = [w for w in wifi if w["설치장소명"] == name
                and w["소재지도로명주소"] == "경기도 오산시 " + key]
        lon, lat = city_point(float(ref["WGS84경도"]), float(ref["WGS84위도"]))
        basis = "facility"
    elif (name, address) in BUILDINGS:
        lon, lat = city_point(*BUILDINGS[name, address][:2])
        basis = "building"
    registry = row["등기사항증명서발급구분"]
    require(registry in ("발급", "미발급"), "Unknown document availability")
    # '가족관계삭제발급구분' has no confirmed equivalence to family certificates.
    # The published CSV also has no independent Saturday or Sunday fields.
    item.update(lat=lat, lon=lon, coordinateBasis=basis, locationType=row["설치장소위치"],
                sameAddressCount=counts[key], documents={"registry": registry == "발급"},
                hours=dict(weekday=hours(row, "평일"), saturday=None, sunday=None, holiday=hours(row, "공휴일")),
                accessibility=[label for k, (yes, label) in ACCESS.items() if row[k] == yes])
    if row["운영시간참고내용"]:
        item["hoursNote"] = row["운영시간참고내용"]
    return item


def shelter(row):
    require(row["운영상태"] == "사용중" and not row["해제일자"], "Review de-designated or inactive site")
    require(row["시설위치(지상/지하)"] == "지하" and row["시설구분"] == "공공용시설", "Review shelter type")
    # Preserve the registered scope, including references to all blocks and car parks.
    # Never complete a truncated floor number or invent an entrance.
    label = re.fullmatch(r"(.+?)[(\s]+((?:(?:모든|전체) 동의 )?지하(?:주차장)?\s*\d+층?)\)?", row["시설명"])
    require(label, "Review the shelter location description")
    detail = re.sub(r"(?<=\D)(\d+층)$", r" \1", label[2]).replace("  ", " ")
    if not detail.endswith("층"):
        detail = detail.rsplit(" ", 1)[0]
    item = common(row, "shelter", label[1], row["도로명전체주소"], detail)
    lon, lat = city_point(float(row["경도(EPSG4326)"]), float(row["위도(EPSG4326)"]))
    capacity = int(row["최대수용인원"])
    designated = date.fromisoformat(row["지정일자"])
    require(capacity > 0 and designated <= date.fromisoformat(item["asOf"]), "Review shelter designation")
    item.update(lat=lat, lon=lon, coordinateBasis="registered", location=row["시설위치(지상/지하)"],
                category=row["시설구분"], designated=designated.isoformat(), capacity=capacity,
                lookupUrl=SAFETY_MAP)
    return item


def source(code, title, items):
    listing, _ = urls(code)
    return dict(id=code, title=title, provider="행정안전부",
                url=f"https://www.data.go.kr/data/{code}/fileData.do", checked=CHECKED,
                listing=listing, sha256=FILES[code][-1], count=len(items),
                modifiedFrom=min(i["asOf"] for i in items), modifiedTo=max(i["asOf"] for i in items),
                updatedFrom=min(i["updated"] for i in items), updatedTo=max(i["updated"] for i in items))


def build(folder):
    devices, sites, wifi = (read_file(code, folder) for code in FILES)
    index = json.loads(ADDRESS_FILE.read_bytes())
    addresses = {a["road"]: a for a in index["rows"]}
    require(len(addresses) == len(index["rows"]), "Ambiguous road numbers in address index")
    counts = Counter(road(r["설치장소주소"]) for r in devices)
    kiosks = [kiosk(r, addresses, wifi, counts) for r in devices]
    shelters = [shelter(r) for r in sites]
    kiosk_source = source("15076764", "오산시 무인민원발급기 설치 정보", kiosks)
    kiosk_source["addressSources"] = [
        dict(id="15083033", asOf=index["shopsAsOf"]), dict(id="15156424", asOf=index["liftsAsOf"]),
        dict(id="15075537", asOf="2025-06-25", sha256=FILES["15075537"][-1]),
    ]
    kiosk_source["buildingChecks"] = [
        dict(name=name, checked="2027-01-02", url="https://findby.co.kr/details/" + ref[2])
        for (name, _), ref in BUILDINGS.items()
    ]
    shelter_source = source("15044951", "오산시 민방위 대피시설", shelters)
    registered = {(s["lon"], s["lat"]) for s in shelters}
    require(len({r["id"] for r in kiosks + shelters}) == len(kiosks + shelters), "Duplicate stable ID")
    require(len(registered) == len(shelters), "Review repeated shelter points")
    require(len({(i["name"], i["address"], i["detail"]) for i in kiosks}) == len(devices),
            "Review machines with identical locations")
    require(len(counts) == 18 and Counter(k["coordinateBasis"] for k in kiosks)
            == {"address": 18, "facility": 1, "building": 2}, "Review address coverage")
    matched = []
    for site in shelters:
        h = addresses.get(road(site["address"]))
        if h:
            delta = math.hypot((h["lon"] - site["lon"]) * 88700, (h["lat"] - site["lat"]) * 110540)
            matched.append(delta)
    # A discrepancy triggers review, never replacement with the building reference.
    require(len(matched) == 54 and max(matched) < 300, "Review shelter/address discrepancies")
    return dict(sources=[kiosk_source, shelter_source], kiosks=kiosks, shelters=shelters)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source_flags = parser.add_mutually_exclusive_group(required=True)
    source_flags.add_argument("--raw-dir", type=Path, help="Folder of reviewed, unmodified regional CSV files")
    source_flags.add_argument("--fetch", action="store_true", help="Use only the three public city downloads")
    parser.add_argument("--write", action="store_true", help="Replace the civic snapshot after full validation")
    args = parser.parse_args()
    folder = args.raw_dir.resolve() if args.raw_dir else None
    if folder:
        require(ROOT != folder and ROOT not in folder.parents and folder.is_dir(),
                "Keep original files outside the project")
    snapshot = build(folder)
    content = (json.dumps(snapshot, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")
    if args.write:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with NamedTemporaryFile(dir=OUTPUT.parent, delete=False) as handle:
                temporary = Path(handle.name)
                handle.write(content)
            temporary.chmod(0o644)
            os.replace(temporary, OUTPUT)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)
    else:
        require(OUTPUT.is_file() and OUTPUT.read_bytes() == content, "Snapshot differs from reviewed output")
    print(f"Osan: {len(snapshot['kiosks'])} kiosks, {len(snapshot['shelters'])} civil defence shelters")


if __name__ == "__main__":
    main()
