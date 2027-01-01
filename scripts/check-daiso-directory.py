"""Check official Osan branch facts. Run with --write only after reviewing the diff."""
import argparse
import datetime as dt
import json
import pathlib
import re
import urllib.parse
import urllib.request
from html.parser import HTMLParser

FINDER = "https://www.daiso.co.kr/cs/shop"
TARGET = pathlib.Path(__file__).resolve().parents[1] / "src/lib/map/daiso.json"


class Stores(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.field = ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        field = a.get("class", "")
        if field == "bx-store":
            info = json.loads(a["data-info"])
            self.rows.append({
                "lat": float(a["data-lat"]), "lon": float(a["data-lng"]),
                "hours": a["data-start"] + "-" + a["data-end"],
                "services": [name for key, name in (
                    ("shp_pak", "주차"), ("entrramp", "출입구 경사로"),
                    ("elvtor", "엘리베이터"), ("online_yn", "매장 픽업"),
                    ("ptstk", "포토 스티커"), ("nmstk", "네임 스티커"),
                ) if info[key] == "Y"]
            })
        if self.rows and field in ("place", "phone", "addr"):
            self.field = field

    def handle_data(self, text):
        if not self.field or not text.strip():
            return
        row = self.rows[-1]
        if self.field == "addr":
            address = re.fullmatch(r"(경기도 오산시 .+?\))\s*(1(?:~\d+)?)층", text.strip())
            if not address:
                raise ValueError("Review branch address and floor")
            row["address"], row["floors"] = address.groups()
        elif self.field == "place":
            row["name"] = "다이소 " + text.strip()
        else:
            row["phone"] = re.sub(r"^T\.\s*", "", text.strip())
        self.field = ""


def find(params):
    query = urllib.parse.urlencode(params)
    req = urllib.request.Request("https://www.daiso.co.kr/cs/ajax/shop_search?" + query,
                                 headers={"Referer": FINDER})
    parser = Stores()
    with urllib.request.urlopen(req, timeout=15) as res:
        parser.feed(res.read().decode("utf-8"))
    results = {s["name"]: s for s in parser.rows if s["address"].startswith("경기도 오산시 ")}
    if not results or len(results) != len(parser.rows):
        raise ValueError("Review scope or duplicate names")
    return results


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--write", action="store_true")
    args.add_argument("--snapshot", type=pathlib.Path)
    options = args.parse_args()
    if options.snapshot:
        parser = Stores()
        parser.feed(options.snapshot.read_text())
        data = {s["name"]: s for s in parser.rows}
    else:
        data = find({"sido": "경기", "gugun": "오산시"})
        if data != find({"name_address": "오산"}):
            raise ValueError("City and place-name searches disagree")
    rows = [data[name] for name in sorted(data)]
    if options.write:
        if options.snapshot:
            raise ValueError("Only refresh dates after a live comparison")
        now = dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
        TARGET.write_text(json.dumps({"checkedAt": str(now), "url": FINDER, "stores": rows},
                                     ensure_ascii=False, indent=2) + "\n")
    if rows != json.loads(TARGET.read_text())["stores"]:
        raise ValueError("Store data changed. Review map anchors, hours and shared buildings")
    print("Osan branch details match", len(rows))
