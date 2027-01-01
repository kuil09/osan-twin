"""Count data included in the national JSON downloads, without retaining row data."""

import argparse
import csv
import hashlib
import json
import math
import re
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

APP = Path(__file__).resolve().parents[2]


def kst():
    return datetime.now(timezone(timedelta(hours=9))).isoformat(timespec="seconds")


def check(url):
    if not url.startswith("https://www.data.go.kr/download/"):
        raise ValueError("Unsupported download")
    time.sleep(3)
    with urlopen(
        Request(
            url, headers={"Accept": "application/json", "User-Agent": "osan-twin/0.1 (public file review)"}
        ),
        timeout=54,
    ) as resp:
        if resp.status != 200 or resp.geturl() != url:
            raise ValueError("unexpected redirect")
        raw = resp.read(96 * 1024 * 1024)
    if len(raw) >= 96 * 1024 * 1024:
        raise ValueError("oversized download")
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


sectors = json.loads((APP / "src/lib/map/district-boundaries.json").read_bytes())["features"]
assert len(sectors) == 8 and all(p["geometry"]["type"] == "MultiPolygon" for p in sectors)


def inside(ring, x, y):
    yes = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > y) != (d > y) and x < a + (y - b) * (c - a) / (d - b):
            yes = not yes
        a, b = c, d
    return yes


@lru_cache(maxsize=18000)
def district(x, y):
    if not 126.93 < x < 127.16 or not 37.08 < y < 37.25:
        return ""
    for f in sectors:
        for outer, *holes in f["geometry"]["coordinates"]:
            if inside(outer, x, y) and not any(inside(h, x, y) for h in holes):
                return f["properties"]["name"]
    return ""


def norm(v):
    return re.sub("[^가-힣A-Za-z0-9]", "", v)


def summary(head, name):
    pk = head["key"]
    assert norm(name) == norm(head["file"])
    n = head["n"]
    codes = {label: code for code, label in head["codeMap"]}
    assert set(codes.values()) == set(head["columns"]) | {
        x for x in ("INSTT_NM", "INSTT_CODE") if x in codes.values()
    }
    keys = list(codes)
    # Only provider codes are retained. Do not export phone numbers or raw locations.
    cities = [
        codes[s]
        for s in keys
        if re.fullmatch(
            r"(소재지|행정|소속|시설소재지|설치장소|지자체)?(시군구명|시군명|시군구|시군구명칭|시군구명칭명)",
            s,
        )
    ]
    addresses = [
        codes[s]
        for s in keys
        if ("주소" in s or "소재지" in s)
        and not re.search("홈페이지|인터넷|웹|메일|URL|누리집|사이트|관리기관|담당|상세주소|시스템", s)
    ]
    xcols = [s for s in keys if s.endswith("경도") and s[:-2] + "위도" in keys]
    if "경도" in xcols:
        xcols = ["경도"]

    def ident(s):
        return bool(re.match(r"^(경기(?:도)?)?오산시(?:[가-힣A-Za-z0-9(]|$)", s))

    def other(s):
        return bool(
            re.match(
                r"^(?:서울|부산|대구|인천|광주|대전|울산|세종)(?:특별|광역|특별자치)시|^(?:경기도(?!오산시)|강원특별자치도|충청[남북]도|경상[남북]도|전라[남북]도|제주특별자치도|전북특별자치도)",
                s,
            )
        )

    def field(row, label):
        return str(row.get(codes.get(label)) or "").strip()

    geo_cols = [(codes[s], codes[s[:-2] + "위도"]) for s in xcols]
    stats = Counter()
    dongs = Counter()
    providers = Counter()
    pairs = Counter()
    dates = Counter()
    coords = set()
    hashlist = []
    for page in range(1, math.ceil(n / 10000) + 1):
        opts = {
            "publicDataPk": pk,
            "colNmList": head["columns"],
            "totalCount": n,
            "svcTableNm": head["src"],
            "perPage": 10000,
            "page": page,
        }
        url = "https://www.data.go.kr/download/standard.json?" + urlencode(opts, doseq=True)
        rows, sha = check(url)
        if not isinstance(rows, list) or len(rows) != min(10000, n - 10000 * (page - 1)):
            raise ValueError("count")
        hashlist.append([page, len(rows), sha])
        for row in rows:
            stats["observed"] += 1
            pc = field(row, "제공기관코드")
            if not re.fullmatch("[A-Za-z0-9_-]{1,26}", pc):
                pc = ""
            if pc:
                providers[pc] += 1
            self_org = pc == "4000000"
            if self_org:
                stats["provider"] += 1
            cities_v = {re.sub(r"\s+", "", str(row.get(c) or "")) for c in cities}
            addr_v = [re.sub(r"[\s\u200b]+", "", str(row.get(c) or "")) for c in addresses]
            named = bool(cities_v.intersection({"오산시", "경기도오산시", "경기오산시"}))
            located = any(ident(s) for s in addr_v)
            gps = []
            for xc, yc in geo_cols:
                try:
                    x, y = float(row[xc]), float(row[yc])
                except (KeyError, ValueError, TypeError):
                    continue
                if 124 < x < 132 and 32 < y < 39:
                    gps.append((x, y, district(x, y)))
            ok = [p for p in gps if p[2]]
            if not (named or located or ok or self_org):
                continue
            if self_org and not (named or located or ok):
                stats["providerOnly"] += 1
                continue
            other_city = any(re.search("[가-힣](시|군|구)$", s) and not ident(s) for s in cities_v)
            if other_city or any(other(a) for a in addr_v):
                stats["conflict"] += 1
                continue
            if not (named or located):
                stats["pointOnly"] += 1
                continue
            stats["local"] += 1
            if self_org:
                stats["localProvider"] += 1
            if pc:
                pairs[pc] += 1
            if named:
                stats["named"] += 1
            if located:
                stats["address"] += 1
            if gps:
                stats["coordinate"] += 1
                if len(ok) == len(geo_cols):
                    stats["inside"] += 1
                if len(ok) < len(gps):
                    stats["outside"] += 1
                for x, y, d in ok:
                    coords.add((x, y))
                    dongs[d] += 1
            date = field(row, "데이터기준일자")
            if re.fullmatch(r"20[0-9]{2}[-.][0-9]{1,2}[-.][0-9]{1,2}", date):
                dates[date] += 1
        del rows
    assert stats["observed"] == n
    return dict(
        key=pk,
        name=name,
        checked=kst(),
        header=head["url"],
        pages=hashlist,
        coordinatePairs=len(xcols),
        limit=head["cap"],
        stats=stats,
        providers=providers,
        localProviders=pairs,
        dongs=dongs,
        uniqueInside=len(coords),
        basis=dates,
        localFields=[s for s, c in codes.items() if c in cities + addresses],
    )


