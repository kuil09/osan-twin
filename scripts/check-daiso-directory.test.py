"""python3 -B scripts/check-daiso-directory.test.py"""
import copy
import json
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch

CHECK = Path(__file__).with_name("check-daiso-directory.py")
DATA = CHECK.parents[1] / "src/lib/map/daiso.json"
validate = runpy.run_path(str(CHECK))["validate"]


class DirectoryTest(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(DATA.read_text(encoding="utf-8"))

    def test_read_only(self):
        original = copy.deepcopy(self.data)
        with patch("socket.socket", side_effect=AssertionError("unexpected network request")), \
             patch.object(Path, "write_text", side_effect=AssertionError("unexpected write")):
            validate(self.data)
        self.assertEqual(self.data, original)

    def test_official_link_and_date(self):
        for field, bad in (("url", "https://example.org/"), ("checkedAt", "2027-02-29")):
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate({**self.data, field: bad})

    def test_wrong_city_duplicate_and_hours(self):
        rows = self.data["stores"]
        for changes in (
            {"name": rows[1]["name"]}, {"lon": 127.043, "lat": 37.05},
            {"lon": rows[1]["lon"], "lat": rows[1]["lat"]},
            {"hours": "0960-2200"}, {"hours": "2300-2200"},
            {"address": "경기도 평택시 경기대로 1 (평택동)"}, {"services": ["주차", "주차"]},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                validate({**self.data, "stores": [{**rows[0], **changes}, *rows[1:]]})


if __name__ == "__main__":
    unittest.main()
