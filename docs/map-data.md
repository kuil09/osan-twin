# 오산 지도 데이터와 클레이 렌더링

2027-01-01 작업 트리에서 확인한 인수인계 기록이다. 건수는 그때의 파일을 다시 셀 수 있도록 남겼다. 실시간 교통·대중교통 갱신은 이 문서의 범위에서 제외한다. 경로는 저장소 루트 기준이며 아래에서 `map/`은 [src/lib/map/](../src/lib/map/)을 가리킨다.

## 먼저 고칠 곳 찾기

| 증상 | 확인 순서 |
| --- | --- |
| 다른 동에 찍힘 | 원자료 좌표 순서와 기준일 → `project.ts` 왕복 → `dong_stats.json`의 구멍·경계 → 화면 배치 좌표 |
| 건물이 너무 높거나 도로가 끊김 | 원본 도형·출처 필드 → `view=map` 응답 → `meshes.ts`에서 지형 표본, 잘린 선, 교량 및 건물 마스킹 |
| 시설이 겹치거나 사라짐 | 자료별 ID와 별칭 → 노출 필터 → `CityMap.syncExtras`의 확대 단계 → `facility-layout.ts` → 라벨 충돌과 클릭 대상 |
| 장소의 영업·휴무가 이상함 | 자료 시점 → 서울 날짜와 공휴일 → 예외 일정 → 주간 일정 → `atMinute` → 상세와 지도에 같은 장소가 연결되는지 |
| 시장 점포가 잘못됨 | 시 전체의 시장 모형, 골목 약도, 주소별 점포, 오색전 가맹 중 어느 자료인지 구분 후 해당 단계만 다시 생성 |

## 원본 보관과 공개 응답

- [data/manifest.json](../data/manifest.json)의 `generated_at_kst`는 20개 파일을 묶었던 시각(2026-12-30 04:31:44 KST)이다. [출처 검사](../scripts/check-sources.mjs)의 `checkInitialPackage`가 대상 파일명 20개, 시각, 오산시 코드와 WGS84 표기를 별도로 대조한다. 새 자료는 등록부에 추가하고 이 초기 목록은 그대로 둔다. `files[]`의 `file`, `bytes`, `sha256`은 저장 파일 기준이다. [data/sources.json](../data/sources.json)에는 14개 출처가 있다. 이후 추가된 개별 시설과 일부 GIS 가공 이력은 해당 데이터와 생성 스크립트에도 흩어져 있다.
- `reference_date`·`referenceDate`·`asOf`는 해당 자료 기준일, `coordDate`·`coordinatesAsOf`는 위치 자료 기준일, `checkedAt`·`checkedOn`·`checked`는 확인일, `collected_at`은 수집 시각이다. `generated_at`이나 HTTP 응답 시각으로 빠진 날짜를 채우지 않는다. 같은 피처 안에서도 인구, 건물, 좌표의 시점이 다를 수 있다.
- [HomeApp.tsx](../src/components/HomeApp.tsx)는 집 등록과 우리집 지도에 `CityMap`을 클라이언트에서 불러온다. 별도 `/map` 경로는 [CityMapLoader.tsx](../src/components/CityMapLoader.tsx)가 지도 코드와 함께 기본 파일을 미리 요청하고 `/api/life` 결과를 `map/city-markers.ts`로 가공한다. [initial-files.ts](../src/lib/map/initial-files.ts)의 `createBaseRequest`가 6종을 병렬 요청한다. 인수·취소와 45초 제한도 이곳에서 확인한다.
- [데이터 경로](../src/app/api/data/%5Bfile%5D/route.ts)는 [data.ts](../src/lib/data.ts)의 `DATA_FILES` 허용 목록으로 제한한다. `readDataText`는 일부 통계의 매매·실거래 필드를 제거하고, 행사 데이터에는 공개 보관본을 쓴다. [map-data.ts](../src/lib/map/map-data.ts)는 `?view=map`에서 건물명·시설·상가를 추가로 정리한다. [licenses.ts](../src/lib/licenses.ts)의 `dataNotice`가 지정한 자료에는 `_license` 고지가 붙는다. 따라서 원본과 응답의 해시는 달라질 수 있다.
- 브라우저가 `DecompressionStream`을 지원하면 `?view=map&format=gzip`으로 받아 직접 푼다. `application/gzip` 파일이며 HTTP 전송 압축과 구분한다. 미지원 환경에서는 평문으로 받는다. 서버는 보기별 압축 결과를 5분 동안 재사용한다. HTTP 캐시도 `max-age=300`이다. 응답 동등성은 같은 `view`에서 압축을 푼 뒤 비교한다.
- [출처 화면](../src/app/sources/page.tsx)의 `/sources#map-data`에는 `mapDownloads` 7종이 있다. 기본 지도 6종에 `facilities.geojson`을 더한 목록이다. 시설·상가·사고·침수 시나리오는 화면 설정에 따라 별도로 읽는다.

