"""Build the Osan metadata inventory offline from official responses and research notes.

No credential, outbound request, website parsing or dependency on the app runtime.
See docs/public-data-audit.md for the inputs, observation date and limitations.
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
import sqlite3
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from conditions import check_terms, provincial, terms

TYPES = {"FILE": "파일데이터", "API": "오픈 API", "STD": "표준데이터셋", "LINKED": "연계데이터"}
KINDS = {"fileData": "FILE", "openapi": "API", "standard": "STD", "linkedData": "LINKED"}
GJ = "광주광역시 빅데이터 통합플랫폼"
LAW = "한국법제연구원"
TODAY = date(2027, 1, 2)
WEB = {"FILE": 91212, "API": 12189, "STD": 300, "LINKED": 261436}
WEB_STANDARD_ROWS = 13089
SEARCH = {"FILE": 91329, "API": 12255, "STD": 301, "LINKED": 269025}
WEB_TOTAL = 377926
MONTHLY = {"FILE": 91003, "API": 12107, "STD": 300}
RECOMMEND = {
    "exclude": "기존 이용",
    "upgrade": "교체 검토",
    "review": "참고 이력",
}
DISPLAY = {
    "api": "실시간·주기 API",
    "offline": "배포에 반영",
    "api_snapshot": "API 저장본",
    "support": "보조 근거",
    "metadata_only": "메타데이터",
    "catalog_only": "목록 참고",
    "reference": "참고 문서",
    "archived": "이전 자료",
}
SENSITIVE = re.compile(
    r"(?:[\?&](?:servicekey|access_token|token|key|api_key|apikey|authkey|password|secret|sessionid)=|[\r\n\x00-\x1f])",
    re.I,
)
MAIL = re.compile(r"\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b", re.I)
CELL = re.compile(r"(?<![0-9])01[016789][- .]\d{3,4}[- .]\d{4}(?![0-9])")
ILLEGAL = re.compile(r"[\x00-\x1f\u200b-\u200f\ufeff]+")
CONTROL = re.compile(r"^[=+\-@＝＋－＠]")


def clean(value):
    if not isinstance(value, str):
        return "" if value is None else value
    v = ILLEGAL.sub(" ", value).strip()
    return CELL.sub("연락처 생략", MAIL.sub("연락처 생략", v))


def safe_url(value):
    if not value or SENSITIVE.search(value) or len(value) > 1750:
        return ""
    try:
        x = urlsplit(value)
        if x.scheme not in ("http", "https") or not x.hostname or x.username or x.password:
            return ""
    except ValueError:
        return ""
    return value.strip()


def xcell(value):
    v = clean(value)
    return "'" + v if isinstance(v, str) and CONTROL.match(v) else v


def load(path):
    return json.loads(path.read_bytes())


def read(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


class Sheet:
    def __init__(self, path, head):
        self.file = path.open("w", encoding="utf-8-sig", newline="")
        self.writer = csv.writer(self.file)
        self.head = head
        self.count = 0
        self.write(head)
        self.count = 0

    def write(self, row):
        assert len(row) == len(self.head), (len(row), self.head)
        self.writer.writerow([xcell(v) for v in row])
        self.count += 1

    def close(self):
        self.file.close()
        return self.count


def save(path, head, rows):
    s = Sheet(path, head)
    for row in rows:
        s.write(row)
    return s.close()


def dbopen(path):
    handle = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    handle.row_factory = sqlite3.Row
    return handle


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for piece in iter(lambda: f.read(1024 * 512), b""):
            h.update(piece)
    return h.hexdigest()


def portal(kind, key):
    suffix = dict(FILE="fileData", API="openapi", STD="standard", LINKED="linkedData")[kind]
    assert key.isdigit()
    return f"https://www.data.go.kr/data/{key}/{suffix}.do"


def age(day):
    try:
        return (TODAY - date.fromisoformat(day[:10])).days
    except (TypeError, ValueError):
        return None


def fresh(dates):
    if not dates:
        return "기준일 미제공"
    days = [age(d) for d in dates]
    days = [n for n in days if n is not None and n >= 0]
    if not days:
        return "기준일 대조"
    if min(days) > 730:
        return "2년 초과"
    if min(days) > 365:
        return "1년 초과"
    if max(days) > 365:
        return "신구 혼재"
    return "최근 1년"


def standards(base, dest):
    rows = list(read(base / "portal-standard/standards.csv"))
    releases = base / "portal-main/allstd/reports"
    evidence = {f.stem: load(f) for f in releases.glob("*.json")}
    live = dbopen(base / "portal-main/search/live.sqlite")
    forms = {x["id"]: x["form"] for x in live.execute("select id,form from live where kind='STD'")}
    actors = list(read(base / "portal-standard/standard-agencies.csv"))
    assert len(rows) == 300 and len(actors) == 12428
    counts = Counter(a["목록키"] for a in actors)
    providers = Counter(a["목록키"] for a in actors if a["제공기관코드"] == "4000000")
    assert sum(providers.values()) == 62
    fields = list(read(base / "portal-standard/standard-fields.csv"))
    numbers = Counter(x["표준연번"] for x in fields)
    result = {}
    summary = []
    for item in rows:
        i = item["목록키"]
        assert i in forms and i not in result
        assert int(item["항목수"]) == numbers[item["표준연번"]]
        assert int(item["메타행수"]) == counts[i] and int(item["오산시메타행수"]) == providers[i]
        detail = evidence.get(i, {})
        if detail:
            assert i == detail["key"] and detail["name"] == item["목록명"]
        s = Counter(detail.get("stats", {}))
        n = s["observed"]
        assert sum(x[1] for x in detail.get("pages", [])) == n
        assert s["local"] >= s["inside"] and s["local"] >= s["address"] and s["local"] >= s["named"]
        dates = sorted(detail.get("basis", {}))
        topic = "기관 링크" if forms[i] == "LINK" else "포털 배포"
        if not detail:
            status = "기관 원문 대조 필요" if forms[i] == "LINK" else "파일 확인 필요"
        elif not n:
            status = "통합 파일 0행"
        elif n >= 50000:
            status = "상한 5만 행"
        else:
            status = "반환분 대조"
        candidate = "지역 대조 필요"
        if s["local"]:
            candidate = fresh(dates)
        elif s["pointOnly"] or s["providerOnly"] or s["conflict"]:
            candidate = "위치 재검증"
        elif n > 0:
            candidate = "반환분 명시 행 없음"
        state = detail.copy()
        state.update(
            status=status,
            form=topic,
            local=s["local"],
            age=candidate,
            typ=item["소관기관(전문)"],
            provider=providers[i],
            cycle=item["갱신주기(전문)"],
            recent=dates[-1] if dates else "",
            earliest=dates[0] if dates else "",
            number=item["표준연번"],
            agency=counts[i],
        )
        result[i] = state

        def metric(v):
            return v if n else ""

        summary.append(
            [
                item["표준연번"],
                i,
                item["목록명"],
                topic,
                item["소관기관(전문)"],
                item["갱신주기(전문)"],
                int(item["항목수"]),
                counts[i],
                providers[i],
                status,
                n if detail else "",
                metric(s["local"]),
                metric(s["address"]),
                metric(s["named"]),
                metric(s["coordinate"]),
                metric(s["inside"]),
                metric(detail.get("uniqueInside")),
                metric(s["outside"]),
                metric(s["conflict"]),
                metric(s["pointOnly"]),
                metric(s["providerOnly"]),
                state["earliest"],
                state["recent"],
                candidate,
                portal("STD", i),
                detail.get("checked", ""),
                detail.get("header", ""),
            ]
        )
    assert len(result) == 300 and len(fields) == 6555
    save(
        dest / "05_표준300종.csv",
        "연번 목록키 목록명 제공방식 소관기관 갱신주기 항목수 기관메타행_7월 오산시발행행_7월 파일대조 반환행 오산지역행 주소일치 시군구일치 좌표있음 시내좌표완비행 고유시내좌표 시외좌표행 소재충돌행 좌표만일치 제공기관만일치 가장이른기준일 최근기준일 지역행시점 원문URL 대조시각KST 공식파일메타".split(),
        summary,
    )
    save(dest / "06_표준기관_20260703.csv", list(actors[0]), [list(x.values()) for x in actors])
    save(dest / "07_표준항목_20차.csv", list(fields[0]), [list(x.values()) for x in fields])
    save(
        dest / "08_표준파일_검증기록.csv",
        ["목록키", "명칭", "공식다운로드", "조회시각", "파일조각", "반환행", "응답SHA256"],
        (
            [i, s["name"], s["header"], s["checked"], n, c, h]
            for i, s in result.items()
            for n, c, h in s.get("pages", [])
        ),
    )
    return result


def linked_checks(base, db, dest):
    """Only publish numeric portal keys independently matched to the full triple."""
    found = {}
    checks = []

    def include(i, org, title, url, note):
        matches = list(
            db.execute("select k,mod from data where org=? and name=? and url=?", (org, title, url))
        )
        assert len(matches) <= 1 and i.isdigit()
        key = ""
        if matches:
            key = matches[0]["k"]
            assert key not in found
            found[key] = i
        checks.append(
            [
                i,
                org,
                title,
                "세 항목 일치" if key else "원문 별도 확인",
                key,
                portal("LINKED", i),
                safe_url(url),
                note,
            ]
        )

    for x in read(base / "portal-linked/linked.partial.csv"):
        include(x["linked_id"], x["provider"], x["title"], x["publisher_url"], x["metadata_url"])
    for x in load(base / "portal-linked/gwangju/evidence.json")["manualChecks"]:
        include(x["page"].split("/")[-2], GJ, x["title"], x["source"], x["topic"])
    for x in read(base / "portal-linked/catalog-other/candidates.csv"):
        include(
            x["포털 링크"].split("/")[-2],
            x["제공기관"],
            x["목록명"],
            x["원기관 링크"],
            x["사용 전 확인사항"],
        )
    assert "282126" in found.values()
    save(
        dest / "09_연계원문_교차확인.csv",
        "원문ID 기관 제목 비교결과 비교키 포털URL 제공처URL 근거또는주의".split(),
        checks,
    )
    return found


def linked_coverage(db, dest):
    queries = {r["m"]: r for r in db.execute("select * from q where not code")}
    assert queries["portal-linked"]["tot"] == SEARCH["LINKED"]
    field = {}
    for m, q in queries.items():
        p = json.loads(q["pt"])
        if (
            p.get("organizations") == GJ
            and p.get("brm")
            and q["tot"]
            and not (set(p) - set("page size dataType sort sortOrder organizations brm".split()))
        ):
            if p["brm"] in field:
                assert field[p["brm"]]["tot"] == q["tot"]
            field[p["brm"]] = q
    assert len(field) == 16 and sum(r["tot"] for r in field.values()) == 164313
    rows = []

    def compare(name, group, total, known):
        assert total >= known
        rows.append(
            [name, group, total, known, total - known, round(100 * known / total, 3) if total else ""]
        )

    by_topic = dict(db.execute("select a,count(*) from data where org=? group by 1", (GJ,)))
    assert not set(by_topic) - set(field)
    for title, r in sorted(field.items(), key=lambda t: -t[1]["tot"]):
        compare("광주 제공처 분류", title, r["tot"], by_topic.get(title, 0))

    grouped = {k: Counter() for k in (GJ, LAW, "기타 기관 합계", "전체")}
    for row in db.execute("select org,substr(mod,1,7) as mo,count(*) as n from data group by 1,2"):
        key = row["org"] if row["org"] in (GJ, LAW) else "기타 기관 합계"
        grouped[key][row["mo"]] += row["n"]
        grouped["전체"][row["mo"]] += row["n"]
    sums = Counter()
    seen = []
    for ix in (12, *range(12), 13):
        r = queries[f"mo-{ix}"]
        p = json.loads(r["pt"])
        if ix in (12, 13):
            assert r["tot"] == 0
            compare("수정월", "2026년 이전" if ix == 12 else "2027년 이후", r["tot"], 0)
            continue
        label = f"2026-{ix + 1:02}"
        assert p["gte"] == label + "-01" and p["lt"] == (
            "2027-01-01" if ix == 11 else f"2026-{ix + 2:02}-01"
        )

        def number(k):
            return queries.get(f"{k}-{ix}", {"tot": 0})["tot"]

        gj, law = number("gjmo"), number("lawmo")
        parts = {GJ: gj, LAW: law, "기타 기관 합계": r["tot"] - gj - law}
        compare("수정월", label, r["tot"], grouped["전체"][label])
        for k, v in parts.items():
            sums[k] += v
            if r["tot"]:
                seen.append(("수정월 · " + k, label, v, grouped[k][label]))
    assert sum(sums.values()) == SEARCH["LINKED"] and sums[GJ] == 164313 and sums[LAW] == 64602
    assert len(
        [
            1
            for r in queries.values()
            if r["tot"] == sums[GJ] and json.loads(r["pt"]).get("organizations") == GJ
        ]
    )
    for k, v in sums.items():
        compare("발행처", k, v, sum(grouped[k].values()))
    for args in seen:
        compare(*args)
    save(dest / "10_연계모수_차이.csv", "구분 범위 검색서비스합계 수신조합 차이 대조율퍼센트".split(), rows)
    return [x for x in rows if x[0] == "발행처"]


def compare_month(live, dest):
    labels = (
        "대조유형 자료유형 목록키 현재명칭 11월명칭 현재목록수정일 11월목록수정일 제공기관 포털URL".split()
    )
    delta = Sheet(dest / "11_11월목록과차이.csv", labels)
    stats = {}
    for kind in MONTHLY:
        summary = Counter()
        sql = """select l.id,l.name,d.name,l.mod,d.mod,l.org from live l
               left join ref.d d using(kind,id) where l.kind=? and
               (d.id is null or l.name!=d.name or substr(l.mod,1,10)!=substr(d.mod,1,10)) order by l.id"""
        for i, current, old, day, previous, org in live.execute(sql, (kind,)):
            change = []
            if old is None:
                change.append("검색에만")
            else:
                if old != current:
                    change.append("명칭 변경")
                if day[:10] != previous[:10]:
                    change.append("수정일 차이")
            summary.update(change)
            delta.write(
                [
                    " · ".join(change),
                    TYPES[kind],
                    i,
                    current,
                    old,
                    day[:10],
                    (previous or "")[:10],
                    org,
                    portal(kind, i),
                ]
            )
        for i, name, day, org in live.execute(
            """select d.id,d.name,d.mod,d.org from ref.d d
                left join live l using(kind,id) where d.kind=? and l.id is null order by d.id""",
            (kind,),
        ):
            summary["11월에만"] += 1
            delta.write(["11월에만", TYPES[kind], i, "", name, "", day[:10], org, portal(kind, i)])
        assert SEARCH[kind] == MONTHLY[kind] + summary["검색에만"] - summary["11월에만"]
        stats[kind] = dict(summary)
    delta.close()
    return stats


def reference_rows(base, live, dest):
    rows = list(read(base / "portal-existing/portal-existing.csv"))
    DISPLAY.update(
        {
            "batch": "일괄 반영",
            "relay_only": "중계기만",
            "approval_unknown": "승인 상태 확인 필요",
            "alternative": "대조 자료",
        }
    )
    results = {}
    tally = Counter()
    sheet = Sheet(
        dest / "12_기존근거78건.csv",
        "자료유형 목록키 기존표기 이력유형 판정 대조결과 공식목록명 검토범위 레포지터리근거 소스목록ID 포털URL".split(),
    )
    for row in rows:
        i = row["id"]
        kind = KINDS[row["portal_type"].split(";")[0]]
        label = RECOMMEND[row["recommendation"]]
        if row["mode"] == "alternative":
            label = "기존 대조용"
        if row["numeric_join_allowed"] == "True":
            match = live.execute("select name from live where id=? and kind=?", (i, kind)).fetchone()
            assert match and i not in results
            results[i] = label
            link = portal(kind, i)
        else:
            assert kind == "LINKED"
            match = None
            link = safe_url(row["portal_url"])
        tally[row["recommendation"]] += 1
        sheet.write(
            [
                TYPES[kind],
                i,
                row["name"],
                DISPLAY[row["mode"]],
                label,
                "키·유형 일치" if match else "번호 단독 매칭 제외",
                match[0] if match else "",
                row["scope"],
                row["evidence"],
                row["source_catalog_ids"],
                link,
            ]
        )
    assert sheet.close() == 78 and len(results) == 77
    assert tally == Counter(exclude=46, upgrade=7, review=25)
    return results


def proposals(live, manual, dest):
    source = Path(__file__).with_name("decisions.psv")
    with source.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter="|"))
    assert list(map(int, (x["순위"] for x in rows))) == list(range(1, len(rows) + 1))
    ids = {r[0]: r[1] for r in live.execute("select id,kind from live")}
    for i in manual.values():
        assert i not in ids
        ids[i] = "LINKED"
    lookup = {}
    for r in rows:
        i = r["대표ID"]
        r["자료유형"] = TYPES[ids[i]]
        r["공식URL"] = portal(ids[i], i)
        r["추가URL"] = " ".join(portal(ids[j], j) for j in r["연관ID"].split())
        assert i not in lookup and r["출시제한"]
        lookup[i] = r
    save(dest / "13_도입판정.csv", list(rows[0]), (list(r.values()) for r in rows))
    return lookup


EVIDENCE = {
    "20_지역배포5종.csv": "current/current.csv",
    "21_추가검증7종.csv": "extra/evidence.csv",
    "22_좌표교차검증.csv": "extra/geo/summary.csv",
    "23_공식메타점검.csv": "official/evidence.csv",
    "24_교체대상.csv": "stale-alternatives/summary.csv",
    "25_발급기와와이파이.csv": "stale-alternatives/verified.csv",
    "26_교통과폐기물.csv": "extended/summary.csv",
    "27_강좌대관검사보건.csv": "learning/summary.csv",
    "28_좌표추가검증.csv": "point-only/summary.csv",
    "29_연계추가5종.csv": "linked-samples/linked-samples.csv",
    "30_기능중복검토.csv": "linked-samples/verify/feature-check.csv",
    "31_포털외기존경로.csv": "official-alternatives.csv",
    "32_표준독립검증.csv": "../portal-standard/scratch/verified-standards.csv",
    "33_공식조회기록.csv": "../portal-main/search/records.csv",
    "34_오산관련성추가확인.csv": "direct/summary.csv",
    "35_표준요약과전문.csv": "../portal-standard/standards.csv",
}


def transfer_evidence(base, dest):
    for name, rel in EVIDENCE.items():
        rows = list(read(base / "portal-existing" / rel))
        assert rows and all(None not in r for r in rows)

        # Keep public references, aggregate figures and hashes. Omit research-machine paths.
        def sanitize(v):
            if v is None:
                return ""
            if (
                "/Users/" in v
                or "/private/tmp/" in v
                or "/tmp/" in v
                or SENSITIVE.search(v.replace("\n", " ").replace("\r", " "))
            ):
                return ""
            return v

        save(dest / name, list(rows[0]), ([sanitize(v) for v in r.values()] for r in rows))


def extra_conditions(base):
    with (base / "portal-linked/15062804.csv").open(encoding="cp949", newline="") as f:
        return {
            (r["목록유형"], r["목록키"]): r["심의 유형"].strip()
            for r in csv.DictReader(f)
            if r["심의 유형"].strip()
        }


def side_reports(base, dest, live, links, stand, choices, refs, approval, reviewed):
    from screen import CITY_NOTES

    city = Sheet(
        dest / "14_오산발행36건.csv",
        "기관 목록키 목록명 목록수정일 제공형태 자료이력 제안 이용허락 포털URL 허락표기_검색".split(),
    )
    for i, why in CITY_NOTES.items():
        x = live.execute("select org,name,mod,form,terms from live where id=?", (i,)).fetchone()
        city.write(
            [
                x["org"],
                i,
                x["name"],
                x["mod"][:10],
                x["form"],
                refs.get(i, "추가 검토"),
                why,
                reviewed[i],
                portal("FILE", i),
                x["terms"],
            ]
        )
    assert city.close() == 36
    ids = {k for r in choices.values() for k in [r["대표ID"], *r["연관ID"].split()]}
    apis = Sheet(
        dest / "15_후보API_조건.csv",
        "목록키 목록명 제공기관 연결기능 수수료_11월 신청트래픽_11월 허락표기_검색 승인_11월 허락_11월 주기_11월 원문URL".split(),
    )
    for i in sorted(ids):
        x = live.execute(
            """select l.name,l.org,l.terms,d.fee,d.calls,d.terms as original,d.freq from live l
                          left join ref.d d using(kind,id) where l.id=? and l.kind='API'""",
            (i,),
        ).fetchone()
        if not x:
            continue
        names = " · ".join(
            r["제안"] for r in choices.values() if i == r["대표ID"] or i in r["연관ID"].split()
        )
        apis.write(
            [
                i,
                x["name"],
                x["org"],
                names,
                x["fee"],
                x["calls"],
                x["terms"],
                approval.get(("API", i)),
                x["original"],
                x["freq"],
                portal("API", i),
            ]
        )
    apis.close()
    agencies = Counter()
    for org, n in links.execute("select org,count(*) from data group by org"):
        agencies[("LINKED", org)] = n
    for t, org, n in live.execute("select kind,org,count(*) from live group by kind,org"):
        agencies[(t, org)] = n
    save(
        dest / "16_수신기관집계.csv",
        ["자료유형", "제공기관", "수신건수"],
        ([TYPES[t], org if org else "기관명 공란", n] for (t, org), n in agencies.most_common()),
    )
    x = load(base / "portal-main/allstd/extra-official.json")
    assert x["totalCount"] == 0 and x["fileName"] == "전국영재교육기관"
    st = Counter()
    for r in stand.values():
        s = r.get("stats", {})
        st["headers"] += int("stats" in r)
        st["link"] += int(r["form"] == "기관 링크")
        st["truncated"] += int(r["status"] == "상한 5만 행")
        st["empty"] += int(r["status"] == "통합 파일 0행")
        st["confirmed"] += int(r["local"] > 0)
        st["local"] += r["local"]
        st["observed"] += s.get("observed", 0)
        st["pointOnly"] += s.get("pointOnly", 0)
        st["providerOnly"] += s.get("providerOnly", 0)
        st["conflicts"] += s.get("conflict", 0)
    return dict(st)


COLUMNS = "자료유형 목록키 비교키 목록명 기관 기관구분 대분류 중분류 목록수정일 키워드 방식 확장자 허락표기 갱신주기_11월 비용_11월 트래픽_11월 지역단서 활용주제 기존근거 검토판정 이유 표준오산행 표준최근기준일 포털URL 제공처URL 심의_11월 허락_11월 권리대조 개별고지".split()
FILENAMES = {
    "FILE": "01_파일데이터.csv",
    "API": "02_오픈API.csv",
    "STD": "03_표준데이터셋.csv",
    "LINKED": "04_연계데이터_확보분.csv",
}


def all_rows(live, links, manual, stand):
    for t in MONTHLY:
        sql = """select l.*, d.freq,d.fee,d.calls,d.terms as original from live l left join ref.d d using(kind,id)
               where l.kind=? order by l.id"""
        for x in live.execute(sql, (t,)):
            r = dict(x)
            i = r["id"]
            assert i.isdigit() and r["url"].split("/")[-2] == i
            r["key"] = t + "-" + i
            r["external"] = ""
            if t == "STD" and not r["org"] and i in stand:
                r["org"] = stand[i]["typ"]
                r["itype"] = "표준 소관"
            yield r
    for x in links.execute("select k,name,org,a,b,mod,kw,url,ft,des from data order by rowid"):
        yield dict(
            kind="LINKED",
            id=manual.get(x["k"], ""),
            key="L-" + x["k"],
            name=x["name"],
            org=x["org"],
            itype="",
            cat=x["a"],
            topic=x["b"],
            mod=x["mod"],
            kw=x["kw"],
            form="기관 연계",
            fmt=x["ft"],
            terms="",
            freq="",
            fee="",
            calls="",
            cols="",
            des=x["des"],
            external=safe_url(x["url"]),
        )


def write_inventory(live, links, stand, manual, refs, choices, dest, approval, reviewed):
    from screen import CITY, CITY_NOTES, PUBLIC, SCHOOL, screen

    sheets = {t: Sheet(dest / n, COLUMNS) for t, n in FILENAMES.items()}
    osan = Sheet(dest / "17_오산지역과단서.csv", COLUMNS)
    direct = {x["공공데이터포털번호"]: x["활용판정"] for x in read(dest / "34_오산관련성추가확인.csv")}
    direct.update(
        {
            "15117595": "수도사업자 목록이다. 단수 일정이나 수질 관측 없음",
            "15126279": "평택권 합산 관할. 오산시 단독 재해율로 사용할 수 없음",
            "15133265": "관할 구역의 조사 사례품 내역. 주민 신청 대상 정보가 아님",
        }
    )
    group = Counter()
    seen = set()
    flagged = Counter()
    for row in all_rows(live, links, manual, stand):
        t = row["kind"]
        i = row["id"]
        st = stand.get(i)
        city = row["org"] in {CITY, SCHOOL, PUBLIC}
        if city:
            assert i in CITY_NOTES
            seen.add(i)
        own = reviewed.get(i, "")
        comparison = terms(t, row["terms"], row.get("original"), own)
        label, reach, note, why = screen(row, st, city)
        prev = refs.get(i, "")
        if i in choices:
            r = choices[i]
            note, why = r["판정"], r["제안"] + " · " + r["오산근거"]
        elif i in direct:
            note, why = "지역성 상세 판단", direct[i]
        elif i == "15180130":
            note, why = "범위 차이", "검색에서만 추가된 표준. 전용 다운로드가 0행"
        elif city:
            note, why = (prev if prev and prev != "참고 이력" else "기관별 검토"), CITY_NOTES[i]
        elif prev and prev != "참고 이력":
            note = prev
            why = {
                "교체 검토": "이전 버전 사용 이력. 최신 원본과 별도 대조",
                "기존 이용": "이미 앱 근거로 사용. 중복 추가 제외",
                "기존 대조용": "기존 자료 검증에 활용",
            }[prev]
        if t == "LINKED" and not row["external"]:
            flagged["링크 생략"] += 1
        data = [
            TYPES[t],
            i,
            row["key"],
            row["name"],
            row["org"],
            row["itype"],
            row["cat"],
            row["topic"],
            row["mod"][:10],
            row["kw"].strip("[]"),
            row["form"],
            row["fmt"],
            row["terms"],
            row["freq"],
            row["fee"],
            row["calls"],
            reach,
            label,
            prev,
            note,
            why,
            st["local"] if st and st.get("stats", {}).get("observed") else "",
            st["recent"] if st else "",
            portal(t, i) if i else "",
            row["external"],
            approval.get((t, i)),
            row.get("original"),
            comparison,
            own,
        ]
        sheets[t].write(data)
        if city or reach.startswith("오산") or i in choices or prev:
            osan.write(data)
        for field, value in (
            ("지역", reach),
            ("주제", label),
            ("판정", note),
            ("허락", row["terms"] or "원기관 확인"),
            ("권리 대조", comparison),
        ):
            group[t, field, value] += 1
    assert seen == set(CITY_NOTES)
    save(
        dest / "18_일차분류집계.csv",
        ["유형", "관점", "분류", "건수"],
        ([TYPES[t], k, v, n] for (t, k, v), n in sorted(group.items())),
    )
    counts = {t: s.close() for t, s in sheets.items()}
    assert counts == {**SEARCH, "LINKED": 153620}
    return counts, osan.close(), dict(flagged)


def provider_comparison(base, dest, stand):
    """Observed data providers cannot be used to infer the portal's institution total."""
    from collections import defaultdict

    old = defaultdict(list)
    aliases = defaultdict(set)
    titles = {x["목록키"]: x["목록명"] for x in read(base / "portal-standard/standards.csv")}
    for x in read(base / "portal-standard/standard-agencies.csv"):
        pc = x["제공기관코드"]
        old[x["목록키"], pc].append(x)
        aliases[pc].add(x["제공기관명"])
    new = {(i, pc) for i, item in stand.items() for pc in item.get("providers", {})}
    city = "4000000"
    assert len(new) == 16226 and len(old) == 12418 and len(new & set(old)) == 11463
    report = Sheet(
        dest / "19_표준기관코드대조.csv",
        "목록키 표준명 제공방식 발행코드 기관명_7월근거 대조유형 메타행수_7월 기관행수_반환분 오산소재행_반환분 배포상태 자료시점_오산 최근기준일_오산 포털URL".split(),
    )
    for i, pc in sorted(set(old) | new):
        st = stand[i]
        before = old[i, pc]
        agency = " · ".join(sorted({r["제공기관명"] for r in before}))
        if not agency and pc and len(aliases[pc]) == 1:
            agency = next(iter(aliases[pc]))
        after = st.get("providers", {}).get(pc)
        tag = "양쪽 기록" if before and after else ("7월에만" if before else "배포에만")
        report.write(
            [
                i,
                titles[i],
                st["form"],
                pc,
                agency,
                tag,
                len(before),
                after,
                st.get("localProviders", {}).get(pc, 0) if after else "",
                st["status"],
                st["age"],
                st["recent"],
                portal("STD", i),
            ]
        )
    assert report.close() == 17181
    return {
        "agencyJuly": 12418,
        "agencyFile": 16226,
        "agencyBoth": 11463,
        "agencyCityJuly": sum(pc == city and bool(r) for (_, pc), r in old.items()),
        "agencyCityFile": sum(pc == city for _, pc in new),
    }


