# 오산 교육 정보 인수인계

[전체 구조](architecture.md) · [학교 출처와 파일](data-sources.md#school) · [학원 출처와 파일](data-sources.md#academies) · [동네 공지](local-notices.md)

## 어느 화면에 무엇이 연결되나

- **생활편의 → 학교·교육** 또는 [학교 목록](https://osan-twin.vercel.app/#schools)에서 학교급을 고른다. 우리집이 있으면 기기에서 직선거리순, 없으면 이름순으로 정렬한다. 학교를 누르거나 지도에서 같은 시설을 열면 [시설 상세](../src/components/CivicPlacePanel.tsx)와 [학교 정보](../src/components/SchoolMeals.tsx)를 사용한다. 목록에 대학 2곳을 포함한다. 대학은 공식 학사일정으로 연결한다.
- **학교 상세 → 급식·학사일정·시간표**는 선택한 탭에 필요한 자료만 요청한다. [고정 장소](../src/components/HomePins.tsx)에서도 같은 탭을 사용할 수 있다. 학년·학급 선택과 집 위치는 나이스나 오산 트윈 교육 API에 전달하지 않는다. 학교별 고정은 기기의 공개 시설 ID로만 보관한다.
- **생활편의 → 학원·교습소와 교습비** 또는 [학원 목록](https://osan-twin.vercel.app/#academies)에서 전체 등록 기관을 한 번에 받아 동네·분야·기관 유형·과정·교습비 공개 여부를 기기에서 거른다. [학교 목록 화면](../src/components/Schools.tsx)에서도 이동한다. 위치는 건물 또는 단지 단위다.

## 공식 API와 저장 경계

인증된 교육부 나이스 `https://open.neis.go.kr/hub/` 아래 서비스를 사용한다. 각 이름은 해당 명세로 연결된다. 공통 관할은 경기도교육청 `J10`이다. 서버 환경변수 `NEIS_API_KEY`만 사용한다. 인증키, 전체 요청 URL, 과목·행사 원본과 대표자·개인 연락처는 로그나 커밋에 남기지 않는다. 포털 샘플과 학교 웹페이지 자동 수집을 사용하지 않는다.

| 나이스 공개자료 | 서비스명 | 읽을 때 | 변환과 보관 |
| --- | --- | --- | --- |
| [학교기본정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17020190531110010104913&infSeq=2) | `schoolInfo` | 명부 갱신 | 학교 코드·학교급·설립 구분·설립일·대표전화·연계일 |
| [학교계열정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN13920190311110530306647&infSeq=2) | `schulAflcoinfo` | 명부 갱신 | 고교 계열명 중복 제거 |
| [시간표 강의실](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14120190311112536362172&infSeq=2) | `tiClrminfo` | 명부 갱신 | 고교·특수학교 강의실을 학년도·학기·과정·학년·학과로 묶음 |
| [급식식단정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2) | `mealServiceDietInfo` | 급식 탭 | 식단·열량·영양 정보·원산지 |
| [학사일정](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2) | `SchoolSchedule` | 일정 탭, 동네 공지 갱신 | 행사일·제목·학년·해당 과정. 화면별 수록 범위가 다름 |
| [학급정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15320190408174919197546&infSeq=2) | `classInfo` | 시간표 탭 | 학년도별 학급 현황 |
| [학교학과정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14020190311111456561190&infSeq=2) | `schoolMajorinfo` | 고교 시간표 탭 | 개설 학과 |
| [초등학교 시간표](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15020190408160341416743&infSeq=2) | `elsTimetable` | 시간표 탭 | 주간 날짜·학년·반·교시·과목 |
| [중학교 시간표](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15120190408165334348844&infSeq=2) | `misTimetable` | 시간표 탭 | 중학교 동일 기준 |
| [고등학교 시간표](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18620200826103326268120&infSeq=2) | `hisTimetable` | 시간표 탭 | 고교 과정·계열·학과와 강의실도 구분 |
| [특수학교 시간표](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18520200826093359591792&infSeq=2) | `spsTimetable` | 시간표 탭 | 특수학교 과정과 학년을 구분. 0학년 표시는 과정명 우선 |
| [학원·교습소](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN19220231012134453534385&infSeq=2) | `acaInsTiInfo` | 학원 목록, 명부 갱신 | 개원 상태·실주소·교습 과정·공개 금액·연계일 |

## 학교 식별과 변경 관리

[가져오기](../scripts/import-school-directory.mjs) → [검토본](../src/lib/school-directory.json) → [학교 목록](../src/components/Schools.tsx)과 상세 순으로 연결된다. `asOf`는 명부 조회일, `loaded`는 나이스 연계일, `founded`는 설립일이다. 학교 기본 자료와 시간표에 쓰는 학년도를 구분한다.

1. 학교기본정보를 마지막 페이지까지 읽고 도로명주소 `ORG_RDNMA`의 시군을 대조한다. 2027-01-01 전수 점검에서는 경기도 2,663행의 오산 주소 중 학교 코드가 없는 개교예정 1행을 제외했다. 초등 27·중등 10·고등 10·특수 1개교다. 48개교 모두 대표전화, 고교 10개교의 계열과 고교·특수 11개교의 강의실 자료가 있었다. 학교별 연계일은 2026-04-23~12-20이었다.
2. `SD_SCHUL_CODE`와 학교명을 [허용 목록](../src/lib/school-meals.ts)에, 도로명과 건물번호를 [지도 대표점](../src/lib/map/civic-places.ts)에, 나이스 홈페이지와 식단 도메인을 [공식 링크](../src/lib/map/civic-links.json)에 대조한다. 불일치하면 저장을 중단한다. 개교·이전·통합·폐교 때는 해당 코드와 지도점, 학교급, 바로가기, 공지 수집 범위와 테스트를 함께 확인한다. 학교별 홈페이지의 급식·학사일정 링크는 직접 열어 확인한다.
3. [지도](map-data.md)의 학교 49지점은 학교 50곳을 나타낸다. 오산고등학교와 오산중학교가 청학로 43에서 한 모형을 공유한다. [고정 장소 변환](../src/lib/home-pins.ts)은 모형의 ID와 선택한 학교 명칭을 구분한다. 두 학교를 각각 고정할 수 있고 기존에 저장된 공동 부지 고정도 읽는다.

## 조회 범위, 캐시와 장애 처리

날짜와 월요일의 기준은 서울이다. 아래 캐시 시간은 정상일 때의 상한이다. 서버 캐시는 실행 인스턴스가 바뀌면 비워질 수 있다. 날짜에 의존하는 정상 공용 응답의 CDN 만료는 서울 자정을 넘지 않는다. 값이 비었다는 뜻의 `INFO-200`과 키 거절, 연결 오류, 필수 행 누락을 구분한다. 등록된 자료가 없어도 휴업·휴강·급식 중단으로 추정하지 않는다.

| 서비스와 입력 | 수신 범위 | 서버 / CDN / 브라우저 |
| --- | --- | --- |
| [급식](../src/app/api/school-meals/route.ts) `school`, 선택 `date` | 오늘부터 14일 중 선택. 오늘부터 27일치를 읽어 선택일과 이후 13일 이내 다음 공개 식단을 돌려준다. | 학교·오늘 기준 30분 / 10분 / 선택일별 15분 |
| [학교별 일정](../src/app/api/school-calendar/route.ts) `school` | 오늘부터 60일 뒤까지. 방학 등 기간 일정 포함 | 2시간 / 30분 / 5분 |
| [학급·시간표](../src/app/api/school-classes/route.ts) `school`과 `week=0` 또는 `week=1` | 이번 주 또는 다음 주 월~일. 3월 1일을 걸치면 두 학년도 학급 조회 | 시간표 30분·학급 12시간·학과 24시간 / 완전한 응답만 5분 / 정상 5분·부분 장애 30초 |
| [학원·교습소](../src/app/api/academies/route.ts) 인자 없음 | 오산 소재 전체 개원 기관 | 12시간 / 6시간 / 1시간. 검토본 전환 시 CDN과 브라우저 최대 5분, 원본 처리 중에는 최대 1분. `validUntil` 이후 휴원·교습비 안내는 새 명부를 받을 때까지 보류. [공유 갱신](../src/lib/live/public-directory.ts) 실패 후 원본 재시도는 4시간 뒤, 한국 날짜가 바뀌면 다시 판단 |

- **급식**에서 `DDISH_NM`의 알레르기 번호는 보존한다. 조식·중식·석식 구분, 열량, 영양 정보, 식재료 원산지는 실제 공개분만 표시한다. 학교가 입력한 정보로 개인의 섭취 가능 여부를 판단하지 않는다.
- **개별 학교 일정**은 [일정 변환](../src/lib/school-calendar.ts)에서 교육청·학교 코드·이름, `AA_YMD`와 응답 총건수를 대조한다. 한 번에 1,000행까지 검사하고 잘린 자료는 폐기한다. `EVENT_NM`에서 민감한 문구, 취소·연기, 통상 주말을 제외한다. 자유 서술 내용은 브라우저로 보내지 않는다. 학년별 `Y`만 대상으로 인정한다. 중고교의 `*`는 해당 없는 학년 칸에 쓰인다. 제목·과정·주야·대상 학년이 일치하는 연속일만 합치며 누락된 주말은 메우지 않는다.
- **동네 공지와 달력**은 별도 [순환 갱신](../src/lib/live/local-refresh.ts)으로 동작한다. 오늘부터 30일 뒤까지의 일정을 읽는다. 방문 후 2시간 간격으로 네 학교씩 조회하고, 오전 5시대에 그날 남은 학교를 네 곳씩 점검한다. [소식 변환](../src/lib/live/notice-feed.ts)에서 반복 행사, 방학과 이미 편집한 행사를 걸러낸다. 48시간 사용 기한과 실패 처리 기준은 [동네 공지 문서](local-notices.md)를 따른다. 두 화면의 건수는 같을 필요가 없다.
- **시간표**에서 [읽기 모듈](../src/lib/live/school-classes.ts)은 서비스별 총행수와 페이지 길이를 대조한다. 1,000행씩 최대 10요청·9초 이내다. 페이지 경계에서 일부 행이 겹치면 서로 겹치지 않는 날짜 범위로 다시 나눠 총건수를 검증한다. 예를 들어 오산원일중 1,337행에서 이 현상이 있었다. [변환 모듈](../src/lib/school-classes.ts)은 같은 교시의 과목을 보존하고 완전히 같은 행만 합친다. 강의실과 학급은 번호가 같아도 서로 바꾸지 않는다. 과목명이 비어 있는 교시와 시간표 자체가 비어 있는 경우도 구별한다.
- 학교 키가 없거나 표본 키이면 `source: school-link`로 공식 링크를 안내한다. 잘못된 입력은 400, 전체 장애는 503이다. 시간표 일부 자료가 빠졌을 때는 200이어도 해당 값이 `null`이며 CDN에 저장하지 않는다. 정상 무자료는 빈 배열로 보낸다. 고교 이외의 학과는 적용 대상 밖이다.

## 학원 명부와 위치는 서로 다른 자료다

[명부 읽기와 대조](../src/lib/live/academy-directory.ts) → [공개 필드 변환](../src/lib/academy-records.ts) → [건물 기준점과 장애용 명부](../src/lib/live/academy-directory.json) → [목록과 교습비](../src/components/Academies.tsx) 순으로 점검한다.

**포함 기준**은 `J10`의 `REG_STTUS_NM=개원` 중 `FA_RDNMA`가 경기도 오산시인 등록 기관이다. `ACA_ASNUM`은 앞자리 0을 보존해 중복을 확인한다. 2027-01-01 대조 결과는 다음과 같다.

- 행정 관할 `ADMST_ZONE_NM` 오산시 578행 중 화성 주소가 5행이었다. 화성시 3,577행에서 오산 주소 5행을 추가했다. 두 관할을 합친 뒤 경기도 전체 39,206행에서 같은 기준으로 선별한 결과와 내용까지 일치했다. 단순 건수만 비교하면 이 차이를 놓친다.
- 총 578곳 중 학원 412곳, 교습소 166곳이다. 기관 전화는 031·070 형식 185곳, 공개 교습비는 98곳 726개 과정이다. `THCC_OTHBC_YN=Y`이면서 `PSNBY_THCC_CNTNT`에 양수 금액이 있는 과정만 표시한다. 과목명의 쉼표를 항목 구분자로 쓰지 않는다. 금액 단위는 원이며 수강 기간이나 무료 여부를 추정하지 않는다.
- 휴원은 시작일과 종료일이 유효하고 조회일을 포함할 때만 표시한다. `LOAD_DTM`은 원 제공기관이 자료를 연계한 날짜로, 2023-10-18~2026-12-27에 분포한다. 금액의 마지막 변경일이나 영업 여부를 보증하지 않는다. 휴대전화, 대표자, 주거동·호수가 식별되는 상세 정보는 제외한다.

**위치 대조**는 [가져오기 스크립트](../scripts/import-academies.mjs)에서 도로명과 건물 본번·부번으로 한다. 오산 경위도 범위 밖, 좌표 누락, 동일 도로명·건물번호 내 100m를 넘는 충돌을 배제한다. 새 주소에 근거가 없으면 목록에 주소만 표시한다. 지점 수는 235개, 연결된 기관은 건물 479곳·단지 99곳이다.

| `source` | 입력 기준과 좌표 | 2027-01-01 지점 수 |
| --- | --- | ---: |
| `gg` | [경기 학원·교습소](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=POQF9EVK5RB8XOPTEH3D21077469&infSeq=1) `TninsttInstutM`. 2026-02-22 기준의 정제 도로명과 WGS84 | 162 |
| `address` | [건물 주소록](../src/lib/home-addresses.json). 상가 2026-09-30, 승강기 2025-12-12 자료. 지번에서 행정구역 명칭을 보충할 때는 법정동을 쓴다. | 40 |
| `complex` | [오산 공동주택](https://www.data.go.kr/data/3082160/fileData.do) 2026-06-11 및 2026-11 건축물대장을 [단지 자료](../data/apt_profiles.json)에 대조. 도로명 일치 단지가 하나일 때 단지 대표점을 우선한다. | 30 |
| `currency` | [경기 지역화폐 가맹점 주소](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=3NPA52LBMO36CQEQ1GMY28894927&infSeq=1) `RegionMnyFacltStus` 2025-10-22 기준. 남부대로 486-19, 현충로72번길 39의 건물 위치만 확인 | 2 |
| `sports` | [경기 체육도장 주소](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=M9L8CJ5197ZGJ7G86014712182&infSeq=1) `PhysicalTraining` 2026-12-24 기준. 고을1길 20 건물 위치만 확인 | 1 |

날짜는 자료 기준일과 조회일을 구분했다. 보조 주소 일치는 해당 기관의 지역화폐 가맹 또는 업종을 뜻하지 않는다. `currency`와 `sports` 3지점은 스크립트의 `verified`에 대조한 좌표로 보관하므로 갱신 시 원문의 정제주소와 좌표를 다시 확인한다.

**장애 시** 두 관할 중 한쪽이라도 불완전하거나 전체가 검토본의 80% 미만이면 날짜를 명시한 검토본으로 전환한다. `stale` 값을 확인한다. 다음 날부터 휴원 표시를 빼고, 14일을 넘기면 교습비도 뺀다. 미래 날짜 또는 90일을 넘긴 검토본은 사용하지 않고 503으로 응답한다. 신규 기관의 주소가 새 건물이면 다음 명부 갱신 전까지 대표 위치가 없을 수 있다.

## 갱신과 재검증

학기·학년도 전환이나 학교 변경, 기관의 이전·폐원, 주소 원천 교체 시 대조한다. 강의실은 해당 학년도에만 표시한다. 검토본을 최신 상태로 유지하려면 학원 자료의 14일 교습비 제한 전에 다시 확인하는 것이 좋다. 아래 명령은 작업자용이며 일반 빌드나 방문자 요청은 전수 검사를 실행하지 않는다.

1. 서버에 설정된 `NEIS_API_KEY`를 사용한다. 학원 좌표 대조에는 `GG_OPENAPI_KEY`도 필요하다. 환경 파일을 저장소에 추가하거나 키를 명령줄에 쓰지 않는다.
2. 아래에서 `--write`가 없는 명령으로 먼저 점검한다. 학원 `--province`는 2027-01-01 기준 시군 요청 5회에 도 전체 40회를 추가한다. 한도를 확인한 뒤 실행한다. 두 집합의 내용이 다르면 새 관할, 변경·누락·중복 행과 기준일을 조사한다.
3. 정상 결과를 검토하고 같은 명령에 `--write`를 추가해 저장한다. 지도 좌표, 전화, 방학·학기 정보, 과정과 주소 노출 범위를 변경 전후로 대조한다.

```sh
node --experimental-strip-types scripts/import-school-directory.mjs
node --experimental-strip-types scripts/import-academies.mjs --province
git diff --stat
npm run sources:update
npm run check:sources
npm run test:unit
npm run build
```

4. [등록부](source-catalog.json)와 [사용자 출처 화면](../src/app/sources/page.tsx)을 검토한다. [급식 검사](../scripts/check-school-meals.mjs)는 공동 부지 고정·학교 전환을, [종합 화면 검사](../scripts/check-education.mjs)는 320·390·1280px에서 일정 장애 복구·시간표·고정·목록 복귀·대학·교습비를 확인한다. 실제 자료와 경계 조건을 재현하는 모의 응답을 구분한다.
5. 정식 키가 설정된 대상에서 [읽기 전용 API 검사](../scripts/check-education-api.mjs)를 실행한다. 기본값은 학교급별 1곳씩이다. `--all`은 48개교 × 4개 조회와 학원 1조회이며, 상류 API 요청 수는 캐시·페이지·학년도에 따라 달라진다.

```sh
node scripts/check-education-api.mjs https://osan-twin.vercel.app
node scripts/check-education-api.mjs https://osan-twin.vercel.app --all
node scripts/check-education.mjs https://osan-twin.vercel.app --require-api
node scripts/check-education.mjs https://osan-twin.vercel.app --require-api --webkit
```

2027-01-01 검증 시 선택일 또는 다음 공개 메뉴가 나온 학교 28곳, 정상 무자료 20곳이었다. 학사일정은 48곳 모두 표시했다. 2026-12-28~2027-01-03 주간 시간표는 48곳, 2027-01-04~10은 46곳에 행이 있었다. 다음 주 46곳 중 18곳은 교시만 있고 과목명이 없었다. 시간표의 ‘신정’·‘토요휴업일’ 같은 일정명은 하루에 한 번만 구분하고 같은 날의 실제 과목은 보존한다. 숫자는 당시 관측값이며 고정 기대값으로 쓰지 않는다.

### 학원 저장본과 학사일정 갱신

화면 요청과 오전 5시대 [정기 점검](production.md#daily-refresh)은 [동일한 학원 조회](../src/lib/live/academy-feed.ts)를 사용한다. 학원 명부 12시간, 실패 시 4시간의 전역 대기 시간을 적용한다. 한국 자정에 유효기간을 다시 평가한다. 전날의 휴원 정보와 14일을 넘긴 교습비는 검토본에서 제외한다. 마지막 완전본의 성공 시각은 진단용으로 남긴다. 달력의 학사일정은 당일 48곳 모두 정상 응답을 받아야 일일 점검에 성공한다. 개별 학교의 60일 일정은 이 집계에서 제외한다.