원본과 기록이 다른 파일을 찾는 읽기 전용 검사다. 2027-01-01 처음 대조할 때 [수집 방식 안내가 바뀐 이력](https://github.com/kuil09/osan-twin/commit/6de0c04)이 `events.json` 해시에 반영되지 않은 점을 찾아 고쳤다. MB와 MiB가 섞였던 용량 표기도 MB(1,000,000바이트)로 통일했다. 새 자료를 반영할 때는 [변경 절차](architecture.md)에 따라 검토한다.

```sh
node --input-type=module <<'NODE'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const m = JSON.parse(readFileSync('data/manifest.json'))
console.log(m.generated_at_kst, m.files.length)
for (const {file, bytes, sha256} of m.files) {
  const b = readFileSync('data/' + file)
  if (b.length !== bytes || createHash('sha256').update(b).digest('hex') !== sha256)
    console.log(file, bytes, b.length)
}
NODE
```

## 위치와 기본 레이어 6종

[project.ts](../src/lib/map/project.ts)에서 위경도 WGS84(EPSG:4326)를 오산 부근의 미터 단위 평면으로 근사한다. `lon0`는 `bounds.originLon`이 있으면 그 값을 쓰고 없으면 동서 중점이다. `lat0`는 남북 중점이다. `x = (lon − lon0) × 111320 × cos(lat0의 라디안 값)`, `z = −(lat − lat0) × 110540`이며 y가 위쪽이다. `lonLat`으로 역변환한다. 서쪽 지형 확장 뒤에도 기존 기준 경도 127.064861 부근을 유지한다.

GeoJSON과 `civic-places.ts`의 주소 뒤 두 값은 경도, 위도 순이다. 반면 `dong_stats.json`의 `properties.center`와 `stores.json`의 `[상호, 업종, 위도, 경도, 동]`은 위도부터 온다. 시설의 `lat`·`lon`을 모형 배치를 위해 옮긴 `drawX`·`drawZ`와 바꾸면 거리·길찾기·집 등록이 어긋난다.

| `data/` 파일 | 형식과 확인할 필드 | 가공과 표시 |
| --- | --- | --- |
| `terrain.json` | `OsanTerrainGrid`, 190행 × 243열, `values_dm` 46,170개. 북쪽 0행부터 행 우선으로 읽고 10으로 나누면 m | Copernicus GLO-30의 30m DSM을 60m 간격으로 표본화했다. `sampleTerrain`은 경계 안에서 쌍선형 보간하고 밖에서는 `null`을 돌려준다. |
| `buildings.geojson` | Polygon 9,095개와 MultiPolygon 13개. `id, n, c, h, hs, fl, e, d`는 식별자, 이름, 유형, 높이(m), 높이 근거, 층수, 고도, 동 | Overture·OSM 윤곽에 대장·공동주택·상가 자료를 결합했다. `buildingSteps`가 벽·창·지붕을 만들고 클릭할 원래 피처와 삼각형 순서를 연결한다. |
| `roads.geojson` | LineString 4,817개. `st` 기준 도로 4,775개, 철도 42개. `c`가 `motorway`인 366개. `n, c, spd, len, deg, d` 및 일부 OSM·교량·터널 속성 | Overture 교통망과 OSM 보강 구간. `spd`는 정적 속성이다. `clipLine`과 `roadSteps`에서 잘린 선과 연속 구간을 처리하고 지형·교량 높이에 맞춰 폭이 있는 띠를 그린다. |
| `water.geojson` | OSM, `type, name, dong`. `water_stream` 23개와 `water_river` 8개는 선, `natural_water` 11개는 면 | `buildWater`에서 소하천과 강에 각각 7m, 14m 폭을 쓰며 수면은 면으로 채운다. |
| `landuse.geojson` | OSM Polygon 429개, 20유형. `landuse_park` 78개, `village_green` 계열 80개, `natural_wood` 32개, 숲 4개 등 | `buildLanduse`가 바닥을 칠한다. `miniatureScene`이 지정 녹지 안에서 구멍과 예약 공간을 피하고 시드 33으로 장식 나무를 배치한다. `groves.ts`가 수종과 세부 단계를 처리한다. 실제 보호수 위치와는 구별한다. |
| `dong_stats.json` | 행정동 8개 MultiPolygon. `properties.name, code, area_km2, center` 및 `population_2026_11` 등 | SGIS 경계를 가공한 admdongkor에 통계를 결합했다. `buildDongs`와 `dongAt`, `district-floor.ts`의 네 가지 저채도 바닥색·경계에 쓴다. 내부 고리는 비워 두고 지형과 토지 이용 면에 같은 텍스처를 입힌다. |

`map/district-boundaries.json`에는 별도 출처 고지와 이름·도형만 남긴 경계가 있다. `src/lib/home-candidate.ts`와 `scripts/build-home-addresses.py`도 이를 읽는다. 경계를 교체하면 원본 `features`에서 `{properties: {name}, geometry}`만 뽑아 두 사본을 대조하고 고지를 보존한다. 동 명칭 변경은 `district-floor.ts`의 색상표, 집 후보와 행정기관 연결까지 확인한다.

우리집 주소는 [상가정보](https://www.data.go.kr/data/15083033/fileData.do) 2026-09-30 ZIP과 [승강기 설치 건물](https://www.data.go.kr/data/15156424/fileData.do) 2025-12-12 CSV를 준비해 `python3 scripts/build-home-addresses.py "$STORES_ZIP" "$LIFTS_CSV"`로 다시 만든다. `src/lib/home-addresses.json`에는 `shopsAsOf, liftsAsOf`와 도로명·지번·동·대표점 4,808개가 담겼다. 상가 주소를 우선하며 후보가 대표점에서 80m 넘게 떨어지거나 대표점이 행정동을 벗어난 주소는 제외한다. 승강기 기준일은 코드에 고정되어 있다. `HomeFinder.tsx`가 검색에 필요할 때만 불러온다. `home-candidate.ts`는 같은 동의 30m 이내 아파트 대표점만 연결한다.

## 어떤 자료까지 다시 만들 수 있나

전체 GIS를 한 번에 생성하는 명령이나 최초 Overture 릴리스 번호는 저장소에서 확인되지 않았다. 기존 수계·토지·건물 윤곽·기본 도로망은 버전 관리된 원본부터 시작한다. 아래 두 경로는 일부를 보정하는 용도다.

### 건물 높이와 대장

[대조 기록](building-heights.md)과 [보정 스크립트](../scripts/reconcile-building-heights.py)를 같이 읽는다. `hs`의 `overture_measured` 854개는 원본 기재값이며 개별 측정 방법은 알 수 없다. `bldrgst_height` 1,297개는 대장 높이다. `bldrgst_floors` 266개와 `floors_derived` 31개는 각 출처 층수에 3.2m를 곱했다. `floors_derived_local` 923개는 28m 안 상가·실거래 층수로 추정한 하한이며 이웃 건물일 수 있다. `estimated_default` 5,737개는 용도별 기본값이다.

`rg_match`는 주소점이 윤곽에 든 1,521개와 단지·동 번호로 확인한 526개에 있다. 대장 연결이 있어도 `hs`가 다른 출처일 수 있다. 연결이 없으면 `rg_fl, rg_use, rg_year`를 대장 정보로 안내하지 않는다. `rg_pk`는 신규 연결 351개에만 있다.

[건축물대장 표제부](https://www.data.go.kr/data/15044720/fileData.do) 2026-11 ZIP 또는 UTF-8 `mart_djy_03.txt`, [상가정보](https://www.data.go.kr/data/15083033/fileData.do) 2026-09-30의 경기 UTF-8 CSV, 저장소의 `data/apt_profiles.json`을 준비한다. 다음 명령은 당시 보정 전 커밋이 있는 환경에서 후보와 `review.json`을 별도 디렉터리에 만든다. 대장·상가 전국 원본을 커밋하지 않는다.

```sh
work=$(mktemp -d)
git show 7d0f355:data/buildings.geojson > "$work/base.geojson"
python3 scripts/reconcile-building-heights.py "$REGISTER_ZIP" "$work" "$STORES_CSV" --base "$work/base.geojson"
cmp "$work/buildings.geojson" data/buildings.geojson
```

입력 월을 바꾸면 차이가 생길 수 있다. 표본 주소와 대장 연결 변경 사유를 검토하고 기존 피처의 순서, `id`, 윤곽, 지반고가 보존되는지 확인한다.

### 서쪽 지형과 도로 연장

`roads.geojson`의 `motorwaySource`에 OSM 질의와 `2026-12-31T01:29:33Z` 시점이 남아 있다. 서쪽 추가분은 `westernSource`에 기록한 Geofabrik 한국 PBF(`2026-12-30T21:21:26Z`)다. 현재 배포 중인 `latest` 파일은 다른 시점일 수 있다. [세마 지도 기록](sema-map.md)에 지형 타일 위치와 교차점 처리 근거가 있다.

`extend-west-terrain.py`가 `terrain.json`을 직접 쓴다. `extend-west-roads.py`가 `roads.geojson`을 쓰고 두 파일의 `manifest.json` 항목과 용량 합계를 갱신한다. 별도 복사본에서 원래 217열 × 190행 표본과 Copernicus N37 E126·E127 타일이 맞는지 확인한다. Python의 numpy, rasterio, osmium 4.4.0, shapely 2가 필요하다.

```sh
work=$(mktemp -d)
python3 scripts/extract-sema.py "$PBF" "$work/west.json"
python3 scripts/extend-west-terrain.py "$E126_TIF" "$E127_TIF"
python3 scripts/extend-west-roads.py "$work/west.json"
```

서쪽 26열 4,940개를 추가하고 OSM 원본 119개를 159개 구간으로 분할하면서 기존 절단 구간 4개를 교체한 이력이다. 서쪽 경계·분기점·상하행 연결과 기존 좌표를 다시 검사한다. 침수 시나리오의 공간 범위는 별도로 확인한다.

## 지도 시설의 세 가지 유입 경로

### 일반 시설과 상가

<a id="facility-validation"></a>

#### 시설 기준일과 좌표 대조

[시설별 원천과 보류 건수](data-sources.md#facility-origins) 및 [오산시 공개 파일별 원본·가공 행 수](data-sources.md#osan-files)는 매 빌드마다 실제 원장과 비교한다. `data/facilities.geojson`의 `ds`는 입력 묶음, `t`는 시설 유형, `n`은 명칭, `hd`와 `bd`는 행정동과 법정동, `addr`는 주소다. 각 Point는 `[경도, 위도]` 순서다. 지점명, 유형, 주소나 좌표를 바꾸면 기존 근거가 계속 유효한지 원본으로 다시 확인한다.

| 구분 | 읽는 법 |
|---|---|
| `source_id`, `reference_date` | 시설 명부의 자료 ID와 기준일이다. 심평원 분기 명부는 병·의원과 약국을 나눠 읽는다. 정류장은 국토부 원본의 `정보수집일`이다. 실제 영업·진료·도착 상태는 해당 서비스가 별도로 조회한다. |
| `source_release` | 제공기관의 공개본 날짜다. 버스 파일은 대조한 행의 수집일과 우연히 같다. 파일명이나 수정일로 빈 기준일을 채우지 않는다. |
| `point_source`, `point_reference`, `point_checked` | 별도 위치 근거, 그 자료의 기준일과 직접 대조한 날이다. 아파트 관리동·충전소 같은 대체 지점이나 OSM 좌표에 쓴다. OSM의 날짜는 PBF 헤더의 복제 기준 시각을 UTC 날짜로 표시한 값이다. 교육기관 인가·운영 여부와 무관하다. |
| `cs`, `prec` | `source`는 원본 좌표, `exact_road_match`는 도로명과 건물번호의 일치, `road_interpolated`는 번호 사이 보간이다. `exact`에도 원본 위치의 오차가 있을 수 있다. `complex_center`와 `low_precision_centroid`는 단지 대표점과 저정밀 중심점이다. `matched_osm`은 OSM 이용조건을 유지한다. |

[대조 코드](../scripts/facility-provenance.mjs)는 다음 순서로 판정한다.

1. 자료 ID와 시설 유형을 먼저 한정한다. 한글 NFC 정규화, 공백 제거, 주소 맨 앞 ‘경기도 오산시’·‘경기 오산시’·‘오산시’ 생략만 허용한다. 명칭과 주소 전체의 조합이 양쪽에서 각각 유일해야 한다. 도로명과 지번으로 한 원본 행이 두 점에 붙는 경우도 거부한다. 동·층·호, 괄호, 본번과 부번을 지우지 않는다.
2. [카탈로그 변환](../scripts/osan_catalog.py) 결과 `[명칭, 상세, 기준일]`에서 지식산업센터는 상세의 첫 항목을, 체육·착한가격·복지·실내놀이터·실내공기질은 두 번째 항목을 주소로 쓴다. 하나의 명칭·주소로 시설 분류가 둘 이상이면 기준일이 같아도 보류한다. 행 수나 제공 열이 달라지면 변환부부터 확인한다.
3. [공식 파일 판독기](../scripts/read-facility-files.py)는 중개업소의 `데이터 기준일자`, 공장·중계기·어린이보호구역·주차장의 `데이터기준일자`를 읽는다. 두 전국 표준자료는 `제공기관명=경기도 오산시`만, [심평원 2026년 3분기 파일](https://www.data.go.kr/catalog/15051059/fileData.json)은 두 명부의 시도·시군구가 경기·오산시인 행만 고른다. 심평원 명부의 날짜는 배포본 이름의 20260930이다. 분기를 바꿀 때는 공개 명칭·ZIP 내부 파일명·기준일을 함께 확인한다.
4. 정류장은 이름이 같아도 방향에 따라 다르다. 보유한 `sid`로 원본을 좁힌 뒤 정류장명·도시명·모바일단축번호(0은 미제공)까지 확인한다. [자세한 노선 구분](transport-data.md#노선과-정류장-원장)을 따른다.
5. 원본 좌표가 있는 표준자료·중계기·정류장·심평원은 저장된 원본 좌표와 1m 이내 일치해야 한다. 판정 거리는 오산 위도에서 경도 1도 89,000m, 위도 1도 111,200m를 사용한 단거리 근사다. 이 한계는 좌표 반올림을 대조하기 위한 값이다. 주소로만 대조한 공장·중개업소·시 카탈로그에서 위치 기준일을 추정하지 않는다.
6. [Geofabrik 대한민국 OSM 추출본](https://download.geofabrik.de/asia/south-korea.html) 중 경도 126.99–127.11, 위도 37.12–37.21 안의 `amenity=kindergarten`과 `railway=station`을 대조한다. 노드 좌표 또는 닫힌 선의 경계 상자 중심과 명칭(`name`, `name:ko` 순)을 함께 확인한다. 이름이 없는 유치원 도형은 원장의 `kindergarten` 분류와 1m 내 유일한 도형을 연결한다. OSM 기여자 표시와 ODbL을 유지한다.

##### 원본 파일로 재현하기

위 표의 링크에서 직접 받은 원본은 저장소 밖의 전용 디렉터리에 모은다. `3063140.csv`와 `15178010.csv`는 UTF-8, `15033599.csv`·`15012891.csv`·`15012896.csv`·`15067528.csv`는 CP949다. `15051059.zip`은 압축 그대로, [2026년 12월 31일 지도](https://download.geofabrik.de/asia/south-korea/south-korea-261231.osm.pbf)는 `south-korea-261231.osm.pbf`로 둔다. 이름만 바꾸고 파일 내용은 보존한다. 원본에는 개인정보가 있으므로 Git·로그·배포 파일에 올리지 않는다. 재배포로 일치하지 않으면 현재 버전의 변경점부터 확인한다.

```sh
# python3에 osmium 4.4.0을 설치한 환경에서, 저장소 루트를 기준으로 실행
node scripts/facility-provenance.mjs --verify /path/to/official-files
# 원본을 다시 검토하고 결측을 보강할 때만 실제 대조일을 입력
node scripts/facility-provenance.mjs --apply /path/to/official-files YYYY-MM-DD
npm run sources:update -- --refresh-manifest
npm run check:sources
npm run check:facilities
```

`--verify`는 원본 파일 해시와 결과를 [검증 기록](facility-evidence.json)에 대조한다. `--apply`는 기존 값을 바꾸지 않고 새 근거만 붙인다. 기관이 기존 행을 정정하면 충돌로 중단되므로 해당 변경의 근거를 먼저 검토한다. `check:sources`는 네트워크 없이 필드·오산시 카탈로그·위치와 날짜를 묶은 해시를 검사한다. 새 공개본이 나왔는지 판단하려면 별도로 기관의 원문이나 API와 비교한다.

<a id="district-review"></a>

#### 도로명주소와 행정동 교차 검증

[검증 집계](data-sources.md#주소와-행정동-재검토)는 신규 주소록을 반영할 때 [행정동 대조 기록](../src/lib/map/facility-review.json)과 함께 갱신한다. [변환기](../scripts/build-facility-districts.py)는 원장의 행 순서대로 비교한다. [빌드 검사](../scripts/check-facility-districts.mjs)는 원장·주소록·경계 파일의 해시, 다중 폴리곤과 구멍, 지점별 동과 집계를 독립적으로 검증한다. 지도 위의 점을 바꾸더라도 원장의 이름·행정동·좌표·기준일을 보존한다.

- [행정안전부 주소기반산업지원서비스](https://business.juso.go.kr/jst/jstAddressCuration)에서 ‘도로명주소 한글’의 월별 전체분을 받는다. ‘출입구 정보’는 별도 신청 자료다. 경기도 파일 `rnaddrkor_gyunggi.txt`의 법정동 코드 41370, 오산시, 지상 주소를 사용한다. 16번째 열인 행정동명은 참고용이다. 도로명과 건물 본번·부번이 일치하고 행정동이 하나일 때만 쓴다. 건물번호와 다음 층·호수를 분리한 뒤 공백을 지운다.
- [경기도 공장등록 현황](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=794V0223GQQ9O1P4WAP221637079&infSeq=3)에서 자료 기준일을 확인한다. `GG_OPENAPI_KEY`로 [공식 API](https://openapi.gg.go.kr/FACTRYREGISTTM)에 `ADMINIST_INST_NM=오산시`를 지정해 반환 행 수와 관할을 확인한다. 한 페이지 1,000건을 넘으면 가져오기를 멈춘다. 회사단체명, 정제 도로명주소, 정제 WGS84 경도·위도만 별도 작업 파일에 둔다. 이 파일과 키는 커밋하지 않는다. API 응답에 있는 원본 연락처나 요청 URL도 기록하지 않는다.
- 주소를 이용해 위치를 붙인 중개업소·체육시설·공장·실내놀이터·공기질 관리시설·착한가격업소만 교정 대상이다. 별도로 검수한 아파트, 원본 좌표 및 OSM 대조 지점에는 이 규칙을 적용하지 않는다. 원장과 경계가 다르면 도로명주소를 확인해 그 지점의 행정동을 정한다. 공식 주소 대조가 안 되는 행은 기존 동과 지도 경계가 일치할 때만 유지한다.
- 공장 명칭과 건물 주소 조합이 양쪽에서 하나이며 좌표와 주소가 같은 동이면 공장등록 자료를 우선한다. 다음 후보는 `home-addresses.json`에서 건물 주소가 한 곳이고 좌표가 주소 기준 동에 들어가는 지점이다. 보간·저정밀 점 또는 행정동이 달라진 점, 후보와 80m 넘게 떨어진 도로명 대조 점에만 후보를 적용한다. 80m는 우리집 주소록에서 한 주소의 여러 위치를 검토할 때 쓰는 서비스 기준이다. 주소록 원본은 상가·승강기 혼합이라 개별 지점의 기준일을 채우지 않는다. 좌표와 주소가 다른 동에 남으면 기존 정확 좌표와 해당 주소가 있는 예외만 `boundary_dong`에 기록한다.
- [서비스용 변환](../src/lib/map/facility-assignments.ts)은 `?view=map`과 인근 시설 거리, 동별 집계에서 동일하게 쓴다. 원본과 공개 압축본은 유지한다. `hd_source`는 주소 기준월, `prec=address_point`는 도로명주소의 대표점이다. 길찾기에서 실제 출입구와 다를 수 있음을 알린다. [동별 화면](../src/app/dong/%5Bname%5D/page.tsx)은 이 원장의 지점을 세며 과거 `dong_stats.json`의 시설 개수와 섞지 않는다. 기준이 오래된 5종과 공시 어린이집에 중복될 수 있는 OSM 유치원 표식을 뺀다. 정류장은 방향별 국토부 ID 단위다. 지도에 음식점을 별도로 그리는지 여부는 동별 통계와 독립적이다.

```sh
# 저장소 밖의 비공개 작업 디렉터리에 원본 ZIP을 둔다. --fetch의 출력은 새 경로여야 한다.
python3 scripts/build-facility-districts.py /path/to/202611.zip /path/to/factories.json --fetch --month 2026-11 --gg-date 2025-12-31 --checked 2027-01-01 --verify
# 당시 파일만 다시 대조할 때는 --fetch를 뺀다. 새 기준으로 교체할 때는 날짜를 바꾸고 --verify를 빼서 생성한다.
npm run sources:update
npm run check:sources
```

#### 지도와 보관본의 차이

`map/legacy-layers.ts`의 2020년 공중화장실·전기차 충전소·무더위쉼터·보호수·CCTV는 보관한다. 지도 응답에서는 이 다섯 유형을 제외한다. `src/lib/osan-catalog.json`의 실내놀이터(15128240)·착한가격업소(3082153) 상호 대조와 음식점 제외까지 적용하면 2,570개다. `CityMap.loadOptional`에서 전용 경로로 그리는 학교 47개·병의원 267개·약국 103개를 빼면 2,153개가 남는다. 추가 중복 제거와 표시 조건이 있어 화면에 동시에 보이는 수는 달라진다.

`data/stores.json`은 2026-09-30 상가 11,316개 중 지도용 8,209개를 내보낸다. `src/lib/public-exposure.ts`는 식당 상호도 일부 건물명에서 지운다. 음식점의 건물 윤곽과 `data/places.json`, `src/lib/live/restaurant-hours.json` 등 상세용 데이터는 보존한다.
### 학교·행정기관·생활 정보

`map/civic-places.ts`의 학교 49개 지점에는 오산중·고가 한 지점을 공유하는 등 50개 학교가 연결된다. 행정복지센터는 8개다. `facilities.geojson`의 `school_official`과 `data/events.json`의 `verified_services.public_offices`에서 가져온 지점을 정리했으며 임시청사·이전 주소는 해당 행의 주석과 원문 링크를 대조한다. `map/civic-links.json`에서 이름별 공식 링크를 확인한다. `data/events.json`의 `verified_services.libraries` 7곳, 의료기관 자료, `map/venue-news.ts`의 장소 연결을 함께 확인한다. 같은 기관을 일반 행사 모형과 시설 모형으로 중복 등록하지 않는다.
### 전용 모형

[sites.ts](../src/lib/map/sites.ts)의 `Site` 129개는 후보 목록이다. 공사 7개는 `works.ts`의 `reviewBy`, 다이소 6개 중 입점형 2개는 `daiso.ts`의 `hostId`로 별도 모형 여부를 판단한다. `marts.json` 6개, `local-groceries.json` 21개, `branches.json` 5개, `vets.json` 19개 등도 이 경로에 합쳐진다.

[대형마트 모형](../src/lib/map/mart-model.ts)은 `model=mart`인 지점의 식별자로 입구와 처마를 구분한다. 이마트의 노란 사각 입구, 롯데마트의 빨간 아치, 홈플러스의 청록색 유리문 틀과 입점한 다이소의 쇼핑백은 지도에서 구별하기 위한 점토 모형이다. 실제 도면이나 출입구 좌표를 뜻하지 않는다. 지붕 위 카트는 기존 상자와 구 인스턴스를 사용한다.

[모형의 화면 경계](../src/lib/map/public-models.ts)는 배치 조정 후 개별 부품을 화면에 투영해 구한다. 매장을 선택하면 [카메라](../src/lib/map/camera.ts)가 상세창 바깥에 이름표와 카트가 들어올 자리를 남기고, 학교 깃발에 가려지는 낮은 시점을 제한한다. 지도를 직접 끌어 이동하면 이 제한이 풀린다. 간판이나 지붕의 높이를 바꾸면 바퀴와 지붕의 접점, 선택 시점에서의 바퀴 노출, 건물과 주변 시설의 겹침을 [실루엣](../scripts/check-map-silhouettes.test.mjs)과 [지도 배치](../scripts/check-landmarks.test.mjs)에서 검사한다.

`site-directory.ts`, `municipal-sites.ts`와 `municipal.ts`가 `municipal-*.json`의 전화·홈페이지·공지·이용 동선을 잇는다. `id`는 공유 주소와 선택에 쓰므로 이름이 바뀌어도 유지한다. `aliases`, `coordSource`, `coordDate`, `referenceDate`, `checkedAt`을 구분한다. 129개 중 89개는 `coordDate`가 없다.

[parks.ts](../src/lib/map/parks.ts)는 [전국 도시공원 표준데이터](https://www.data.go.kr/data/15012890/standard.do) 2026-12-15 오산 110곳 중 1ha 이상 31곳을 선별했다. 죽미령은 기념시설 모형을 사용한다. 고인돌공원과 맑음터공원은 원본과 대조한 OSM 도형 468587337·1317056367 중심점을 쓰고 원래 좌표는 `sourceLat, sourceLon`으로 보존한다. 맑음터공원 캠핑장은 내부의 공중화장실 지점(2020-03-10 자료)을 2026-12-31에 대조한 별도 안내 위치다.

## 모형, 글자와 선택이 이어지는 방식

- [CityMap.tsx](../src/components/CityMap.tsx)는 `map/meshes.ts`의 지형과 받침, 토지·물, 도로·철도, `landmarks.ts`의 `miniatureScene`, 건물과 행정동 바닥을 조립한다. `build-tasks.ts`는 반복 생성 작업이 약 18ms를 넘으면 다음 처리 기회를 양보한다. `tilt-shift.ts`와 `precipitation.ts`는 보여 주는 효과이므로 지형 좌표를 수정하지 않는다.
- `public-models.ts`, `civic-models.ts`, `heritage.ts`, `services.ts`, `park-model.ts`, `osaek.ts`, `stadium.ts` 등에 전용 입체 모형이 있다. `miniatures.ts`의 `facilityGeometry`는 반복되는 학교·병의원·약국 등에 쓰인다. 같은 기하를 재사용하는 인스턴스에 앱의 장소 ID가 대응해야 한다.
- `facility-layout.ts`의 `layoutFacilities`는 같은 주소와 주변 모형의 크기를 고려해 배치하고 `drapeFacilities`에서 실제 표시 지점의 높이를 구한다. `host-buildings.ts`가 시설을 덮는 일반 건물을 가리고 `store-cutaway.ts`에서 마트 등과 실제로 겹치는 부분을 처리한다. 새 모형 크기를 바꾸면 충돌 반경, 가려지는 일반 건물과 클릭할 삼각형의 대응도 같이 확인한다.
- `syncExtras`는 카메라 거리에 맞춰 후보를 모은다. 병의원·약국은 `orbit.radius`가 모바일 1,420, 그 외 1,840 미만일 때 근거리 대상으로 삼는다. `drawLabels`는 강조 순서와 충돌을 확인해 글자 버튼과 소식 숫자를 놓는다. 우리집은 별도 클레이 아이콘도 허용한다.
- 모형 클릭은 보이는 대상의 레이 교차 결과에서 `instanceId`나 `faceIndex`로 장소·건물에 연결한다. 글자 클릭도 `selectMarker`·`selectSite` 경로와 상세가 맞아야 한다. `/#site-<id>`로 연 시설과 지도에서 연 시설의 제목·주소를 비교한다. `pointerup`에서 기본 버튼, 회전 제외, 이동량이 마우스 6px·그 외 16px 미만일 때 탭으로 처리한다. 글자 위에서 시작하는 드래그도 확인한다.

## 영업시간과 휴무

- [국립중앙의료원 병의원](https://www.data.go.kr/data/15000736/openapi.do)과 [약국](https://www.data.go.kr/data/15000576/openapi.do) 자료를 담은 `data/clinics.json` 264개·`data/pharmacies.json` 100개는 2026-12-30 수집본이다. [심평원 명부](https://www.data.go.kr/data/15051059/fileData.do) 등 일반 시설의 기초 위치 자료와 수가 다르다. `/api/places`는 브라우저에서 재검증하며 CDN은 다음 분 경계를 넘지 않는 범위에서 최대 30초 공유한다. [places.ts](../src/lib/live/places.ts)는 중계가 수집한 시각을 기준으로 12시간 후 첫 조회나 아침 점검에서 갱신한다. 중계를 사용하지 않는 로컬 직접 조회는 24시간이다. 한 번에 500개, 최대 4쪽이며 실패한 종류는 직전 자료와 시각을 유지하며 15분부터 최대 6시간까지 간격을 두 배로 늘려 개별 재시도한다. `CityMap`은 15분마다 명부를 받아 [기기에서 분 단위로](../src/lib/live/schedule-clock.ts) 진료·영업 상태를 갱신하고, 탭이 보이면 즉시 시각을 다시 맞춘다. 조회 실패 후 시각 표시는 숨기고 60초 후 재시도한다. 진료 접수 마감은 별도 정보가 필요하다. 의료 시간표의 `0000-0000`처럼 양끝이 같은 값은 제외하고 명시적인 `0000-2400`만 종일 운영으로 본다.
- [병의원과 약국의 서버 저장본](../src/lib/live/medical-snapshot.ts)은 `local_refresh`의 `medical-directory-v1-clinic`과 `medical-directory-v1-pharmacy` 두 행이다. 원본 수집 시각, 유효 건수 및 공개 필드만 압축해 저장한다. 원본·일부 페이지만 받은 명부·개인 요청은 저장하지 않는다. 배포 후 지도에서 최대 450ms만 기다린다. 느리면 직전 자료로 먼저 응답하고 60초 이내 다시 조회한다. 근처와 공유 페이지는 원기관 호출 없이 새 저장본을 읽는다. 기관이 이전하거나 없어진 경우 옛 공유 주소를 유지하지 않는다.
- [의료 위치 대조표](../src/lib/live/medical-location.ts)는 국립중앙의료원 명부 364곳 중 심평원과 유형·이름·도로명·건물번호가 하나씩 대응하는 357곳을 비교했다. 200m 이상 차이 난 병의원 10곳과 약국 5곳만 조정했다. 시 경계 밖 4곳을 포함한다. 원플란트치과의원과 공진한약국은 단지 대표점이므로 실제 상가 출입구와 다를 수 있다. 백치과의원은 층 정보가 달라 원래의 상세 주소를 유지한다. 시설 이름, 주소, ID와 비교한 원점이 그대로일 때만 보정한다. [회귀 검사](../scripts/check-medical-snapshot.test.mjs)에서 경계, 지도, 우리집 거리와 공유 위치를 다시 대조한다.
- `src/lib/service-day.ts`와 `src/lib/korean-holidays.json`이 서울 날짜 및 2026·2027년 공휴일을 결정한다. 원문 요일 1~7, 공휴일 8을 주간 키와 `holiday`로 저장한다. [hours.ts](../src/lib/live/hours.ts)의 `medicalHours`는 비어 있는 진료시간을 제거한다. 일반 일정의 `null`은 명시한 휴무, `undefined`는 미공개다. `atMinute`가 전날 자정 넘김과 휴게시간 등을 판정하며 `activity`의 `unknown`은 빈 글자로 둔다.
- [site-status.ts](../src/lib/map/site-status.ts)의 `siteSchedule`은 월별 공식 휴무일 → 날짜별 특별 운영 → 월 공지가 없는 경우의 휴무 예정일·정기 수요일 → 해당 공휴일 휴무 → 요일별 시간 → 공통 시간 순서로 본다. 공휴일에 일반 시간만으로 열었다고 가정하지 않는다. `yearRound`, `hoursCaution`과 일정의 `confirmed`도 확인한다. 도서관은 `map/libraries.ts`의 날짜별 휴관과 휴게시간을 쓴다. [OpeningHours.tsx](../src/components/OpeningHours.tsx)의 10일 선택과 지도 문구를 오늘·자정·대체공휴일·다음 달로 나눠 비교한다.

## 오색시장 안 지도와 오색전

시 전체 지도에는 `map/osaek.ts`의 시장 모형을 배치한다. 내부 `/market/osaek`는 [별도 화면](../src/app/market/osaek/)이다. [오색시장 기록](osaek-market.md)의 관광안내서·한국관광공사 거리 해설과 2027-01-01에 대조한 골목 약도다. 숫자는 건물번호다. 약도상의 위치와 점포 주소가 실제 출입구를 보장하지 않는다.

1. [온누리상품권 가맹점](https://www.data.go.kr/data/3060079/fileData.do) 2026-10-31 CSV와 상가정보 2026-09-30 ZIP으로 `python3 scripts/build-osaek-directory.py "$ONNURI_CSV" "$STORES_ZIP"`을 실행한다. 오산오색시장 등록 284개에서 구역 밖 1개와 같은 건물 중복 1개를 정리해 `map/osaek-shops.json`의 127개 주소·282개 점포를 만든다. 단일 좌표 109개 외 18개는 `RESOLVED`에 근거를 두고 직접 대조했다. 분기가 바뀌면 코드에 고정된 경기 CSV 이름, 날짜, 예외 상호·주소, 예상 건수를 먼저 검토한다.
2. `guide.ts`가 위경도를 북쪽이 위인 약도에 투영하고 5개 골목과 둘레를 구분한다. 길찾기는 원래 위경도를 사용한다. `map/osaek-layout.json`은 그림과 길 표시의 공통 기준이다. 주차 정보는 `map/parking.json` 등도 확인한다. `MarketMap.tsx`와 `MarketDrawing.tsx`는 `clay/guide.webp`를 쓰다가 줌 1.55 이상에서 `clay/detail.webp`를 덧그린다. `useMarketView.ts`에서 주소·점포 선택 및 뒤로 가기를 확인한다.
3. 약도를 바꾸면 Node 22.13 이상, 프로젝트 의존성, `uv`와 `cwebp`가 있는 환경에서 `uv run --no-project scripts/render-osaek-clay.py --preview /tmp/osaek.png`로 확인한다. `--preview /tmp/osaek.png`를 빼면 `scripts/build-osaek-model.mjs`가 만든 장면을 Blender Cycles로 렌더링해 두 WebP를 갱신한다. 목록 변경만으로 배경을 다시 굽지 않는다.
4. **오색전 가맹 여부**는 [경기도 지역화폐 가맹점](https://www.data.go.kr/data/15058640/openapi.do)의 별도 대조 결과다. [build-osaek-pay.mjs](../scripts/build-osaek-pay.mjs)는 서버용 `GG_OPENAPI_KEY`가 설정된 환경에서 `node scripts/build-osaek-pay.mjs`로 실행한다. 대안은 공식 파일을 이용한 `node scripts/build-osaek-pay.mjs --csv "$MERCHANT_CSV" --as-of "$FILE_DATE"`이다. 날짜는 `YYYY-MM-DD`, CSV 상한은 500MiB다. 웹 목록과 샘플 응답은 입력으로 쓰지 않는다.
5. `RegionMnyFacltStus`에서 오산시, 계속사업자(01), 폐업일 없음, 정제 도로명주소가 있는 행을 선별한다. [osaek-pay.ts](../src/lib/osaek-pay.ts)는 정규화한 상호·도로명·건물번호가 맞고 중복 후보가 없으며 양쪽에 적힌 동·층·호가 충돌하지 않을 때만 연결한다. `src/lib/osaek-pay-data.json`은 2027-01-01 API 대조 490개로 시장 외 생활 가게·병의원 등도 포함한다. [OsaekPay.tsx](../src/components/OsaekPay.tsx)는 상세에 조회일과 시청 검색 링크를 보여 준다. 단말기의 현재 결제 가능 여부를 보증하지 않는다.
6. [시 전체 가맹점 찾기](community-data.md#osaek-pay)는 별도 API로 불러온다. 지도에서 `pay:`로 시작하는 표시는 `venue:true`를 통해 글자만 올린다. 기존 장소는 상호·주소를 모두 검증하고 150m 이내의 한 곳으로 대조된 경우에만 같은 모형에 붙인다. 목록에서 선택한 가게와 조건에 맞는 주변 450m 안의 다른 주소 최대 8곳만 표시한다. 음식점·카페·업종 충돌은 선택한 주소만 표시한다. 단지 중심은 단지까지의 거리이고 호실은 표시하지 않는다.

## 아이콘과 이용 조건

- [시장 골목 지도](../src/app/market/osaek/MarketDrawing.tsx)는 `clay/guide.webp`와 `clay/detail.webp`를 모듈로 불러온다. 교체 시 [생성 절차](osaek-market.md), [화면 코드](../src/app/market/osaek/MarketMap.tsx), 이미지 2개의 지문을 함께 확인한다.
- [초기 화면 아이콘](../public/home/) 14개는 이전 경로의 정적 파일이다. 현재 클레이 아이콘을 바꿀 때는 `public/clay/`와 아래 경로를 확인한다. 배포 경로에 있다는 사실만으로 실제 사용을 단정하지 않는다.

- [clay-icons.ts](../src/lib/clay-icons.ts)의 `clayIcon`·`placeIcon`·`lifeIcon`은 화면용 [public/clay/](../public/clay/) PNG 24종과 연결된다. [이슈 #3](https://github.com/kuil09/osan-twin/issues/3) 제공 이미지의 원저작자와 상업 이용·재배포 조건은 [라이선스 검토 기록](license-audit.md)에서도 미확정이다. 별도 WebP 중 `briefcase`·`foldmap`의 재생성 명령도 확인되지 않았다.
- `node scripts/render-station-icons.mjs`는 Playwright의 Chrome과 로컬 Three.js로 `station-metro.webp`·`station-rail.webp`·`station-coach.webp`를 224×160으로 렌더링한다. [Three.js](../public/licenses/three.txt)와 [claymation](../public/licenses/claymation.txt)의 코드 고지는 별도 이미지·지도 자료의 사용권과 구별한다.
- 저장소의 [출처별 고지](../src/lib/licenses.ts)는 건물·도로의 [Overture](https://docs.overturemaps.org/attribution/)와 [OSM](https://www.openstreetmap.org/copyright), 도로의 TomTom, 수계·토지의 OSM 및 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 명시한다. 시설에서는 `ds`가 `osm_`으로 시작하는 지점 25개와 `cs`가 `matched_osm`인 대조 좌표 1개에 적용한다. 다른 기관의 속성은 원자료별 이용 조건을 따로 확인한다.
- 행정동 도형은 SGIS 공공누리 제1유형 자료를 가공한 [admdongkor 고지](../public/licenses/admdongkor.txt)와 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)을 유지한다. 인구 등 결합 통계는 별도다. 지형과 건물 고도는 [Copernicus DEM 조건](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)에 맞춰 `demCredit`과 `demNotice` 원문을 유지한다. 자료나 날짜를 바꿀 때 다운로드 고지와 출처 화면을 함께 검토한다.

## 변경 후 점검

저장소 루트에서 다음 검사를 실행한다. 첫 명령은 셸의 중괄호 확장을 지원하는 bash·zsh 기준이다.

```sh
node --experimental-strip-types --test --test-concurrency=2 scripts/check-{building-heights,city-markers,district-floor,exposure,facility-layout,home-candidate,landmarks,licenses,map-build,map-silhouettes,map-startup,map-weather,motorways,osaek-directory,parks,picking,public-stats,service-day,source-dates}.test.mjs
node scripts/check-facilities.mjs
node --experimental-strip-types --test scripts/check-osaek-pay.test.mjs
```

이미 실행 중인 배포 모드 로컬 서버의 주소와 브라우저가 준비된 경우에만 다음 화면 검사를 추가한다. 예시는 3486 포트다. 시장과 가맹점은 각각 `--webkit`을 추가해 터치 동작도 확인할 수 있다.

```sh
base=http://localhost:3486
node scripts/check-map-drag.mjs "$base"
node scripts/check-osaek-map.mjs "$base" --entry
node scripts/check-osaek-pay.mjs "$base"
```

마지막으로 오색시장·성호초, 궐리사와 주변 마트, 소리울도서관, 해독한의원 주변을 축소·확대·회전하며 본다. 같은 장소가 두 번 그려지거나 이름 클릭과 건물 클릭이 다른 곳을 열지 않는지, 동 경계와 도로가 서쪽까지 이어지는지, 모바일에서 시장 목록과 상세를 오가며 선택이 보존되는지 확인한다.

### 공장 명부와 위치 출처 구분

[경기도 오산시 기업체 현황](https://www.data.go.kr/data/15033599/fileData.do)은 2026년 6월 30일 기준, [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)이다. 지도 원장에는 위치가 연결된 공장 212개가 있다. [경기도 공장등록 현황](https://www.data.go.kr/data/15057023/openapi.do)은 별도 좌표 대조 자료다. 출처 화면, [공개 파일 고지](../src/lib/licenses.ts)와 [포털 배포 기록](osan-releases.json)의 기관·자료명·이용 조건을 함께 검토한다. 시설 파일의 ODbL 고지는 명시된 OpenStreetMap 자료와 대조 좌표에 적용한다.

### 생활시설과 브랜드 에셋

[생활시설](local-services.md)의 좌표와 [모형](../src/lib/map/local-points.ts)은 선택한 종류별로만 그린다. [점토 모형](../scripts/service-icons.mjs)과 [내보내기](../scripts/render-brand.mjs)를 수정한 뒤 한글 글꼴과 Chrome이 있는 제작 환경에서 `rtk proxy node scripts/render-station-icons.mjs --services`를 실행한다. `public/clay/service-*.webp`와 `osan-twin.png`(112px), `osan-touch.png`(180px), `osan-preview.png`(1200×630), `src/app/favicon.ico`(16·32·48·64px)를 검사한다. [장소 공유](sharing.md)의 PNG는 브라우저에서 따로 그린다.

### 대형마트 휴점일 확인

[점포별 자료](../src/lib/map/marts.json)의 `closureCalendar`에는 월별 안내에서 확인한 날짜만 둔다. 2027년 1월 2일 [이마트 오산점](https://store.emart.com/branch/view.do?id=1070)은 1월 13·27일과 2월 10·24일을 안내했다. [롯데마트 문화센터의 정기휴점 안내](https://m.culture.lottemart.com/cu/gus/course/courseinfo/courseview.do?cls_cd=20260441011056)는 일반 규칙의 근거다. 롯데마트와 홈플러스의 해당 월 매장 공지를 확인하기 전에는 예정으로 표시한다. [운영 보고서](usage-privacy.md#report)에서 이번 달의 공지 누락을 확인한다.
