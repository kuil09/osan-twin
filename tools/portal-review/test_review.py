"""Small offline regressions. The full release is checked separately with verify.py."""

import csv
import json
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from catalog import (
    COLUMNS,
    FILENAMES,
    MONTHLY,
    SEARCH,
    WEB,
    WEB_STANDARD_ROWS,
    WEB_TOTAL,
    age,
    fresh,
    portal,
    read,
    safe_url,
    save,
    xcell,
)
from conditions import CREDIT, OPEN, RESTRICT, normalized, terms
from publish import DICT, PROJECT
from recheck import district
from replay import link_key
from screen import CITY_NOTES, screen


class PortalReview(unittest.TestCase):
    def test_units(self):
        self.assertEqual(WEB_TOTAL, sum(WEB.values()) - WEB["STD"] + WEB_STANDARD_ROWS)
        self.assertEqual(sum(MONTHLY.values()), 103410)
        self.assertEqual(sum(SEARCH[t] for t in MONTHLY), 103885)
        self.assertEqual(set(FILENAMES), set(SEARCH))
        self.assertEqual(
            [COLUMNS[n] for n in PROJECT][-5:],
            ["제공처URL", "심의_11월", "허락_11월", "권리대조", "개별고지"],
        )
        self.assertTrue(DICT.issubset(PROJECT))
        self.assertEqual(len(CITY_NOTES), 36)

    def test_public_snapshot(self):
        snapshot = json.loads(Path(__file__).with_name("baseline.json").read_bytes())
        self.assertEqual(snapshot["service"], SEARCH)
        self.assertEqual(snapshot["monthly"], MONTHLY)
        self.assertEqual(snapshot["webTotal"], WEB_TOTAL)
        self.assertEqual(snapshot["webStandardRows"], WEB_STANDARD_ROWS)
        self.assertEqual(len(snapshot["sha256"]), 38)
        for file, digest in snapshot["sha256"].items():
            self.assertEqual(Path(file).name, file)
            self.assertTrue(file.endswith(".csv"))
            self.assertRegex(digest, r"^[0-9a-f]{64}$")
        received = snapshot["received"]
        for kind in ("FILE", "API", "STD"):
            self.assertEqual(received[kind], SEARCH[kind])
        self.assertEqual(sum(received.values()), 257505)
        linked = snapshot["linked"]
        self.assertEqual(sum(x[2] for x in linked), SEARCH["LINKED"])
        self.assertEqual(sum(x[3] for x in linked), received["LINKED"])
        self.assertTrue(all(total - seen == gap for _, _, total, seen, gap, _ in linked))
        self.assertEqual(sum(snapshot["queries"].values()), 1200)
        self.assertEqual(snapshot["standard"]["confirmed"], 102)
        self.assertEqual(snapshot["standard"]["local"], 11464)

    def test_url_and_independent_keys(self):
        self.assertTrue(portal("API", "15160586").endswith("/15160586/openapi.do"))
        self.assertTrue(portal("LINKED", "282126").endswith("/282126/linkedData.do"))
        self.assertNotEqual(
            link_key("기관1", "제목", "https://example.com"),
            link_key("기관2", "제목", "https://example.com"),
        )
        for x in (
            "https://user:a@example.com",
            "javascript:alert(1)",
            "file:///data.csv",
            "https://example.org/?serviceKey=sample",
            "//example.com",
            "https://example.test\n",
        ):
            self.assertEqual(safe_url(x), "")
        self.assertEqual(safe_url("https://example.com/a?id=1&seq=2"), "https://example.com/a?id=1&seq=2")

    def test_static_review(self):
        self.assertEqual(age("2027-01-02"), 0)
        self.assertEqual(fresh([]), "기준일 미제공")
        self.assertEqual(fresh(["2020-04-19"]), "2년 초과")
        self.assertEqual(fresh(["2020-04-19", "2026-12-31"]), "신구 혼재")
        self.assertEqual(fresh(["2028-01-01"]), "기준일 대조")
        self.assertTrue(district(127.0772, 37.1498))
        self.assertFalse(district(126.978, 37.566))

    def test_name_clue_is_not_a_location(self):
        raw = dict(org="", kw="", des="", cols="", terms="")

        def reach(text):
            return screen(dict(raw, name=text), None, False)[1]

        self.assertEqual(reach("경기도 오산시 생활시설"), "오산 명칭 단서")
        self.assertEqual(reach("광역버스(오산, 수원)"), "오산 명칭 단서")
        for name in ("익산시 오산면 보건소", "금오산공원", "바이오산업 동향"):
            self.assertNotEqual(reach(name), "오산 명칭 단서")
        self.assertEqual(reach("부산광역시 공공도서관"), "타지역 명시")
        self.assertNotEqual(reach("전국 병원"), "오산 행 확인")

    def test_review_decisions(self):
        with Path(__file__).with_name("decisions.psv").open(encoding="utf-8") as f:
            rows = list(csv.DictReader(f, delimiter="|"))
        self.assertEqual([int(x["순위"]) for x in rows], list(range(1, 26)))
        self.assertEqual(len({r["대표ID"] for r in rows}), 25)
        self.assertEqual(
            Counter(r["판정"] for r in rows),
            {"우선 검증": 7, "시범 대조": 9, "추가 확인": 3, "보류": 3, "중복": 2, "교정 반영": 1},
        )
        self.assertTrue(all(r["시점"] and r["요금과권리"] and r["출시제한"] for r in rows))
        self.assertEqual(
            {r["대표ID"] for r in rows if r["판정"] == "보류"}, {"15139220", "15114144", "15013110"}
        )

    def test_rights_from_each_source(self):
        credit = "공공저작물 : 출처표시 (제 1유형)"
        self.assertEqual(terms("FILE", OPEN, credit), CREDIT)
        self.assertEqual(terms("FILE", OPEN, "상업적 이용금지"), RESTRICT)
        self.assertEqual(terms("API", OPEN, OPEN, credit), "출처 표시")
        self.assertEqual(terms("STD", OPEN, ""), "표준별 확인")
        self.assertEqual(terms("LINKED", "", None), "원 제공처 확인")
        self.assertEqual(terms("API", "저작자표시-동일조건변경허락", ""), "이용·변경 조건")
        self.assertNotEqual(terms("API", OPEN, None), "양쪽 제한 없음 표기")
        self.assertEqual(normalized("경기도_ 잔여 좌석"), normalized("경기도 잔여좌석"))
        self.assertNotEqual(normalized("경기도_잔여 좌석 2025"), normalized("경기도 잔여좌석 2026"))

    def test_csv(self):
        self.assertEqual(xcell("\t=1+2"), "'=1+2")
        self.assertEqual(xcell("　＋1"), "'＋1")
        self.assertEqual(xcell("caller@example.com"), "연락처 생략")
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "표.csv"
            self.assertEqual(save(path, ["문자", "수치"], [["@SUM(A1)", 0], ["'따옴표, 쉼표", 25]]), 2)
            self.assertEqual(list(read(path))[0], {"문자": "'@SUM(A1)", "수치": "0"})


if __name__ == "__main__":
    unittest.main()
