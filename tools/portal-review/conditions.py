"""Separate publication evidence from search labels, and compare Gyeonggi titles offline."""

import hashlib
import json
import re
from collections import defaultdict
from urllib.parse import parse_qs, urlsplit

OPEN = "이용허락범위 제한 없음"
RESTRICT = "11월에 제한 조건"
CREDIT = "11월에 출처 표시"
RULE = re.compile("비영리|변경금지|상업적 이용금지|동일조건변경허락")


def terms(kind, search, monthly, detail=""):
    """Evidence for a reviewer, never a grant of rights or a decision to publish."""
    if kind == "LINKED":
        return "원 제공처 확인"
    combined = " ".join([search or "", monthly or "", detail or ""])
    if search == OPEN and monthly and RULE.search(monthly):
        return RESTRICT
    if search == OPEN and monthly and "제 1유형" in monthly:
        return CREDIT
    if RULE.search(combined):
        return "이용·변경 조건"
    if "제3자" in combined:
        return "제3자 권리"
    if "저작자표시" in combined or "제 1유형" in combined:
        return "출처 표시"
    if kind == "STD":
        return "표준별 확인"
    if search == monthly == OPEN:
        return "양쪽 제한 없음 표기"
    if monthly and "제 0유형" in monthly:
        return "11월 제0유형"
    return "비교 정보 부족"


def check_terms(base, live, refs, choices, city, dest, portal, save, types):
    """Check a fixed set of 129 metadata records. Never call anything during a build."""
    directory = base / "portal-rights"
    data = json.loads((directory / "checks.json").read_bytes())
    groups = defaultdict(list)
    for key in refs:
        if key != "75668":  # separate linked ID, not a FILE or API
            groups[key].append("기존 근거")
    for key in city:
        groups[key].append("오산권 기관")
    for x in choices.values():
        for key in (x["대표ID"], *x["연관ID"].split()):
            if key not in {"282126", "275366", "74422"}:  # linked, check the owner
                groups[key].append("도입 검토")
    for key in ("15178764", "15149332", "15148290", "15148289"):
        groups[key].append("경기 연계 대조")
    for key in ("15160586", "15062804", "15121937"):
        groups[key].append("목록 기준")
    assert set(groups) == set(data) and len(data) == 129
    results = []
    verified = {}
    for key, r in data.items():
        row = live.execute(
            """select l.kind,l.name,l.terms, d.terms as original from live l
                 left join ref.d d using(kind,id) where l.id=?""",
            (key,),
        ).fetchone()
        own = r["license"]
        kind = row["kind"]
        url = portal(kind, key)
        assert r["url"] == url.replace("/data/", "/catalog/").replace(".do", ".json")
        if r.get("sha"):
            raw = (directory / (key + ".json")).read_bytes()
            assert hashlib.sha256(raw).hexdigest() == r["sha"]
            obj = json.loads(raw)
            assert str(obj["identifier"]) == key and obj["@type"] == "Dataset"
            assert (obj.get("license") or {}).get("name", "") == own
            assert obj.get("dateModified", "") == r["revision"]
        else:
            assert key in city and r["source"] == "공식 배포 대조 32종"
        tag = terms(kind, row["terms"], row["original"], own)
        verified[key] = own
        if not own:
            action = "개별 고지에 조건명 없음. 표준 제공기관과 해당 파일의 고지 확인"
        elif "제3자" in own:
            action = "제3자 권리와 원본의 이용 범위부터 확인"
        elif "제 1유형" in own:
            action = "기관·자료명·원문과 가공 범위 표시"
        else:
            action = "배포본·제공처 조건과 신청 목적 별도 확인"
        results.append(
            [
                key,
                types[kind],
                row["name"],
                " · ".join(dict.fromkeys(groups[key])),
                tag,
                own,
                action,
                row["terms"],
                row["original"],
                r["revision"],
                r["source"],
                r["checked"],
                url,
                r["url"],
                r.get("sha", ""),
            ]
        )
    results.sort(key=lambda x: (not x[5] or x[5] == OPEN, x[5] == OPEN, x[0]))
    assert (
        save(
            dest / "36_권리표기대조.csv",
            "목록키 자료유형 목록명 검토범위 권리대조 개별고지 확인할일 검색표기 허락_11월 원문수정일 확인근거 대조일 원문URL 메타데이터URL JSON해시".split(),
            results,
        )
        == 129
    )
    return verified


def normalized(name):
    # Only the Gyeonggi prefix, delimiters and spacing are ignored. Dates and qualifiers matter.
    return re.sub(r"[\s_·,]+", "", re.sub(r"^경기도(?:[_ ]+)", "", name))


def provincial(live, links, manual, dest, portal, safe_url, save):
    """Keep one row per linked source. A title match must never supply a portal LINKED ID."""
    index = defaultdict(list)
    for key, kind, name in live.execute("select id,kind,name from live where org='경기도' order by id"):
        index[normalized(name)].append((key, kind, name))
    results = []
    single = multiple = 0
    for k, name, org, url, modified in links.execute(
        "select k,name,org,url,mod from data where host='data.gg.go.kr' order by k"
    ):
        u = urlsplit(url)
        assert u.hostname == "data.gg.go.kr" and safe_url(url) == url
        options = index.get(normalized(name), [])
        if len(options) == 1:
            single += 1
            status = "명칭 후보 1건"
        elif options:
            multiple += 1
            status = "명칭 후보 복수"
        else:
            status = "같은 명칭 없음"
        note = ""
        if manual.get(k) == "282126":
            assert options[0][0] == "15178764"
            note = "9개 노선은 연계 원문 기준. 파일의 공공누리 제1유형과 월별 배포판을 구별"
        if name == "경기도_경기도국민안전체험관홈페이지 공휴일":
            note = "비슷한 자료 15149332가 있음. 수시 1회성으로 최신 휴관일 검증 전 적용 보류"
        results.append(
            [
                "L-" + k,
                manual.get(k, ""),
                name,
                org,
                modified[:10],
                url,
                parse_qs(u.query).get("infId", [""])[0],
                status,
                len(options),
                " ".join(v[0] for v in options),
                " / ".join(x[2] for x in options),
                " ".join(portal(t, i) for i, t, _ in options),
                note,
            ]
        )
    results.sort(key=lambda x: (not x[-1], not x[1], x[2], x[0]))
    count = save(
        dest / "37_경기연계명칭대조.csv",
        "비교키 연계원문ID 연계명 제공기관 연계수정일 제공처URL 경기서비스ID 명칭대조 후보수 파일_API후보ID 후보명 후보URL 참고".split(),
        results,
    )
    assert (count, single, multiple) == (2123, 1301, 24)
    return {
        "received": count,
        "single": single,
        "multiple": multiple,
        "unmatched": count - single - multiple,
    }
