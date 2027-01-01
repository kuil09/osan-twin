#!/usr/bin/env python3
"""Rebuild the national standards inventory from four official snapshots.
Python 3.9+, stdlib only. Writes under the selected staging root. No HTML or search API calls.
"""

import argparse
import csv
import hashlib
import io
import json
import re
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT: Path
PORTAL = "https://www.data.go.kr"
LIST = PORTAL + "/tcs/dss/selectDataSetList.do"
NOTICE = (
    PORTAL + "/bbs/rcr/selectRecsroom.do?Std=PDTY04&atchFileId=FILE_000000003528776"
    "&bindCndCtgry=PDTY04&cndCtgryBigdata=N&cndCtgryCardNews=&cndCtgryContest="
    "&cndCtgryEdc=N&cndCtgryEtc=N&cndCtgryLaword=N&cndCtgryNews=N&cndCtgryStd=Y"
    "&originId=PDS_0000000001252&pageIndex=1&pageUnit=10&searchCondition2=2"
    "&searchCondition3=&searchKeyword1=&searchOrder="
)
DOWNLOAD = PORTAL + "/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003528776&fileDetailSn="
ATTACHMENTS = {
    1: (
        "공공데이터 제공 표준 20차 제개정 전문",
        2664887,
        "7c34f3e7d28313bd2e596cfd8eb6b64483297faa081bc90905e3363ddbd3f964",
    ),
    2: (
        "공공데이터 제공 표준 현황(2025.10월)",
        127587,
        "578406c9b99c78884b8694b8447989ee518cb9cb875647b359a52707551a3cc8",
    ),
}
META = PORTAL + "/data/15121937/fileData.do"
META_DIRECT = PORTAL + "/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003671255&fileDetailSn=1"
CATALOG = PORTAL + "/data/15062804/fileData.do"
CATALOG_DIRECT = (
    PORTAL + "/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007788130&fileDetailSn=1&insertDataPrcus=N"
)
CATALOG_DATE = "2026-11-30"
CATALOG_SHA = "cc049d0c98f98b934bdb1cac130d7856c476996f110dbcbc25a6c16d98b972d1"
META_SHA = "ab3ccec8f646bbc049febe4a35c6a5f0cbdc932af9341a1526199455e4ebd82b"
PUBLICATION_DATE = "2025-10-31"
METADATA_DATE = "2026-07-03"
CHECKED_KST = "2027-01-02"
PORTAL_STANDARD_ROWS = 13089  # Manually checked on the portal, not queried when rebuilding.
HP = "{http://www.hancom.co.kr/hwpml/2011/paragraph}"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def get_attachments(download):
    for n, (title, expected_bytes, expected_hash) in ATTACHMENTS.items():
        path = ROOT / f"attachment-{n}.hwpx"
        if not path.exists() and download:
            # Fetch only the two named official attachment files once.
            with urllib.request.urlopen(DOWNLOAD + str(n), timeout=40) as response:
                blob = response.read(expected_bytes + 1)
            check(
                len(blob) == expected_bytes and hashlib.sha256(blob).hexdigest() == expected_hash,
                f"Official attachment changed, verify manually: {title}",
            )
            path.write_bytes(blob)
        check(
            path.is_file()
            and path.stat().st_size == expected_bytes
            and hashlib.sha256(path.read_bytes()).hexdigest() == expected_hash,
            f"Verify {path.name}",
        )


def norm(name):
    return re.sub(r"[\s·]", "", name)


def text(cell):
    return " ".join("".join("".join(node.itertext()) for node in cell.iter(HP + "t")).split())


def paragraphs(number):
    # Only top-level tables count. Some description cells contain nested code tables.
    with ZipFile(ROOT / f"attachment-{number}.hwpx") as z, z.open("Contents/section0.xml") as source:
        depth = 0
        for event, item in ET.iterparse(source, events=("start", "end")):
            if event == "start":
                depth += 1
                continue
            depth -= 1
            if depth == 1:
                line = "".join("".join(e.itertext()) for e in item.findall(HP + "run/" + HP + "t")).strip()
                tables = []
                for table in item.findall(HP + "run/" + HP + "tbl"):
                    tables.append(
                        [
                            [text(cell) for cell in row.findall(HP + "tc")]
                            for row in table.findall(HP + "tr")
                        ]
                    )
                yield line, tables
                item.clear()


