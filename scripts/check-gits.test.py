"""Run via python3 -B scripts/check-gits.test.py. All input is synthetic."""
from datetime import datetime
from pathlib import Path
import runpy
import unittest


check = runpy.run_path(str(Path(__file__).with_name("check-gits.py")))
read_xml, compare, Invalid = (check[key] for key in ("read_xml", "compare", "Invalid"))
now = datetime.fromisoformat("2027-01-02T00:05:00+09:00")
route = "010"
link = {"linkid": "023", "startnodeid": "9", "endnodeid": "10", "routeway": "0", "routeseq": "1"}
sample = {"linkid": "023", "startnodeid": "9", "endnodeid": "10", "routeid": route,
          "colldate": "2027-01-01 23:55:00.1", "conggrade": "2"}


def xml(row, code=0, count=1):
    data = "".join(f"<{key}>{value}</{key}>" for key, value in row.items())
    return (f"<serviceResult><msgHeader><headerCd>{code}</headerCd><itemCount>{count}</itemCount>"
            f"</msgHeader><msgBody><itemList>{data}</itemList></msgBody></serviceResult>").encode()


class TestGits(unittest.TestCase):
    def check(self, **changes):
        items = read_xml(xml({**sample, **changes}))
        return compare(route, read_xml(xml(link)), items, now)

    def test_directed_links(self):
        for grade in ("1", "2", "3"):
            self.assertEqual(self.check(conggrade=grade), {"links": 1, "observations": 1, "candidates": 1})
        for row in [dict(linkid="23"), dict(startnodeid="10", endnodeid="9"), dict(routeway="1"), dict(routeseq="2")]:
            self.assertEqual(self.check(**row)["unmatched"], 1)
        self.assertEqual(self.check(conggrade="0")["unrated"], 1)
        self.assertEqual(self.check(conggrade="4")["unrated"], 1)
        with self.assertRaisesRegex(Invalid, "unexpected_route"):
            self.check(routeid="10")
        for links, observations in [([link, link], [sample]), ([link], [sample, sample])]:
            with self.assertRaises(Invalid):
                compare(route, links, observations, now)

    def test_time(self):
        for stamp, outcome in [
            ("2027-01-01 23:55:00.0", "expired"), ("2027-01-01 23:55:00.001", "candidates"),
            ("2027-01-02 00:05:00", "candidates"), ("2027-01-02 00:05:00.01", "future"),
            ("2027-02-29 12:00:00", "bad_time"), ("2027-01-02 24:00:00", "bad_time"),
            ("20270102000500", "bad_time"), ("", "bad_time"),
        ]:
            self.assertEqual(self.check(colldate=stamp)[outcome], 1)

    def test_provider_status(self):
        for code, reason in [(4, "no_results"), (5, "key"), (6, "key"), (7, "key"),
                             (8, "quota"), (99, "provider_error")]:
            with self.assertRaisesRegex(Invalid, reason):
                read_xml(xml(sample, code))

    def test_invalid_envelopes(self):
        for data in (xml(sample, count=2), xml(sample, count=10001), xml(sample)[:-30],
                     xml({**sample, "linkId": "different"}), b"<!DOCTYPE unsafe>"+xml(sample),
                     b"<html>login</html>", b"\x00", b" "*(check["MAX_BYTES"]+1)):
            with self.assertRaises(Invalid):
                read_xml(data)


if __name__ == "__main__":
    unittest.main()
