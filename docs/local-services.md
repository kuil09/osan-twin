# 생활시설 안내와 도로 안전

[생활시설 안내](https://osan-twin.vercel.app/#services)는 7개 메뉴에서 8개 목록을 연다. 겨울철 도로에서 결빙 이력과 제설함을 전환하고, 교통약자 이동지원 절차는 전동휠체어 충전기 안에서 본다. 아래의 주기는 원본 제공처가 밝힌 갱신 주기다. 앱은 담당자가 새 파일을 대조해 배포할 때 바뀐다.

|원본과 재현 절차|공개 경로의 `/#services/` 뒷부분|제공기관과 주기|
|---|---|---|
|[민원·대피시설](service-civic.md) · `civic.json`|발급기 `kiosk`, 민방위 대피소 `shelter`|행정안전부 수시|
|[생활·이동지원](service-daily.md) · `daily.json`|전동휠체어 충전 `charger`, 지역아동센터 `care`, 자동차검사소 `inspection`|오산시 충전기·검사소 반기, 이동지원·아동센터 연간|
|[겨울철 도로·옐로카펫](service-street.md) · `street.json`|상습 결빙구간 `ice`, 제설함 `grit`, 옐로카펫 `yellow`|행정안전부 결빙구간 연간, 오산시 제설함·옐로카펫 연간, 횡단보도 반기|

## 화면과 데이터

- [경로와 분류](../src/lib/local-services/guide.ts)는 [홈](../src/components/HomeApp.tsx)의 메뉴와 [생활시설 화면](../src/components/LocalServices.tsx)이 공유한다. [목록 로딩](../src/components/useServices.ts)에서 [분류별 자료](../src/lib/local-services/catalog.ts) 한 묶음을 동적으로 불러온다. 새 생활시설이나 공유 주소로 처음 접속하면 집 주변 조회를 미루고 저장한 좌표로 거리만 계산한다. 공개 파일은 [local-services](../src/lib/local-services)에 있다. 시설 조회를 위해 별도의 외부 API를 호출하지 않는다. 공식 안내 링크나 기존 결제처 안내는 각 기능의 동작을 따른다.
- 출발점을 지정하면 해당 위치, 없으면 저장한 집을 기준으로 기기에서 직선거리를 정렬한다. 둘 다 없으면 이름순이다. 같은 주소의 발급기, 같은 시설명과 좌표의 충전기를 묶고 내부 위치별 운영시간과 서류를 구별한다. 좌표 근거가 없는 곳은 목록에만 남긴다.
- [CityMap](../src/components/CityMap.tsx)의 [지면 모형](../src/lib/map/local-points.ts)은 같은 좌표를 하나로 그리고 가까운 모형의 크기를 줄인다. 실내 시설은 실제로 지붕과 겹칠 때만 그 위로 표식을 올린다. 옐로카펫·제설함·결빙 이력은 도로면을 따른다. 결빙구간은 검증한 기점·종점만, 횡단보도와의 직접 연결은 원본 좌표가 일치한 옐로카펫만 쓴다. [학교명과 좌표의 불일치](service-street.md) 때문에 옐로카펫은 지번과 등록 좌표를 기준으로 안내한다. 초등학교 이름으로 검색하면 학교 기준점에서 직선 400m 이내인 등록 지점을 보여준다. 학교 상세에서 연 옐로카펫 목록은 이 거리 안의 등록 수와 시 전체 거리순을 구분한다. 검색 중에는 결과 안에서만 센다. 이름과 주소가 같은 제설함 두 곳의 거리가 1m 미만이면 원본 좌표의 서쪽부터 목록과 지도·상세에 A·B를 표시한다. 앱에서 구분하기 위한 문자다. 두 등록 지점의 원래 명칭과 좌표, 기기 수량, 공유 식별자는 유지한다. 일반 지도도 도로가 켜진 근거리에서 거리 자료를 지연 로드한다. [공유 링크](../src/lib/shared-page.ts)는 등록된 공개 코드 하나로 시설을 찾는다. 집, 검색어, 거리나 필터는 공유하지 않는다.
- [WebMCP](../public/webmcp.md)의 [osan_local_services](../src/lib/public-tools.ts)는 같은 8종 `kind` 중 하나와 선택 검색어 `query`를 받는다. 오산 전역의 개별 자료를 세고 최대 20건을 반환한다. UI에서 묶은 건물 수와 기기 수는 다를 수 있다. [출처 화면](../src/app/sources/page.tsx)은 서버에서 10종 원자료의 제공기관, 링크와 날짜를 읽는다.

## 갱신과 점검

원본 번호와 주소, 제공기관, 열과 파일 SHA-256, 이용 조건을 새로 대조한 후 해당 문서의 명령을 실행한다. 전국 원본은 저장소 밖에 둔다. `rtk proxy npm run check:sources:services`는 원본 10종과 배포 데이터 3개를 온라인 대조한다. 이 명령은 검증용으로만 실행하며 사이트 요청에는 연결하지 않는다. 다음은 온라인 재생성 예시다. 필요한 분류만 실행하며 오프라인 재현은 위 세 문서를 따른다.

```sh
rtk proxy python3 -B scripts/import-civic-services.py --fetch --write
rtk proxy python3 -B scripts/import-daily-services.py --fetch --write
rtk proxy python3 -B scripts/import-street-services.py
```

원본 해시가 달라지면 기관별 건수, 필수 필드, 비공개 정보, 좌표 범위와 중복, 시간대 예외를 확인하고 스크립트 검증값과 출처를 함께 고친다. 지역아동센터·제설함·옐로카펫의 저작자표시를 유지한다. `asOf`는 발급기·대피시설의 원본 최종 수정일, 결빙구간의 배포일, 다른 표준자료의 데이터 기준일이다. `checked`는 배포본 대조일이다.

- 운영기관의 [이동지원 안내](https://www.osuc.or.kr/cms/content/view/222), [돌봄 신청](https://www.gov.kr/portal/onestopSvc/alltowncare), [자동차검사](https://www.car365.go.kr/ccpt/carlife/operate/carInspRsvtView.do?_menuId=M620301000)를 연다. 운행과 접수를 구별한다. 빈 시간이나 충전기 00시~00시를 종일 운영으로 간주하지 않는다. 정원으로 빈자리를, 정기검사로 종합검사 가능 여부를 추정하지 않는다.
- 민방위 대피시설과 지진 옥외대피장소는 [국민안전24](https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=235)에서 구별한다. 등록 위치로 출입구나 현재 개방 여부를 보장할 수 없다. 결빙 이력과 제설함 위치는 실시간 노면 상태나 잔량을 알려 주지 않는다.
- `rtk proxy node scripts/check-local-services.mjs http://localhost:3000`에서 화면의 목록 복귀, 위치가 겹치는 기기 전환, 주말·공휴일, 공유 링크와 지도 선택을 점검한다. `rtk proxy node --experimental-strip-types --test scripts/check-public-tools.test.mjs scripts/check-local-services.test.mjs scripts/check-local-points.test.mjs scripts/check-source-dates.test.mjs`로 공개 도구와 출처를 확인한다. 모형을 바꿨을 때만 `rtk proxy node scripts/render-station-icons.mjs --services`로 [시설 아이콘](../scripts/service-icons.mjs)과 [공유 이미지](../scripts/render-brand.mjs)를 다시 만든다.