def standards():
    heading = [
        "연번",
        "표준데이터셋 명칭",
        "주기",
        "소관기관",
        "제공기관",
        "표준데이터셋제공시스템",
        "비고",
    ]
    tables = [t for _, group in paragraphs(2) for t in group if t[0] == heading]
    check(len(tables) == 1, "Unexpected number of summary tables")
    summary = tables[0][1:]
    check([r[0] for r in summary] == list(map(str, range(1, 301))), "Summary serials incomplete")
    check(len({norm(r[1]) for r in summary}) == 300 and all(len(r) == 7 for r in summary), "Invalid names")
    basic, fields = {}, {}
    current = None
    for line, group in paragraphs(1):
        title = re.fullmatch(r"(\d+)\s*\)\s*(.+)", line)
        if title:
            current = title[1]
            check(
                current not in basic and norm(summary[int(current) - 1][1]) == norm(title[2]),
                "Summary and full-text titles differ at " + current,
            )
        for t in group:
            if not current:
                continue
            if t[0] == ["항목", "내용"]:
                check(current not in basic and len(t) == 7, "Malformed overview: " + current)
                check(
                    [r[0] for r in t[3:]]
                    == ["소관기관", "제공기관", "표준데이터셋 제공시스템", "갱신주기"],
                    "Unknown overview fields",
                )
                basic[current] = [r[1] for r in t[3:]]
            if t[0][:2] == ["NO", "항목명"]:
                check(current in basic and current not in fields, "Unpaired definition: " + current)
                check(
                    all(len(r) == 7 and r[1] and r[2] in ("필수", "선택", "") for r in t[1:]),
                    "Unknown field row format",
                )
                fields[current] = t[1:]
                current = None  # Ignore the trailing forms in the document.
    check(
        len(basic) == len(fields) == 300 and sum(map(len, fields.values())) == 6555,
        "Incomplete definitions",
    )
    return summary, basic, fields


def agency_metadata(path):
    raw = path.read_bytes()
    check(hashlib.sha256(raw).hexdigest() == META_SHA, "Expected 15121937 CSV, 2026-07-03 release")
    data = raw.decode("cp949")
    csv.field_size_limit(2000000)
    records = csv.reader(io.StringIO(data, newline=""))
    header = next(records)
    check(
        header
        == [
            "목록키",
            "목록명",
            "키워드",
            "제공기관명",
            "제공기관코드",
            "목록유형",
            "서비스 유형",
            "데이터포맷",
            "요청변수",
            "출력결과",
            "주기",
            "전체행",
        ],
        "Unknown metadata header",
    )
    # Non-STD rows in this release have CSV irregularities. Check each STD record
    # independently against the original line, and require full-value equality.
    strict = [
        (i, next(csv.reader([s], strict=True))) for i, s in enumerate(data.splitlines(), 1) if ",STD," in s
    ]
    check(
        [r for _, r in strict] == [r for r in records if len(r) == 12 and r[5] == "STD"],
        "STD parse mismatch",
    )
    check(len(strict) == data.count(",STD,") == 12428, "Unexpected number of STD rows")
    check([i for i, _ in strict] == list(range(83705, 96133)), "STD source lines changed")
    for i, r in strict:
        check(
            len(r) == 12
            and r[5:8] == ["STD", "FILE", "csv"]
            and re.fullmatch(r"\d{8}", r[0])
            and re.fullmatch(r"[0-9B]\d{6}", r[4])
            and r[1].endswith("표준데이터"),
            f"Unknown metadata row {i}",
        )
    return header, strict


