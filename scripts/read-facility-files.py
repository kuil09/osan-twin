"""Project official downloads for facility-provenance.mjs. No network or raw row logs."""
from pathlib import Path
from zipfile import ZipFile
from hashlib import sha256
from csv import DictReader
from io import TextIOWrapper
import json
import sys

# File names are public data IDs. Use only fields needed for a two-way match.
# Never forward contacts, proprietor names, insurance provider IDs or medical staff counts.
SPECS = {
    "3063140": ("realtor", "사무소명", ("사무소주소",), "데이터 기준일자"),
    "15033599": ("factory", "회사명", ("대표주소",), "데이터기준일자"),
    "15178010": ("iot_repeater", "시설명", ("주소",), "데이터기준일자"),
    "15012891": ("school_zone", "대상시설명", ("소재지도로명주소", "소재지지번주소"), "데이터기준일자"),
    "15012896": ("parking_lot", "주차장명", ("소재지도로명주소", "소재지지번주소"), "데이터기준일자"),
    "15067528": ("bus_stop_molit", "정류장명", (), "정보수집일"),
    "15051059": ("", "요양기관명", ("주소",), None),
}


def project(stream, dataset, stop_ids):
    _, name, address, day = SPECS[dataset]
    headers = {name, *address}
    if day:
        headers.add(day)
    local = dataset in ("15012891", "15012896")
    if local:
        headers.add("제공기관명")
    medical = dataset == "15051059"
    bus = dataset == "15067528"
    if bus:
        headers.update(("정류장번호", "도시명", "모바일단축번호"))
    if medical:
        headers.update(("시군구코드명", "시도코드명"))
    axes = None
    if medical:
        axes = ("좌표(X)", "좌표(Y)")
    elif local or bus or dataset == "15178010":
        axes = ("경도", "위도")
    if axes:
        headers.update(axes)
    reader = DictReader(stream)
    if not headers.issubset(reader.fieldnames or []) or len(set(reader.fieldnames)) != len(reader.fieldnames):
        raise ValueError(dataset + " 공식 열 이름이 다릅니다.")
    result = []
    total = 0
    for total, row in enumerate(reader, 1):
        if local and row["제공기관명"] != "경기도 오산시":
            continue
        if medical and (row["시군구코드명"] != "오산시" or row["시도코드명"] != "경기"):
            continue
        if bus and row["정류장번호"] not in stop_ids:
            continue
        item = dict(name=row[name], addresses=[row[a] for a in address if row[a]])
        if day:
            item["date"] = row[day]
        if axes:
            try:
                item["point"] = [float(row[k]) for k in axes]
            except (TypeError, ValueError):
                raise ValueError(f"{dataset} {total}행 좌표 형식을 확인하세요.") from None
        if bus:
            item.update(sid=row["정류장번호"], city=row["도시명"], mno=row["모바일단축번호"])
        result.append(item)
    return dict(total=total, rows=result)


def fingerprint(path):
    h = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return dict(bytes=path.stat().st_size, sha256=h.hexdigest())


def osm_positions(path):
    # Same parser dependency as extract-sema.py. Ways use their bounds' centre, not an entrance.
    import osmium
    processor = osmium.FileProcessor(str(path)).with_locations("sparse_mem_array").with_filter(
        osmium.filter.KeyFilter("amenity", "railway"))
    timestamp = processor.header.get("osmosis_replication_timestamp")
    rows = {"rail_station": [], "kindergarten": []}
    for element in processor:
        if element.is_relation():
            continue
        if element.tags.get("amenity") == "kindergarten":
            kind = "kindergarten"
        elif element.tags.get("railway") == "station":
            kind = "rail_station"
        else:
            continue
        if element.is_node():
            if not element.location.valid():
                continue
            point = [element.lon, element.lat]
            category = "node"
        else:
            nodes = element.nodes
            if len(nodes) < 4 or nodes[0].ref != nodes[-1].ref or not all(n.location.valid() for n in nodes):
                continue
            xs, ys = zip(*((n.lon, n.lat) for n in nodes))
            point = [(min(xs)+max(xs))/2, (min(ys)+max(ys))/2]
            category = "way"
        if 126.99 < point[0] < 127.11 and 37.12 < point[1] < 37.21:
            rows[kind].append(dict(name=element.tags.get("name") or element.tags.get("name:ko") or "",
                                   point=point, element=f"{category}/{element.id}"))
    return {t: dict(total=len(items), rows=items, timestamp=timestamp) for t, items in rows.items()}


def extract(directory, stop_ids):
    files = {}
    datasets = {}
    for dataset, (kind, *_) in SPECS.items():
        if dataset == "15051059":
            path = directory / "15051059.zip"
            # The quarterly reference date is supplied by the official publication.
            # Reject another quarter even if its column names and row totals are unchanged.
            with ZipFile(path) as archive:
                for typ, member in (("pharmacy", "2.약국정보서비스(2026.9.).csv"),
                                    ("hospital_clinic", "1.병원정보서비스(2026.9.).csv")):
                    if archive.namelist().count(member) != 1:
                        raise ValueError("15051059 파일 분기와 등록된 기준일을 검토하세요.")
                    with archive.open(member) as raw:
                        table = project(TextIOWrapper(raw, encoding="cp949", newline=""), dataset, stop_ids)
                        datasets[typ] = dict(member=member, **table)
        else:
            path = directory / (dataset + ".csv")
            encoding = "utf-8-sig" if dataset in ("15178010", "3063140") else "cp949"
            with path.open(encoding=encoding, newline="") as stream:
                datasets[kind] = project(stream, dataset, stop_ids)
        files[path.name] = fingerprint(path)
    path = directory / "south-korea-261231.osm.pbf"
    datasets.update(osm_positions(path))
    files[path.name] = fingerprint(path)
    return dict(files=files, datasets=datasets)


if __name__ == "__main__":
    source = Path(sys.argv[1])
    wanted = set(json.load(sys.stdin))
    json.dump(extract(source, wanted), sys.stdout, ensure_ascii=False, allow_nan=False)
