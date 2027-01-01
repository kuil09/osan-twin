"""Produce a self-contained offline browser and a UTF-8 CSV evidence bundle."""

import argparse
import base64
import gzip
import json
from itertools import islice
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from catalog import COLUMNS, FILENAMES, TYPES, digest, load, read

# Keep the search index compact. The original complete CSV columns remain in the ZIP.
PROJECT = [
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    24,
    25,
    26,
    27,
    28,
]
DICT = {0, 5, 6, 10, 12, 13, 14, 16, 17, 18, 19, 20, 27, 28}
PAGESIZE = 3000
TITLE = "오산트윈-공공데이터-"
SUFFIX = "-20270102"


def compact(x):
    return (
        json.dumps(x, ensure_ascii=False, separators=(",", ":"))
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
    )


def chunks(data):
    labels = {}
    index = []
    for kind, filename in FILENAMES.items():
        rows = read(data / filename)
        seen = 0
        while True:
            page = []
            for r in islice(rows, PAGESIZE):
                row = [
                    r[COLUMNS[i]] if i not in DICT else labels.setdefault(r[COLUMNS[i]], len(labels))
                    for i in PROJECT
                ]
                if kind != "LINKED":
                    row[2] = ""
                else:
                    row[2] = row[2][2:]
                page.append(row)
            if not page:
                break
            payload = base64.b64encode(
                gzip.compress(compact(page).encode(), compresslevel=6, mtime=0)
            ).decode()
            index.append([TYPES[kind], len(page), payload])
            seen += len(page)
        assert seen == load(data / "manifest.json")["received"][kind]
    return {
        "labels": list(labels),
        "fields": sorted(PROJECT.index(i) for i in DICT),
        "chunks": index,
        "columns": [COLUMNS[i] for i in PROJECT],
    }


def workbook_data(data):
    sheets = {
        "choices": "13_도입판정.csv",
        "standard": "05_표준300종.csv",
        "scope": "00_대조범위.csv",
        "city": "14_오산발행36건.csv",
        "api": "15_후보API_조건.csv",
        "rights": "36_권리표기대조.csv",
        "groups": "10_연계모수_차이.csv",
        "manual": "09_연계원문_교차확인.csv",
        "existing": "12_기존근거78건.csv",
    }
    return dict(meta=load(data / "manifest.json"), **{k: list(read(data / v)) for k, v in sheets.items()})


def publish(data, out):
    root = Path(__file__).resolve().parent
    out.mkdir(exist_ok=True, parents=True)
    bundle = workbook_data(data)
    for k, h in bundle["meta"]["sha256"].items():
        assert digest(data / k) == h
    assert set(bundle["meta"]["sha256"]) == {p.name for p in data.glob("*.csv")}
    raw = chunks(data)
    htmlfile = out / (TITLE + "일람" + SUFFIX + ".html")
    src = (root / "inventory.html").read_text(encoding="utf-8")
    assert src.count("__PORTAL_DATA__") == src.count("__PORTAL_PACKED__") == 1
    htmlfile.write_text(
        src.replace("__PORTAL_PACKED__", compact(raw)).replace("__PORTAL_DATA__", compact(bundle)),
        encoding="utf-8",
    )
    artifact = out / (TITLE + "근거자료" + SUFFIX + ".zip")
    with ZipFile(artifact, "w", compression=ZIP_DEFLATED, compresslevel=6) as z:
        z.write(root / "guide.md", "먼저읽기.md")
        z.write(root / "request.txt", "목록제공신청_초안.txt")
        for path in sorted(data.iterdir()):
            if path.name == "manifest.json" or path.name in bundle["meta"]["sha256"]:
                z.write(path, path.name)
    print("Bytes", htmlfile.stat().st_size, artifact.stat().st_size)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--data", type=Path, required=True)
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--excel-data", type=Path)
    a = cli.parse_args()
    if not __debug__:
        raise RuntimeError("Validation requires Python without -O")
    if a.excel_data:
        a.excel_data.parent.mkdir(exist_ok=True, parents=True)
        a.excel_data.write_text(compact(workbook_data(a.data)), encoding="utf-8")
    publish(a.data, a.out)
