"""저장된 오산 다이소 자료를 오프라인에서 검사한다.

담당자가 공식 매장찾기에서 직접 확인한 경우에만 daiso.json을 수정한다.
이 검사는 매장 운영 여부를 조회하거나 확인일을 갱신하지 않는다.
"""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
import re

MAP = Path(__file__).resolve().parents[1] / "src/lib/map"
FINDER = "https://www.daiso.co.kr/cs/shop"
BRANCHES = {
    "다이소 궐동점", "다이소 세마대사거리점", "다이소 오산농민마트점",
    "다이소 오산원동점", "다이소 오산점", "다이소 홈플러스오산점",
}
SERVICES = {"주차", "출입구 경사로", "엘리베이터", "매장 픽업", "포토 스티커", "네임 스티커"}


def inside_ring(lon, lat, ring):
    # District rings are closed. Only count crossings to the right of the point.
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lon < x1 + (x2 - x1) * (lat - y1) / (y2 - y1):
            inside = not inside
    return inside


def validate(directory):
    if directory["url"] != FINDER:
        raise ValueError("공식 매장찾기 주소가 필요합니다.")
    checked = directory["checkedAt"]
    if dt.date.fromisoformat(checked).isoformat() != checked:
        raise ValueError("확인일은 YYYY-MM-DD 형식이어야 합니다.")
    rows = directory["stores"]
    if len(rows) != len(BRANCHES) or {s["name"] for s in rows} != BRANCHES:
        raise ValueError("오산 매장 목록과 지도 지점명을 대조하세요.")

    boundaries = json.loads((MAP / "district-boundaries.json").read_text(encoding="utf-8"))
    polygons = [p for feature in boundaries["features"] for p in feature["geometry"]["coordinates"]]
    seen = set()
    for store in rows:
        name = store["name"]
        lon, lat = store["lon"], store["lat"]
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (lon, lat)) or not any(
            inside_ring(lon, lat, outer) and not any(inside_ring(lon, lat, hole) for hole in holes)
            for outer, *holes in polygons
        ):
            raise ValueError(f"{name} 오산시 행정구역 안의 좌표가 필요합니다.")
        if (lon, lat) in seen:
            raise ValueError(f"{name} 다른 지점과 좌표가 겹칩니다.")
        seen.add((lon, lat))
        if not re.fullmatch(r"경기도 오산시 [^()]+ \([가-힣0-9]+동\)", store["address"]):
            raise ValueError(f"{name} 오산시 도로명주소를 확인하세요.")
        if not re.fullmatch(r"031-\d{3,4}-\d{4}|1522-4400", store["phone"]):
            raise ValueError(f"{name} 매장 또는 고객센터 전화번호를 확인하세요.")
        if not re.fullmatch(r"1(?:~[23])?", store["floors"]):
            raise ValueError(f"{name} 이용 층을 확인하세요.")
        times = store["hours"].split("-")
        if (len(times) != 2 or not all(re.fullmatch(r"(?:[01]\d|2[0-3])[0-5]\d", t) for t in times)
                or times[0] >= times[1]):
            raise ValueError(f"{name} 개점·폐점 시각을 확인하세요.")
        amenities = store["services"]
        if not isinstance(amenities, list) or len(set(amenities)) != len(amenities) or set(amenities) - SERVICES:
            raise ValueError(f"{name} 편의시설 항목을 확인하세요.")


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    data = json.loads((MAP / "daiso.json").read_text(encoding="utf-8"))
    validate(data)
    print(f"오산 다이소 {len(data['stores'])}곳 저장 자료 검사 완료 · 자료 확인일 {data['checkedAt']}")
