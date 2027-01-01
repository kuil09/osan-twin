#!/usr/bin/env python3
"""Import the official data.go.kr standard downloads, never a runtime API.

The daily-services importer and the adjacent road-services importer share
load_standard(). With a directory, only unmodified, previously saved JSON parts
are read. No national file, phone log or operator name is written by this tool.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys
import time
import unicodedata
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "src/lib/local-services/daily.json"
KST = timezone(timedelta(hours=9))
DOWNLOAD = "https://www.data.go.kr/download/"
MAX_BYTES = 96 * 1024 * 1024
PAGE_SIZE = 10_000
INTERVAL = 5.2
_next_allowed = 0.0


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(condition, message):
    if not condition:
        raise ValueError(message)


def _part(url, local):
    global _next_allowed
    if local is None:
        delay = _next_allowed - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        request = Request(url, headers={
            "Accept": "application/json", "User-Agent": "osan-twin/0.1 (standard public dataset review)"
        })
        try:
            with build_opener(NoRedirect()).open(request, timeout=60) as response:
                require(response.status == 200 and response.geturl() == url, "배포 파일 요청 실패")
                payload = response.read(MAX_BYTES + 1)
        finally:
            _next_allowed = time.monotonic() + INTERVAL
    else:
        with local.open("rb") as stream:
            payload = stream.read(MAX_BYTES + 1)
    require(0 < len(payload) <= MAX_BYTES, "공식 배포 단위의 크기를 확인하세요.")
    return json.loads(payload.decode("utf-8-sig")), sha256(payload).hexdigest()


def load_standard(cid: str, directory: Path | None = None) -> tuple[dict, list[dict]]:
    """Read the JSON download in the same 10k parts as the portal's download manager.

    title, headerSha256, sha256 (in page order), total, checked (KST), url, id
    plus rows keyed by the Korean field names. A 50k download can be capped.
    """
    require(re.fullmatch(r"[0-9]{7,8}", cid), "표준데이터 번호 형식 오류")
    if directory is not None:
        directory = Path(directory).resolve(strict=True)
        require(directory.is_dir() and directory != ROOT and ROOT not in directory.parents,
                "전국 원본은 저장소 외부 경로를 지정하세요.")

    def read(suffix, url):
        return _part(url, None if directory is None else directory / f"{cid}-{suffix}.json")

    header, digest = read("header", f"{DOWNLOAD}columList.json?pk={cid}&ext=JSON")
    table = header["tableVO"]
    total = int(header["totalCount"])
    limit = int(table.get("limit") or 50_000)
    require(str(table["publicDataPk"]) == cid and 0 < total <= min(limit, 50_000),
            f"{cid} 표준 번호 또는 배포 건수 변경")
    columns = [(x["columCode"], x["columNm"]) for x in header["columList"]]
    fields = table["colNmList"]
    require(isinstance(fields, list) and fields and
            set(fields) <= {code for code, _ in columns} and
            len({name for _, name in columns}) == len(columns) and
            len({code for code, _ in columns}) == len(columns), f"{cid} 열 구성 변경")
    info = {
        "id": cid, "title": header["fileName"],
        "url": f"https://www.data.go.kr/data/{cid}/standard.do",
        "headerSha256": digest, "sha256": [], "total": total, "limit": limit,
        "checked": datetime.now(KST).date().isoformat(),
    }
    rows = []
    for page in range(1, math.ceil(total / PAGE_SIZE) + 1):
        options = {"publicDataPk": cid, "colNmList": fields, "totalCount": total,
                   "svcTableNm": table["svcTableNm"], "perPage": PAGE_SIZE, "page": page}
        data, digest = read(page, DOWNLOAD + "standard.json?" + urlencode(options, doseq=True))
        require(isinstance(data, list) and len(data) == min(PAGE_SIZE, total - len(rows)),
                f"{cid} 배포본 {page}쪽 행 수 불일치")
        info["sha256"].append(digest)
        for row in data:
            require(isinstance(row, dict), f"{cid} 배포 레코드 오류")
            rows.append({name: "" if row.get(code) is None else str(row[code]).strip()
                         for code, name in columns})
        del data
    return info, rows


# The four checked releases are reviewed independently of portal modification dates.
# Source order also determines the top-level collection order in daily.json.
RELEASES = {
    "15034533": ("chargers", "charger", "시설명", "2026-06-30", 24, 23,
                 "678deac58f2ee32c7f25f8d68f2ef2e7c3d950adac81d057e2bc3b75808dc855"),
    "15028207": ("mobility", "mobility", "교통약자이동지원센터명", "2026-10-28", 1, 1,
                 "eb69776f45ff9282844db8b2c3713e966b3b8a183e83ff1b210e87e57d1913dc"),
    "15129438": ("care", "care", "센터명", "2026-08-20", 9, 9,
                 "0c12b4c0a00fae8dfb4ae0773db85bd098322d7bc0888998c883c0b93cf8b898"),
    "15021107": ("inspections", "inspection", "자동차검사소명", "2026-11-03", 9, 9,
                 "c600ed4fa97eed8cda098afe80c6a7421f715e994300273621e362a8c5042ef3"),
}
HEADER_DIGESTS = {
    "15034533": "4d6fac6cda65af4c51865fa2a7a106079901d70d78569d441559a0567ff06af8",
    "15028207": "626f8ffbdc5b5613985f4cf2070b6a05d362dbdc3ab889217f026ce41ba7886e",
    "15129438": "f47dd43086410599ce558c16f4e575f2431076a44a3b7494c85b5f132ee0f8c1",
    "15021107": "0f3c9220c6c9fffb1bd24c6057f881ee30130d5947b3e8f2b1ba424b2dc178e9"
}
# data.go.kr official search API, STD records cross-checked 2027-01-02.
LICENSES = {
    "15034533": "이용허락범위 제한 없음",
    "15028207": "이용허락범위 제한 없음",
    "15129438": "저작자표시",
    "15021107": "이용허락범위 제한 없음"
}
MOBILITY_GUIDE = "https://www.osuc.or.kr/cms/content/view/222"
MOBILITY_SITE = "https://ggsts.gg.go.kr"
INSPECTION_GUIDE = "https://www.car365.go.kr/ccpt/carlife/operate/carInspRsvtView.do?_menuId=M620301000"
GUIDES_CHECKED = "2027-01-02"


def in_ring(x, y, ring):
    inside = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > y) != (d > y) and x < a + (c - a) * (y - b) / (d - b):
            inside = not inside
        a, b = c, d
    return inside


def boundaries():
    features = json.loads((ROOT / "src/lib/map/district-boundaries.json").read_bytes())["features"]
    require(len(features) == 8 and all(f["geometry"]["type"] == "MultiPolygon" for f in features),
            "오산시 행정동 경계 파일 확인 필요")
    return [poly for f in features for poly in f["geometry"]["coordinates"]]


def coordinates(x, y, polygons):
    require(isinstance(x, (float, int)) and isinstance(y, (float, int))
            and math.isfinite(x) and math.isfinite(y)
            and any(in_ring(x, y, outer) and not any(in_ring(x, y, ring) for ring in holes)
                    for outer, *holes in polygons), "오산시 밖이거나 유효하지 않은 좌표")


def label(raw):
    text = " ".join(unicodedata.normalize("NFC", raw).split())
    # Never copy a general note, name of a representative or a private phone.
    require(text and len(text) <= 140 and not re.search(r"[<>@]|https?://|[0-9]{6}[- ]?[1-4][0-9]{6}", text)
            and not re.search(r"0\d{1,3}[.)\s-]*\d{3,4}[\s.-]*\d{4}", text),
            "공개 텍스트의 누락 또는 연락처 혼입")
    return text


def phone(raw):
    number = re.sub(r"[\s().-]", "", raw)
    found = re.fullmatch(r"(031|070)(\d{3,4})(\d{4})", number)
    return "-".join(found.groups()) if found else None


def time_pair(begin, end):
    if not begin and not end:
        return None
    for value in [begin, end]:
        require(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value), "운영시간 형식 변경")
    if begin == end == "00:00":
        return None
    require(begin < end, "종료가 시작보다 늦지 않은 시간대")
    return begin + "–" + end


def yes_no(value):
    require(value in {"Y", "N", ""}, "여부값 변경")
    return {"Y": True, "N": False, "": None}[value]


def positive(raw):
    require(re.fullmatch(r"[1-9]\d{0,4}", raw), "공개 수량값 형식 확인 필요")
    return int(raw)


def stable_id(prefix, name, address):
    identity = re.sub(r"\s+", "", name) + "|" + re.sub(r"\s+", "", address)
    return prefix + "-" + sha256(identity.encode("utf-8")).hexdigest()[:16]


def charger(row):
    def span(day):
        return time_pair(row[day + "운영시작시각"], row[day + "운영종료시각"])
    return {
        "detail": label(row["설치장소설명"]),
        "hours": {"weekday": span("평일"), "saturday": span("토요일"),
                  "sunday": None, "holiday": span("공휴일")},
        "manager": label(row["관리기관명"]),
        "capacity": positive(row["동시사용가능대수"]),
        "air": yes_no(row["공기주입가능여부"]),
        "mobile": yes_no(row["휴대전화충전가능여부"]),
    }


def mobility(row):
    # The national file combines two services. The operator's separate schedules
    # supersede its combined hours. Review both the URL and the dated facts together.
    require(row["예약접수인터넷주소"].rstrip("/") == MOBILITY_SITE and "1,700원" in row["차량이용요금"],
            "광역 예약처 또는 요금 재검토 필요")
    return {
        "phone": "031-378-7816",
        "guideUrl": MOBILITY_GUIDE,
        "bookingUrl": MOBILITY_SITE + "/",
        "detail": "처음 이용하려면 회원 등록과 심사가 필요해요. 방문 접수는 오산종합운동장 7번 출입구 안 21호에서 해요.",
        "fare": "10km까지 1,700원, 이후 5km마다 100원씩 추가돼요. 주차료는 별도예요.",
        "services": [
            {
                "name": "경기도 특별교통수단",
                "phone": "1666-0420",
                "hours": "24시간 운행",
                "booking": "광역센터는 24시간 전화로 접수해요. 홈페이지나 앱으로도 신청할 수 있어요.",
                "eligibility": "보행상 중증 장애인, 대중교통 이용이 어려워 일시적으로 휠체어를 쓰는 분 등",
                "detail": "경기도와 서울·인천을 운행해요. 처음에는 광역센터에 가입한 뒤 오산센터에 승인을 요청하세요.",
            },
            {
                "name": "오산시 대체수단",
                "phone": "031-378-7816",
                "hours": "07:00–21:00 운행",
                "booking": "7일 전부터 평일 09:00–18:00에 전화로 예약하세요. 당일 호출은 평일 07:00–21:00, 주말·공휴일 08:00–19:00에 받아요.",
                "eligibility": "대중교통 이용이 어려운 장애인, 국가유공자, 임산부, 65세 이상 어르신 등",
                "detail": "오산 밖은 경기·서울·인천의 병원 방문 목적으로 이용할 수 있어요.",
            },
        ],
    }


def inspection(row):
    require(row["자동차검사소유형"] == "민간", "검사소 유형 변경")
    fields = ["신규검사", "정기검사", "튜닝검사", "임시검사", "수리검사", "배출가스정밀검사", "택시미터검정"]
    services = [k for k in fields if yes_no(row[k + "여부"])]
    require("정기검사" in services, "정기검사 가능 여부 확인 필요")
    spans = []
    for pair in row["운영시간"].split("+"):
        found = re.fullmatch(r"(평일|토요일|일요일|공휴일):(\d\d:\d\d)~(\d\d:\d\d)", pair)
        require(found, "검사소 운영시간 형식 변경")
        span = time_pair(found[2], found[3])
        if span:
            spans.append(found[1] + " " + span)
    require(spans, "검사소 이용시간 누락")
    return {"kind": "민간", "hoursText": " · ".join(spans), "services": services,
            "guideUrl": INSPECTION_GUIDE}


def facility(cid, row, polygons):
    group, prefix, key, day, *_ = RELEASES[cid]
    require(row.get("제공기관코드") == "4000000" and row.get("제공기관명") == "경기도 오산시"
            and row.get("시도명", "경기도") == "경기도" and row.get("시군구명", "오산시") == "오산시"
            and row.get("시군구코드", "41370") == "41370", "오산시 제공 근거가 일치하지 않음")
    address = label(row["소재지도로명주소"])
    require(address.startswith("경기도 오산시 "), "오산시 도로명주소 확인 필요")
    name = label(row[key])
    require(row["데이터기준일자"] == day, "지역별 데이터 기준일 변경")
    lon, lat = float(row["경도"]), float(row["위도"])
    coordinates(lon, lat, polygons)
    item = {"id": stable_id(prefix, name, address), "name": name, "address": address,
            "lat": lat, "lon": lon, "asOf": day}
    contact = None
    if group == "chargers":
        item.update(charger(row))
        contact = phone(row["관리기관전화번호"])
    elif group == "mobility":
        item.update(mobility(row))
    elif group == "care":
        require(row["운영기관유형"] in ("법인", "사회적협동조합", "개인"), "운영기관 유형 변경")
        item.update(capacity=positive(row["정원수"]), operatorType=row["운영기관유형"])
        contact = phone(row["전화번호"])
    else:
        item.update(inspection(row))
        contact = phone(row["검사소전화번호"])
    if contact:
        item["phone"] = contact
    return item


def verify_snapshot(snapshot):
    require(list(snapshot) == ["sources", "chargers", "mobility", "care", "inspections"],
            "서비스 그룹 구성 변경")
    require([s["id"] for s in snapshot["sources"]] == list(RELEASES), "자료 출처 누락")
    areas = boundaries()
    for source in snapshot["sources"]:
        cid = source["id"]
        key, prefix, _, day, count, pairs, expected = RELEASES[cid]
        items = snapshot[key]
        require(len(items) == source["local"] == count and source["asOf"] == day and
                source["sha256"] == [expected] and source["license"] == LICENSES[cid] and
                source["headerSha256"] == HEADER_DIGESTS[cid], f"{cid} 배포본 변경")
        require(len({r["id"] for r in items}) == count and
                len({(r["lon"], r["lat"]) for r in items}) == pairs, f"{cid} 중복 또는 위치 변경")
        for r in items:
            coordinates(r["lon"], r["lat"], areas)
            require(r["asOf"] == day and r["address"].startswith("경기도 오산시 ")
                    and r["id"] == stable_id(prefix, label(r["name"]), label(r["address"])),
                    f"{cid} 시설명·주소·기준일 확인 필요")
            if "phone" in r:
                require(phone(r["phone"]) == r["phone"], "공개 전화 형식 오류")
    chargers = snapshot["chargers"]
    require(all(c["hours"]["sunday"] is None for c in chargers) and
            all(Counter(c["hours"][k] for c in chargers) == {None: 21, "05:00–23:00": 3}
                for k in ("saturday", "holiday")), "충전소 주말·공휴일 표기 확인 필요")
    require(all("정기검사" in r["services"] and "종합검사" not in r["services"]
                and "bookingUrl" not in r for r in snapshot["inspections"]), "검사 범위 확인 필요")
    require(all("hours" not in r and len(r["services"]) == 2 for r in snapshot["mobility"]),
            "교통약자 서비스 분리 확인 필요")


def collect(directory):
    polygons = boundaries()
    snapshot = {"sources": []}
    for cid, (group, _, _, day, count, _, digest) in RELEASES.items():
        info, rows = load_standard(cid, directory)
        require(info["headerSha256"] == HEADER_DIGESTS[cid] and info["sha256"] == [digest],
                f"{cid} 원본 변경. 오산시 항목과 제공 조건을 다시 대조하세요.")
        items = [facility(cid, row, polygons) for row in rows if row["제공기관코드"] == "4000000"]
        require(len(items) == count, f"{cid} 오산시 제공 건수 변경")
        info.update(provider="경기도 오산시", asOf=day, local=len(items), license=LICENSES[cid])
        if group in {"mobility", "inspections"}:
            info.update(guideChecked=GUIDES_CHECKED, guideUrl=items[0]["guideUrl"])
        snapshot["sources"].append(info)
        snapshot[group] = sorted(items, key=lambda item: (item["name"], item["address"]))
    verify_snapshot(snapshot)
    return snapshot


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, help="저장소 밖의 공식 JSON 원본 경로")
    parser.add_argument("--fetch", action="store_true", help="원본 네 종류를 메모리에 내려받아 대조")
    parser.add_argument("--write", action="store_true", help="모든 검증을 통과한 경우만 지역 파일 생성")
    args = parser.parse_args()
    if args.fetch and args.directory or args.write and not (args.fetch or args.directory):
        parser.error("--fetch 또는 --directory 중 한 가지만 선택하세요.")
    if args.directory or args.fetch:
        snapshot = collect(args.directory)
    else:
        snapshot = json.loads(TARGET.read_bytes())
        verify_snapshot(snapshot)
    if (args.directory or args.fetch) and not args.write:
        require(snapshot == json.loads(TARGET.read_bytes()), "오산시 공개본과 대조 필요")
    if args.write:
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        content = json.dumps(snapshot, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        TARGET.write_text(content, encoding="utf-8")
    for source in snapshot["sources"]:
        print(source["id"], source["asOf"], source["local"], "/", source["total"])


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError) as error:
        # Never print a failing source record or an untrusted free-text field.
        if type(error) is ValueError and str(error).startswith(tuple(RELEASES)):
            print(str(error), file=sys.stderr)
        else:
            print(f"지역 공공데이터 검증을 중단했습니다 ({type(error).__name__}).", file=sys.stderr)
        raise SystemExit(1)