def national_catalog(path, summary, by_id, by_serial):
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    check(digest.hexdigest() == CATALOG_SHA, "Expected 15062804 CSV, 2026-11-30 release")
    with path.open(encoding="cp949", newline="") as f:
        reader = csv.reader(f)
        header = next(reader)
        check(
            header[:3] == ["목록키", "목록유형", "목록명"] and header[33] == "목록 URL",
            "Catalog columns changed",
        )
        entries = [dict(zip(header, r)) for r in reader if r[1] == "STD"]
    check(
        len(entries) == len({r["목록키"] for r in entries}) == len({r["목록명"] for r in entries}) == 300,
        "Expected 300 unique national listings",
    )
    check(set(by_id) <= {r["목록키"] for r in entries}, "A July standard was removed")
    names = {norm(r[1]): r[0] for r in summary}
    catalog = {}
    for r in entries:
        cid, title = r["목록키"], r["목록명"]
        check(
            r["목록 URL"] == f"{PORTAL}/data/{cid}/standard.do"
            and r["표준데이터여부"] == "Y"
            and r["제공기관코드"] == "AAAAAAA",
            "Check catalog source " + cid,
        )
        # July's exact ID connects the single renamed national listing with the 20th revision.
        label = title
        if cid == "15021147":
            label = by_serial[by_id[cid]][1]
            check(
                (label, title) == ("전국향토문화유적표준데이터", "전국향토유산표준데이터"), "Check rename"
            )
        check(label.endswith("표준데이터"), "Expected a national standard")
        stem = label.removesuffix("표준데이터")
        matched = [names[k] for k in {norm(stem), norm(stem.removeprefix("전국"))} if k in names]
        check(len(matched) == 1 and matched[0] not in catalog, "Ambiguous national title " + title)
        sn = matched[0]
        if cid in by_id:
            check(by_id[cid] == sn and by_serial[sn] == (cid, label, r["목록 URL"]), "ID mismatch " + cid)
        catalog[sn] = r
    check(set(catalog) == {r[0] for r in summary}, "Unmatched official standards")
    return catalog


def write_csv(name, headings, rows):
    with (ROOT / name).open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(headings)
        for row in rows:
            check(len(row) == len(headings), f"{name}: unexpected row width")
            check(
                not any(str(v).lstrip().startswith(("=", "+", "-", "@")) for v in row),
                "Check spreadsheet formula",
            )
            writer.writerow(row)


