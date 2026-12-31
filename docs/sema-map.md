# 세마동 서쪽 지형과 도로 재현

2026년 12월 31일에 서오산JC가 화면에 나타나지 않는 원인을 조사했다. 기존 지형은 경도 127.004722에서 끝났고 오산시 행정동 경계의 최서단은 126.99515였다. CCTV 좌표를 이동하지 않고 지도용 격자를 서쪽으로 26열 늘렸다. 침수 시나리오와 관측값의 범위는 바뀌지 않는다.

## 자료

- [Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/)의 N37 E126, E127 원본 COG를 사용한다. 각 파일은 같은 이름의 폴더에 있다. 예를 들어 [E126 DEM](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N37_00_E126_00_DEM/Copernicus_DSM_COG_10_N37_00_E126_00_DEM.tif)을 받는다. 파일명에서 126을 127로 바꾸면 나머지 타일을 받을 수 있다. 기존 217 × 190 표본의 위치와 높이를 완전히 일치시킨 뒤 4,940개를 추가했다.
- [Geofabrik 대한민국 OSM](https://download.geofabrik.de/asia/south-korea.html)의 추출 기준은 2026-12-30T21:21:26Z다. 새 추출본으로 바꾸면 달라진 접점과 지형 경계의 검사를 다시 한다. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- 출처와 면책 고지는 `src/lib/licenses.ts`와 앱의 출처 탭 및 원자료 다운로드 응답에 포함된다.

## 실행

Python 환경에 numpy, rasterio, osmium 4.4.0, shapely 2를 설치하고 저장소 루트에서 실행한다.

```sh
python scripts/extract-sema.py south-korea-latest.osm.pbf west.json
python scripts/extend-west-terrain.py Copernicus_DSM_COG_10_N37_00_E126_00_DEM.tif Copernicus_DSM_COG_10_N37_00_E127_00_DEM.tif
python scripts/extend-west-roads.py west.json
node --experimental-strip-types --test scripts/check-motorways.test.mjs
node scripts/check-camera-link.mjs http://localhost:3000
```

서쪽 고속도로 원본 100개와 생활도로 19개를 접점에서 159개 구간으로 분할했다. 기존 경계에서 잘린 4개는 교체했다. 두 방향 순환선은 동서 양쪽 지형 경계까지, 평택화성·오산화성 본선은 남쪽 경계부터 북쪽 진출입로까지 연결된다. 기존 시가지의 생활도로와 만나는 점만 기존 좌표 정밀도에 맞췄다. 오산시 밖으로 이어지는 고속도로 본선도 지도 경계까지 남긴다.

서쪽에 꼭짓점이 있는 OSM 건물 윤곽 45개는 모두 오산 경계 밖이었다. 이 자료만으로 해당 구역에 건물이 없다고 판단할 수 없다. 서쪽 시설 원본 5건 중 2건은 도로명으로 위치를 보간한 공장, 1건은 중계기, 2건은 버스가 정차하지 않는 지점이다. 지형 범위 검사에 포함하며 승하차 지점으로 추가하지 않는다.