def fetch_one(pk, name):
    url = f"https://www.data.go.kr/download/columList.json?pk={pk}&ext=JSON"
    doc, _ = check(url)
    item = doc["tableVO"]
    if str(item.get("publicDataPk")) != pk or norm(name) != norm(doc["fileName"]):
        raise ValueError("Unexpected standard or missing official metadata")
    head = {
        "key": pk,
        "file": doc["fileName"],
        "url": url,
        "n": int(doc["totalCount"]),
        "cap": item.get("limit"),
        "src": item["svcTableNm"],
        "columns": item["colNmList"],
        "codeMap": [[i["columCode"], i["columNm"]] for i in doc["columList"]],
    }
    if not head["columns"] or not 0 <= head["n"] <= 50000:
        raise ValueError("Check updated file metadata, size or portal limit")
    return summary(head, name)


def main():
    parser = argparse.ArgumentParser(
        description="One explicit public standard file. 1 header and up to 5 file requests."
    )
    parser.add_argument("--fetch", required=True, metavar="PUBLIC_STANDARD_ID")
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument(
        "--out", required=True, type=Path, help="New aggregate JSON, never overwrites a result"
    )
    args = parser.parse_args()
    key = args.fetch
    with (args.root / "portal-standard/standards.csv").open(encoding="utf-8-sig", newline="") as f:
        names = {v["목록키"]: v["목록명"] for v in csv.DictReader(f)}
    if len(names) != 300 or not key.isdigit() or key not in names:
        parser.error("Expected a 20th-edition standard key")
    if args.out.exists():
        parser.error("Output already exists")
    result = fetch_one(key, names[key])
    with args.out.open("x", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print(key, result["stats"].get("observed", 0), result["stats"].get("local", 0))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Validation requires Python without -O")
    main()
