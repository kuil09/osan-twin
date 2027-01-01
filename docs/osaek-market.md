# 오산오색시장 골목 지도

오산오색시장 시설 카드에서 [시장 안 지도](https://osan-twin.vercel.app/market/osaek)를 연다. 공개 링크는 로그인이나 집 위치가 없어도 작동한다. 시장용 점포 자료는 이 경로에서만 읽는다.

## 안내 기준

2027년 1월 1일에 [오산시 관광안내서 9~10쪽](https://www.ggtourmap.or.kr/fileUpload/OsanCityTouristmapEngWeb_1.pdf#page=9)의 길 연결과 [한국관광공사의 거리별 안내](https://korean.visitkorea.or.kr/detail/ms_detail.do?cotid=0a332f52-d458-46f1-9102-65775845c420)를 대조했다. 관광안내서의 예전 점포 목록과 점포 일련번호는 사용하지 않는다. 북쪽을 위에 두고 좁은 중앙 블록을 넓힌 약도다. 지붕과 나무는 구역을 구별하는 장식이다. 숫자 표지는 도로명주소의 건물번호다. 길찾기는 위경도 원본을 사용한다.

| 거리 | 등록된 도로명 기준 | 점포 수 |
| --- | --- | ---: |
| 빨강길 | 시장길 | 88 |
| 녹색길 | 성호새싹길 | 78 |
| 미소거리 | 오산로272번길 | 31 |
| 아름거리 | 오산로278번길 | 42 |
| 맘스거리 | 오산로290번길 | 23 |
| 시장 둘레 | 성호대로, 오산로, 오산로300번길 | 20 |

주소는 정문, 통로 쪽 출입구나 좌판의 위치와 다를 수 있다. 시장 둘레는 편의를 위해 묶은 외곽 주소다. 같은 건물의 점포는 함께 표시한다. 시장에 등록된 모든 상인, 임시 오일장, 실시간 영업 여부까지 포괄하지 않는다.

## 목록을 다시 만들 때

1. 소상공인시장진흥공단 [온누리상품권 가맹점 현황](https://www.data.go.kr/data/3060079/fileData.do) 2026-10-31 CSV와 [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do) 2026-09-30 ZIP을 작업 폴더 밖에 내려받는다. 전국 원본과 계정 정보는 저장소에 넣지 않는다.
2. `python3 scripts/build-osaek-directory.py /경로/onnuri.csv /경로/shops.zip`을 실행한다. 다음 분기에는 파일 기준일과 CSV 헤더, 시군구·시장명, 신규 주소 및 중복 예외부터 다시 대조한다.
3. 오산오색시장(구 오산중앙시장) 등록 284건 중 성호대로 남쪽 대원로15번길 7 한 건을 제외한다. 천안상회는 같은 주소에 호수가 상이한 두 건이 있어 건물까지만 한 번 표시한다. 성호새싹길 31은 [음식점 인허가](https://db114.kr/place/food/view/F22_4000000_4000000-101-2025-00206)와 상가정보를 대조해 상호와 호수를 정리했다.
4. 127개 도로명주소 중 109곳은 상가정보의 해당 주소에 좌표가 하나였다. 누락 11곳, 여러 좌표가 있는 5곳, 같은 필지에 서로 다른 건물관리번호가 있는 2곳은 [Geocoder-KR](https://github.com/gisman/geocoder-kr)에서 오산동 코드와 건물번호를 대조했다. `RESOLVED`는 이 18곳에만 적용한다. 화면에서 주소 변환 API를 호출하지 않는다.
5. 주차장은 기존 `parking.json`의 오산도시공사 자료를 이용한다. 운영시간과 요금은 [주차포털](https://parking.osuc.or.kr/park/fee), 개방화장실은 [경기도 물정보시스템](https://water.gg.go.kr/main/ctzn/restroom.do?pageIndex=787), 정류장 번호·방향은 [경기버스정보 33번](https://m.gbis.go.kr/routeBusLocation/241358001)을 확인한다. 연락처, 화장실 개방시간과 자료 링크가 바뀌면 출처 탭도 고친다.

## 클레이 안내도를 다시 그릴 때

도시 지도의 오색시장 아케이드, 학교, 정류장, 마을버스 모델을 그대로 불러와 입체 장면을 만든다. 가판대의 상품과 차양은 거리의 특징을 알려주는 장식이다. 각 가판대를 점포 한 곳으로 간주하거나 길찾기 좌표로 쓰지 않는다.

- 골목을 옮기면 `src/lib/map/osaek-layout.json`의 선분, `guide.ts`의 지명과 주소 투영, `MarketDrawing.tsx`의 아케이드 지붕 위치를 함께 검토한다. 바닥은 북쪽이 위인 400×480 좌표계다. 모형과 터치 영역이 같은 선분과 색을 읽는다.
- Node 22.13 이상, 프로젝트 의존성, `uv`와 `cwebp`가 있는 작업 환경에서 저장소 루트를 연다. `uv run --no-project scripts/render-osaek-clay.py --preview /tmp/osaek.png`로 먼저 확인한다. `--preview /tmp/osaek.png`를 빼고 실행하면 `scripts/build-osaek-model.mjs`에서 장면을 만들고 Blender Cycles에서 전체와 확대 화면을 같은 방향으로 렌더링한다.
- `src/app/market/osaek/clay`의 두 WebP 파일을 함께 커밋한다. 도시 지도를 여는 동안에는 이 파일들을 받지 않는다. 시장에서 먼저 `guide.webp`를 쓰고 1.55배 이상 확대할 때 `detail.webp`를 얹는다. 점포나 운영 정보만 바꾸면 그림을 다시 만들 필요가 없다.
- 안내문과 건물번호, 골목과 주차장 버튼은 화면에서 따로 그린다. 그림을 받지 못해도 다섯 골목의 약도와 주소 목록을 사용할 수 있다.

## 검증

`node --test scripts/check-osaek-directory.test.mjs`로 가맹점 중복, 주소와 골목 구분, 공유 링크, 편의시설 방향을 검사한다. 배포용 서버를 띄운 뒤 `node scripts/check-osaek-map.mjs http://localhost:3486 --entry`를 실행한다. WebKit 터치 동작은 `--webkit`을 추가한다. `SHOT_DIR`을 지정하면 비교 화면이 저장된다.
