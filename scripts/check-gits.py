"""Offline comparison of two authorized GITS XML responses for ONE route.

No network, credentials, raw values, geometry generation or publication.
Only matching directed links are candidates for later local map review.
"""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET


KST = timezone(timedelta(hours=9))
MAX_BYTES = 8 * 1024 * 1024
MAX_ITEMS = 10_000
MAX_AGE = timedelta(minutes=10)
ID = re.compile(r"[0-9]{1,20}")
STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?")


class Invalid(Exception):
    """Only constant, non-sensitive messages may leave this validator."""


def fields(node):
    result = {}
    for child in node:
        name = child.tag.lower()
        if name in result or len(child):
            raise Invalid("invalid_fields")
        result[name] = (child.text or "").strip()
    return result


def read_xml(data):
    if len(data) > MAX_BYTES:
        raise Invalid("oversize")
    try:
        xml = data.decode("utf-8-sig")
        if "<!" in xml or "\x00" in xml or xml.count("<") > MAX_ITEMS * 48:
            raise Invalid("unsupported_xml")
        root = ET.fromstring(xml)
    except (UnicodeError, ET.ParseError, ValueError) as exc:
        raise Invalid("invalid_xml") from exc
    for tag in root.iter():
        tag.tag = tag.tag.lower()
    if root.tag != "serviceresult" or len(root.findall("msgheader")) != 1:
        raise Invalid("invalid_envelope")
    header = fields(root.find("msgheader"))
    code = header.get("headercd")
    if code != "0":
        raise Invalid({"4": "no_results", "5": "key", "6": "key",
                       "7": "key", "8": "quota"}.get(code, "provider_error"))
    count = header.get("itemcount", "")
    if not ID.fullmatch(count) or int(count) > MAX_ITEMS:
        raise Invalid("invalid_count")
    bodies = root.findall("msgbody")
    if len(bodies) != 1 or len(bodies[0]) != int(count) or any(t.tag != "itemlist" for t in bodies[0]):
        raise Invalid("incomplete")
    return [fields(item) for item in bodies[0]]


def identity(row):
    key = tuple(row.get(name, "") for name in ("linkid", "startnodeid", "endnodeid"))
    if not all(ID.fullmatch(item) for item in key) or key[1] == key[2]:
        raise Invalid("invalid_link")
    return key


def compare(route, links, traffic, now):
    if not ID.fullmatch(route) or now.utcoffset() is None:
        raise Invalid("invalid_input")
    # The official sample omits routeWay and routeSeq in the live data.
    # Never reverse a link or infer the direction from a road name.
    registry = {}
    for item in links:
        key = identity(item)
        if item.get("routeid", route) != route or key[0] in registry:
            raise Invalid("ambiguous_registry")
        registry[key[0]] = item
    totals = Counter()
    seen = set()
    for row in traffic:
        key = identity(row)
        if row.get("routeid") != route:
            raise Invalid("unexpected_route")
        if key[0] in seen:
            raise Invalid("duplicate_observation")
        seen.add(key[0])
        match = registry.get(key[0])
        if not match or identity(match) != key or any(
            name in row and row[name] != match.get(name) for name in ("routeway", "routeseq")
        ):
            totals["unmatched"] += 1
            continue
        if row.get("conggrade") not in ("1", "2", "3"):
            totals["unrated"] += 1
            continue
        stamp = row.get("colldate", "")
        if not STAMP.fullmatch(stamp):
            totals["bad_time"] += 1
            continue
        try:
            observed = datetime.fromisoformat(stamp.ljust(26, "0") if "." in stamp else stamp)
        except ValueError:
            totals["bad_time"] += 1
            continue
        age = now - observed.replace(tzinfo=KST)
        if age < timedelta(0):
            totals["future"] += 1
        elif age >= MAX_AGE:
            totals["expired"] += 1
        else:
            totals["candidates"] += 1
    return {"links": len(links), "observations": len(traffic), "candidates": 0, **totals}


def read_file(path):
    if not path.is_file():
        raise Invalid("missing_file")
    with path.open("rb") as stream:
        return read_xml(stream.read(MAX_BYTES + 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("route_id")
    parser.add_argument("links", type=Path)
    parser.add_argument("traffic", type=Path)
    args = parser.parse_args()
    try:
        result = compare(args.route_id, read_file(args.links), read_file(args.traffic), datetime.now(KST))
    except (Invalid, OSError) as exc:
        print(json.dumps({"reason": str(exc) if isinstance(exc, Invalid) else "unreadable"}))
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0 if result["candidates"] else 1


if __name__ == "__main__":
    sys.exit(main())