def main():
    global ROOT
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True, help="Staged public release inputs")
    parser.add_argument("--download", action="store_true", help="Get missing official HWPX files only")
    args = parser.parse_args()
    ROOT = (args.root / "portal-standard").resolve()
    ROOT.mkdir(parents=True, exist_ok=True)
    args.metadata = ROOT.parent / "portal-main" / "15121937.csv"
    args.catalog = ROOT.parent / "portal-linked" / "15062804.csv"
    get_attachments(args.download)
    summary, basic, fields = standards()
    header, agency_rows = agency_metadata(args.metadata)
    by_name = {norm(r[1]): r[0] for r in summary}
    by_serial, by_id, grouped = {}, {}, defaultdict(list)
    output = []
    for line, row in agency_rows:
        catalog_id, name = row[:2]
        label = name[: -len("표준데이터")]
        options = {norm(label)}
        if label.startswith("전국"):
            options.add(norm(label[2:]))
        candidates = [by_name[s] for s in options if s in by_name]
        check(len(candidates) == 1, "Ambiguous official name: " + name)
        sn = candidates[0]
        url = f"{PORTAL}/data/{catalog_id}/standard.do"
        check(
            by_serial.setdefault(sn, (catalog_id, name, url)) == (catalog_id, name, url),
            "Multiple catalog IDs",
        )
        check(by_id.setdefault(catalog_id, sn) == sn, "Multiple standard IDs")
        grouped[sn].append(row)
        output.append([*row, sn, line, METADATA_DATE, url, META])
    check(len(by_serial) == len(by_id) == 179, "Catalog match count changed")
    check(all(r[5] for r in summary if r[0] not in grouped), "Check supplying systems")
    catalog = national_catalog(args.catalog, summary, by_id, by_serial)
    write_csv(
        "standard-agencies.csv",
        [*header, "표준연번", "원문행번호", "메타자료기준일", "전국표준URL", "메타원문URL"],
        output,
    )

    national, columns, cycle_diffs, odd_no, missing_type = [], [], [], [], []
    for row in summary:
        sn, name, cycle = row[:3]
        agency = grouped[sn]
        item = catalog[sn]
        catalog_id, title, url = item["목록키"], item["목록명"], item["목록 URL"]
        search = LIST + "?" + urllib.parse.urlencode({"keyword": title})
        sizes = Counter(r[2] for r in fields[sn])
        if cycle.split("(")[0].strip() != basic[sn][3].split("(")[0].strip():
            cycle_diffs.append(int(sn))
        for index, field in enumerate(fields[sn], 1):
            if unicodedata.normalize("NFKC", field[0]) != str(index):
                odd_no.append([int(sn), index, field[0]])
            if not field[2]:
                missing_type.append([int(sn), index, field[1]])
            columns.append([sn, name, index, *field[:3], field[5]])
        national.append(
            [
                *row,
                *basic[sn],
                len(fields[sn]),
                sizes["필수"],
                sizes["선택"],
                sizes[""],
                catalog_id,
                title,
                len(agency),
                len({r[4] for r in agency}),
                sum(r[4] == "4000000" for r in agency),
                url,
                search,
                PUBLICATION_DATE,
                METADATA_DATE,
                NOTICE,
                CATALOG_DATE,
                item["분류체계"],
                item["등록일"],
                item["수정일"],
                by_serial.get(sn, ("", "", ""))[1],
                CATALOG,
            ]
        )
    write_csv(
        "standards.csv",
        [
            "표준연번",
            "표준데이터셋 명칭",
            "주기(요약)",
            "소관기관(요약)",
            "제공기관(요약)",
            "제공시스템(요약)",
            "비고(요약)",
            "소관기관(전문)",
            "제공기관(전문)",
            "제공시스템(전문)",
            "갱신주기(전문)",
            "항목수",
            "필수",
            "선택",
            "필수여부공란",
            "목록키",
            "목록명",
            "메타행수",
            "기관수",
            "오산시메타행수",
            "전국표준URL",
            "포털검색URL",
            "요약기준일",
            "메타자료기준일",
            "공식원문URL",
            "전국목록기준일",
            "분류체계",
            "전국목록등록일",
            "전국목록수정일",
            "7월목록명",
            "전국목록원문URL",
        ],
        national,
    )
    write_csv(
        "standard-fields.csv",
        ["표준연번", "표준데이터셋 명칭", "원문표행순서", "원문NO", "항목명", "구분", "표현형식/단위"],
        columns,
    )
    pairs = Counter((r[0], r[4]) for _, r in agency_rows)
    stats = {
        "national_standards": len(national),
        "field_definitions": len(columns),
        "portal_standard_rows_as_seen": PORTAL_STANDARD_ROWS,
        "agency_metadata_rows": len(agency_rows),
        "difference_not_confirmed_additions": PORTAL_STANDARD_ROWS - len(agency_rows),
        "catalog_ids": len(catalog),
        "unmatched_standards": len(summary) - len(catalog),
        "july_agency_catalog_ids": len(by_id),
        "national_without_july_agency_metadata": len(catalog) - len(by_id),
        "july_ids_missing_in_november": 0,
        "renamed_id": "15021147",
        "november_catalog_rows_modified_after_as_of": sum(
            r["수정일"] > CATALOG_DATE for r in catalog.values()
        ),
        "distinct_agency_codes": len({r[4] for _, r in agency_rows}),
        "distinct_catalog_agency_pairs": len(pairs),
        "pairs_with_multiple_metadata_rows": sum(v > 1 for v in pairs.values()),
        "duplicate_full_rows": len(agency_rows) - len({tuple(r) for _, r in agency_rows}),
        "osan_agency_rows": sum(r[4] == "4000000" for _, r in agency_rows),
        "empty_record_counts": sum(not r[11] for _, r in agency_rows),
        "cycle_unit_disagreements_by_serial": cycle_diffs,
        "field_number_issues_serial_position_literal": odd_no,
        "missing_required_classification": missing_type,
    }
    manifest = {
        "observed_date_kst": CHECKED_KST,
        "portal_inventory": LIST,
        "official_standard_count_as_of": "2026-09",
        "official_standard_count_source": "https://mois.go.kr/frt/sub/a06/b02/openData_3/screen.do",
        "standard_notice": NOTICE,
        "notice_registered": "2025-11-17",
        "notice_modified": "2026-03-03",
        "summary_as_of": PUBLICATION_DATE,
        "metadata_as_of": METADATA_DATE,
        "attachments": [
            dict(file=f"attachment-{n}.hwpx", title=name, url=DOWNLOAD + str(n), bytes=size, sha256=sha)
            for n, (name, size, sha) in ATTACHMENTS.items()
        ],
        "national_catalog": {
            "url": CATALOG,
            "download": CATALOG_DIRECT,
            "sha256": CATALOG_SHA,
            "encoding": "cp949",
            "as_of": CATALOG_DATE,
            "registered": "2026-12-08",
        },
        "agency_metadata": {
            "url": META,
            "download": META_DIRECT,
            "sha256": META_SHA,
            "encoding": "cp949",
            "source_lines": [83705, 96132],
        },
        "standard_api_requires_service_key": PORTAL + "/data/15156266/openapi.do",
        "stats": stats,
    }
    (ROOT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main()
