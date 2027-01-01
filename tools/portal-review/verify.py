"""Read-only delivery checks for the nationwide review. No network or credentials."""

import argparse
import base64
import gzip
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

from catalog import (
    COLUMNS,
    CONTROL,
    FILENAMES,
    SEARCH,
    TYPES,
    WEB_TOTAL,
    digest,
    load,
    portal,
    read,
    safe_url,
)
from publish import PROJECT, SUFFIX, TITLE


def validate_rows(data, report, packed):
    labels = packed["labels"]
    fields = set(packed["fields"])
    primary = set()
    named = {}
    checks = {}
    pending = iter(packed["chunks"])
    for kind, name in FILENAMES.items():
        rows = read(data / name)
        count = 0
        ids = set()
        while count < report["received"][kind]:
            tag, size, encoded = next(pending)
            chunk = json.loads(gzip.decompress(base64.b64decode(encoded, validate=True)))
            assert len(chunk) == size and tag == TYPES[kind] and size > 0
            for record in chunk:
                r = next(rows)
                assert list(r) == COLUMNS
                assert not any(CONTROL.match(v) for v in r.values())
                i = r["목록키"]
                k = r["비교키"]
                assert k not in ids and r["목록명"] and r["검토판정"]
                ids.add(k)
                assert r["자료유형"] == tag and r["지역단서"] and r["활용주제"]
                if kind == "LINKED":
                    assert re.fullmatch(r"L-[0-9a-f]{26}", k)
                    assert r["제공처URL"] and safe_url(r["제공처URL"]) == r["제공처URL"]
                    if i:
                        named[k[2:]] = i
                        assert r["포털URL"] == portal(kind, i)
                    else:
                        assert r["포털URL"] == ""
                    assert not r["심의_11월"]
                else:
                    assert k == kind + "-" + i and r["포털URL"] == portal(kind, i)
                    assert i not in primary
                    primary.add(i)
                if i in ("15076764", "15025538", "15114144", "15139220", "15180130", "282126"):
                    checks[i] = r["검토판정"]
                decoded = [labels[v] if j in fields else v for j, v in enumerate(record)]
                decoded[2] = kind + "-" + i if kind != "LINKED" else "L-" + decoded[2]
                assert [r[COLUMNS[j]] for j in PROJECT] == decoded
                count += 1
            del chunk
        assert next(rows, None) is None and count == len(ids) == report["received"][kind]
        print(tag, count, flush=True)
    assert next(pending, None) is None
    assert len(primary) == 103885 and len(named) == 15
    assert named == {
        r["비교키"]: r["원문ID"] for r in read(data / "09_연계원문_교차확인.csv") if r["비교키"]
    }
    assert checks == {
        "15076764": "우선 검증",
        "15025538": "교정 반영",
        "15114144": "보류",
        "15139220": "보류",
        "15180130": "범위 차이",
        "282126": "시범 대조",
    }


def validate_excel(book):
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with ZipFile(book) as z:
        assert z.testzip() is None
        work = ET.fromstring(z.read("xl/workbook.xml"))
        assert len(work.findall(".//s:sheet", ns)) == 10
        count = 0
        for i in range(1, 11):
            root = ET.fromstring(z.read(f"xl/worksheets/sheet{i}.xml"))
            assert root.find(".//s:pane", ns) is not None
            assert root.find('.//s:c[@t="e"]', ns) is None
            formulas = root.findall(".//s:f", ns)
            assert all("#REF!" not in (v.text or "") for v in formulas)
            count += len(formulas)
            if i == 1:
                for a, n in {
                    "F10": 257505,
                    "G9": 115405,
                    "C24": 300,
                    "D24": 226,
                    "E24": 102,
                    "F24": 2110580,
                    "G24": 11464,
                }.items():
                    v = root.find(f'.//s:c[@r="{a}"]/s:v', ns)
                    assert v is not None and float(v.text) == n
            else:
                t = ET.fromstring(z.read(f"xl/tables/table{i - 1}.xml"))
                assert t.find("s:autoFilter", ns) is not None
        print("Workbook checked, formula count", count)


def verify(data, out, book):
    report = load(data / "manifest.json")
    assert report["webTotal"] == WEB_TOTAL
    assert sum(report["service"].values()) == 372910 and sum(report["received"].values()) == 257505
    assert sum(x[4] for x in report["linked"]) == 115405
    assert report["queries"] == {"정상": 943, "04": 256, "04 (비JSON · 로그만)": 1}
    for kind, expected in SEARCH.items():
        assert report["service"][kind] == expected
    assert sum(report["decisions"].values()) == 25 and report["flags"] == {}
    with ZipFile(out / (TITLE + "근거자료" + SUFFIX + ".zip")) as z:
        assert z.testzip() is None
        assert set(z.namelist()) == {
            "manifest.json",
            "먼저읽기.md",
            "목록제공신청_초안.txt",
            *report["sha256"],
        }
        assert json.loads(z.read("manifest.json")) == report
        for f, h in report["sha256"].items():
            assert digest(data / f) == hashlib.sha256(z.read(f)).hexdigest() == h
    html = (out / (TITLE + "일람" + SUFFIX + ".html")).read_text(encoding="utf-8")
    assert html.count("</script>") == 1 and "innerHTML" not in html
    payload = re.split(r"const PACK\s*=\s*", html, maxsplit=1)[1].split(";\n", 1)[0]
    decoded = json.loads(payload)
    del html, payload
    assert decoded["columns"] == [COLUMNS[k] for k in PROJECT]
    validate_rows(data, report, decoded)
    assert len(list(read(data / "07_표준항목_20차.csv"))) == 6555
    assert len(list(read(data / "19_표준기관코드대조.csv"))) == 17181
    assert len(list(read(data / "34_오산관련성추가확인.csv"))) == 4
    assert len(list(read(data / "35_표준요약과전문.csv"))) == 300
    assert Counter(x["기관"] for x in read(data / "14_오산발행36건.csv"))["경기도 오산시"] == 29
    assert len(list(read(data / "12_기존근거78건.csv"))) == 78
    rights = list(read(data / "36_권리표기대조.csv"))
    assert len(rights) == len({x["목록키"] for x in rights}) == 129
    assert all(x["자료유형"] == "표준데이터셋" for x in rights if not x["개별고지"])
    assert sum(not x["개별고지"] for x in rights) == 24
    city = list(read(data / "14_오산발행36건.csv"))
    assert all("제 1유형" in x["이용허락"] for x in city if x["목록키"] == "15033599")
    assert sum("제 1유형" in x["이용허락"] for x in city) == 1
    gg = list(read(data / "37_경기연계명칭대조.csv"))
    assert len(gg) == len({r["비교키"] for r in gg}) == 2123
    assert sum(int(r["후보수"]) > 0 for r in gg) == 1325
    assert sum(int(r["후보수"]) > 1 for r in gg) == 24
    assert next(r["파일_API후보ID"] for r in gg if r["연계원문ID"] == "282126") == "15178764"
    counts = Counter()
    for row in read(data / "18_일차분류집계.csv"):
        if row["관점"] == "권리 대조":
            counts[row["분류"]] += int(row["건수"])
    assert counts["11월에 제한 조건"] == 3752 and counts["11월에 출처 표시"] == 6704
    assert sum(counts.values()) == 257505
    if book:
        validate_excel(book)
    print("OK · all published CSV and offline search rows matched")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--data", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--book", type=Path)
    a = cli.parse_args()
    if not __debug__:
        raise RuntimeError("Validation requires Python without -O")
    verify(a.data, a.out, a.book)