def make(base, dest):
    dest.mkdir(exist_ok=True, parents=True)
    live = dbopen(base / "portal-main/search/live.sqlite")
    live.execute("attach ? as ref", ((base / "portal-main/browse.sqlite").resolve().as_uri() + "?mode=ro",))
    links = dbopen(base / "portal-main/search/links.sqlite")
    assert dict(live.execute("select kind,count(*) from ref.d group by 1")) == MONTHLY
    assert sum(WEB.values()) - WEB["STD"] + WEB_STANDARD_ROWS == WEB_TOTAL
    stand = standards(base, dest)
    manual = linked_checks(base, links, dest)
    groups = linked_coverage(links, dest)
    changes = compare_month(live, dest)
    refs = reference_rows(base, live, dest)
    choices = proposals(live, manual, dest)
    approval = extra_conditions(base)
    from screen import CITY_NOTES

    reviewed = check_terms(base, live, refs, choices, CITY_NOTES, dest, portal, save, TYPES)
    gg = provincial(live, links, manual, dest, portal, safe_url, save)
    stats = side_reports(base, dest, live, links, stand, choices, refs, approval, reviewed)
    stats.update(provider_comparison(base, dest, stand))
    transfer_evidence(base, dest)
    print("Checked population, existing references, sources and evidence", flush=True)
    found, focused, flags = write_inventory(
        live, links, stand, manual, refs, choices, dest, approval, reviewed
    )
    row_counts = [
        (
            TYPES[t],
            WEB[t],
            MONTHLY.get(t),
            SEARCH[t],
            found[t],
            SEARCH[t] - found[t],
            round(100 * found[t] / SEARCH[t], 3),
            {
                "FILE": "검색 ID",
                "API": "검색 ID",
                "STD": "검색 ID · 표준 종류",
                "LINKED": "기관·제목·제공처 URL 조합",
            }[t],
        )
        for t in TYPES
    ]
    save(
        dest / "00_대조범위.csv",
        "자료유형 화면_표준은종류 11월_목록 검색서비스 수신 차이 대조율퍼센트 단위".split(),
        row_counts,
    )
    meta = dict(
        asOf=str(TODAY),
        web=WEB,
        webTotal=WEB_TOTAL,
        webStandardRows=WEB_STANDARD_ROWS,
        monthly=MONTHLY,
        service=SEARCH,
        received=found,
        delta=changes,
        standard=stats,
        linked=groups,
        linkedPageMatches=len(manual),
        provincial=gg,
        rights=dict(sorted(Counter(r["권리대조"] for r in read(dest / "36_권리표기대조.csv")).items())),
        focused=focused,
        decisions=Counter(x["판정"] for x in choices.values()),
        flags=flags,
        queries=Counter(x["결과코드"] for x in read(dest / "33_공식조회기록.csv")),
        sourceFiles={
            s: digest(base / s)
            for s in [
                "portal-rights/checks.json",
                "portal-linked/15062804.csv",
                "portal-main/15121937.csv",
                "portal-standard/attachment-1.hwpx",
                "portal-standard/attachment-2.hwpx",
            ]
        },
    )
    meta["sha256"] = {p.name: digest(p) for p in sorted(dest.glob("*.csv"))}
    (dest / "manifest.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    live.close()
    links.close()
    print(
        json.dumps({k: meta[k] for k in ("received", "focused", "flags", "standard")}, ensure_ascii=False)
    )
    return meta


if __name__ == "__main__":
    import argparse

    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--root", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    a = cli.parse_args()
    if not __debug__:
        raise RuntimeError("Validation requires Python without -O")
    make(a.root, a.out)
