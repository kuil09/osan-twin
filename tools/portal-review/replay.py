"""Rebuild the three read-only staging tables from the public 2027-01-02 capture.

Only the bulk CSV and the authorized search-service results are inputs. No live
requests, cookies or API keys. The run also emits a public, parameter-limited log.
"""

import argparse
import csv
import gzip
import hashlib
import json
import re
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit

from catalog import MONTHLY, SEARCH, Sheet, digest

PARAMS = set("brm dataType extensions gte keyword lt organizations page size sort sortOrder".split())
BATCH = {f"file5k-{i}" for i in range(1, 20)} | {"apibulk", "api5k-2", "api5k-3", "std"}
REPAIR = {f"edge-{i}" for i in (25000, 30000, 35000, 70000)}


def connect(path):
    if path.exists():
        raise FileExistsError(f"Choose an empty destination: {path.name}")
    db = sqlite3.connect(path)
    db.executescript("PRAGMA journal_mode=OFF;PRAGMA synchronous=OFF;")
    return db


def monthly(source, destination):
    cols = "id kind name topic org freq vol fmt kw mod form des area fee terms calls url oid".split()
    keys = "목록키 목록유형 목록명 분류체계 제공기관 업데이트_주기 전체행 확장자(데이터포맷) 키워드 수정일 제공형태 설명 공간범위 비용부과유무 이용허락범위 신청가능_트래픽 목록_URL 제공기관코드".split()
    db = connect(destination / "browse.sqlite")
    db.execute("CREATE TABLE d (" + ",".join(k + " TEXT" for k in cols) + ",PRIMARY KEY(kind,id))")
    with source.open(encoding="cp949", newline="") as f:
        rows = ([row[k.replace("_", " ")].strip() for k in keys] for row in csv.DictReader(f))
        db.executemany("INSERT INTO d VALUES (" + ",".join("?" for _ in cols) + ")", rows)
    assert dict(db.execute("select kind,count(*) from d group by kind")) == MONTHLY
    db.commit()
    db.close()


def link_key(org, name, url):
    # The response for LINKED lacks the portal ID. Keep partial overlaps by different publishers.
    sig = json.dumps([org, name, url], ensure_ascii=False).encode()
    return hashlib.sha256(sig).hexdigest()[:26]


def put(db, items, tag, when):
    cols = "dataName organization firstBrmName secondBrmName updateDate keywords detailPageUrl extension dataDescription".split()
    rows = []
    for item in items:
        assert item["dataType"] == "LINKED"
        a = [item[c] or "" for c in cols]
        rows.append([link_key(a[1], a[0], a[6]), *a[:6], urlsplit(a[6]).netloc, *a[6:], tag, when])
    db.executemany("insert or ignore into data values(?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)


def primary(db, items):
    cols = "dataType dataName firstBrmName secondBrmName organization institutionType updateDate keywords dataProvisionType extension dataDescription useScopeCode columns detailPageUrl".split()
    rows = []
    for item in items:
        key = item["detailPageUrl"].split("/")[-2]
        assert key.isdigit() and item["dataType"] in MONTHLY
        rows.append([key] + [str(item[c] or "").strip() for c in cols])
    db.executemany("insert or ignore into live values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)


def replay(source, destination):
    destination.mkdir(parents=True, exist_ok=True)
    p = destination / "search"
    p.mkdir(exist_ok=True)
    monthly(source / "portal-linked/15062804.csv", destination)
    db = connect(p / "live.sqlite")
    db.execute(
        "CREATE TABLE live(id text,kind text,name text,cat text,topic text,org text,itype text,mod text,kw text,form text,fmt text,des text,terms text,cols text,url text,PRIMARY KEY(kind,id))"
    )
    links = connect(p / "links.sqlite")
    links.executescript("""
        CREATE TABLE data(k text PRIMARY KEY,name text,org text,a text,b text,mod text,kw text,host text,url text,ft text,des text,f text,ts text);
        CREATE TABLE q(m text PRIMARY KEY,ts text,n int,tot int,pt text,code text);
    """)
    public = Sheet(
        p / "records.csv", "응답명 조회시각KST HTTP 결과코드 응답합계 반환행 요청조건 응답SHA256".split()
    )
    logs = source / "portal-main/search"
    seen = set()
    for req in map(json.loads, (logs / "activity.ndjson").read_text().splitlines()):
        if "params" not in req:
            continue
        label = req["name"]
        assert re.fullmatch(r"[0-9a-zA-Z_-]+", label) and label not in seen
        seen.add(label)
        params = req["params"]
        assert set(params) <= PARAMS and req["status"] == 200
        filt = json.dumps(params, ensure_ascii=False, sort_keys=True)
        if "errorCode" in req:
            # One non-JSON service error. The collector retained only its code and digest.
            assert req["errorCode"] == "04" and label == "test1-8"
            public.write([label, req["when"], 200, "04 (비JSON · 로그만)", "", "", filt, req["sha"]])
            continue
        raw = gzip.decompress((logs / (label + ".json.gz")).read_bytes())
        assert hashlib.sha256(raw).hexdigest() == req["sha"]
        doc = json.loads(raw)
        del raw
        payload = doc.get("result", {})
        items = payload.get("data", [])
        code = doc.get("OpenAPI_ServiceResponse", {}).get("cmmMsgHeader", {}).get("returnReasonCode", "")
        total = payload.get("sum")
        when = req["when"]
        public.write([label, when, 200, code or "정상", total, len(items), filt, req["sha"]])
        if params.get("dataType") == "LINKED":
            links.execute("insert into q values(?,?,?,?,?,?)", [label, when, len(items), total, filt, code])
            put(links, items, label, when)
        elif label in BATCH | REPAIR:
            assert total == SEARCH[params["dataType"]]
            primary(db, items)
        elif label == "general":
            assert total == sum(SEARCH[t] for t in MONTHLY)
    assert BATCH | REPAIR <= seen and public.close() == 1200
    assert dict(db.execute("select kind,count(*) from live group by kind")) == {
        k: SEARCH[k] for k in MONTHLY
    }
    assert links.execute("select count(*) from data").fetchone()[0] == 153620
    for h in (db, links):
        h.commit()
        h.close()
    print(
        "Verified", len(seen), "responses. 15062804 SHA-256", digest(source / "portal-linked/15062804.csv")
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--root", type=Path, required=True)
    cli.add_argument("--destination", type=Path, required=True, help="Empty portal-main folder")
    a = cli.parse_args()
    replay(a.root, a.destination)
