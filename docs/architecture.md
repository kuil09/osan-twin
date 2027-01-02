# 오산 트윈 인수인계

오산 시민이 지도를 보면서 교통, 학교, 생활 서비스와 일정을 판단하도록 돕는 독립 서비스다. 이 문서는 소스 코드에서 데이터가 바뀌는 지점을 찾고 검증하는 순서를 설명한다. 개별 파일과 처리 코드의 최신 연결은 [데이터와 API 찾아보기](data-sources.md)를 이용한다.

## 공공데이터를 추가하기 전

[공공데이터포털 검토 기록](public-data-audit.md)에서 원문, 적용 근거, 기존 기능 중복, 지역별 행과 승인 조건을 먼저 살핀다. 전국 자료의 대조표와 재현 코드는 운영 배포물에 포함하지 않는다. 기록 시점의 집계와 실제 운영 시점의 자료는 분리해서 검증한다.

## 어디부터 읽을까

| 바꾸려는 부분 | 먼저 볼 곳 | 가장 먼저 대조할 것 |
|---|---|---|
| 지도·우리집·시설 위치, 중복 모형, 점포, 영업시간 | [지도와 위치 자료](map-data.md) | 좌표 순서, 건물과 시설 ID의 대응, 표시 범위, 선택·고정 동작 |
| 버스·열차·CCTV, 교통·공사, 날씨·수위 | [교통·환경 자료](transport-data.md), [중계기](../relay/README.md) | 공급기관, 관측 시각, 원본 ID, 중계의 호출 한도와 만료 조건 |
| 일정·공지, 시정·의정, 일자리·혜택, 대여·상점·배출 | [시민 생활 자료](community-data.md) | 게시일, 실제 방문일·접수 시각, 기관 링크와 편집본의 범위 |
| 학교·급식·교습 정보 | [교육 자료](education-data.md) | J10, 학교 코드와 주소, 공동 부지, 한국 날짜와 학년도, 실제 공개 필드 |
| 시설 출처와 기준일, 오산시 파일별 행 수 | [기본 지도 시설](data-sources.md#facility-origins), [공개 자료](data-sources.md#osan-files) | 공개일·행 기준일·위치 시점의 차이, 원본 대조 경로 |
| 도시 통계·시나리오 | [입력과 가정](#city-data) | 집계 기준월, 통계의 범위, 실시간 관측과 가정의 구분 |
| 공개 범위·외부 제공 조건 | [라이선스 점검](license-audit.md), [개인정보와 통계](usage-privacy.md), [앱 출처 화면](../src/app/sources/page.tsx) | 주소·전화가 공개 대상인지, 재표시 조건과 귀속 문구가 응답에도 붙는지 |
| DB·배포·복구 | [운영 절차](production.md), [제보와 검토](../src/features/community/README.md) | 앱과 Worker 배포 대상, DB 권한과 이력, 마지막 정상 버전 |

## 실행 구조

```mermaid
flowchart TD
  Visitor["브라우저 · 지도와 상세 화면"] -->|같은 출처 요청| App["Next.js App Router · Vercel"]
  Visitor -->|집·고정 장소·동의 설정| Local["기기 저장소"]
  App --> Files["data/ · src/lib/의 검토본과 가공 자료"]
  App -->|학교·채용·혜택 등| Official["기관별 공식 API와 공개 피드"]
  App -->|허용한 경로| Relay["Cloudflare Worker · 교통과 관측 중계"]
  Relay --> Budgets["Durable Objects · 공유 캐시와 한도"]
  Relay --> Official
  App -->|갱신 상태·동의 집계| SQL["PostgreSQL · 운영 Neon / 로컬 PGlite"]
  Source["배포 파일 · 원문 대조 · 공식 API"] --> Prepare["scripts/ 및 편집 기록"]
  Prepare --> Files
  Files --> Audit["출처 검사 · 검증 · 빌드"]
```

- **진입과 이동**은 [홈](../src/app/page.tsx)에서 [HomeApp](../src/components/HomeApp.tsx)으로 이어진다. 패널 상태, 해시 직접 진입과 이전 화면 복원은 [usePanelStack](../src/components/usePanelStack.ts)과 함께 읽는다. 고정 링크를 바꿀 때는 집을 등록하기 전과 등록한 후를 모두 확인한다. `/search`는 홈으로 이동한다. 주소 입력은 집을 정할 때 사용한다.
- **지도**는 [CityMap](../src/components/CityMap.tsx)과 [지도 모듈](../src/lib/map/)에서 그린다. 파일이 있다고 첫 화면에 모두 전송되는 것은 아니다. [초기 레이어](../src/lib/map/initial-files.ts), 가공된 지도용 응답과 순차 생성 경로를 구분한다. 세부 화면은 가능하면 열릴 때 읽는다.
- **모바일 이동**은 [우리집](../src/components/HomeApp.tsx)에서 결정한다. 처음 방문하면 집 등록 아래에 위치 없이도 쓸 수 있는 다섯 메뉴를 둔다. 등록 뒤에는 생활편의, 일정·공지, 일자리·지원, 공사·개발, 시정·의정의 다섯 탭을 쓴다. 도로 상황과 CCTV는 지도에서 같은 화면으로 연다. 집에 초점을 맞추고 상세를 닫았을 때만 요약을 보인다. 아침 버스 예측은 해당 요약이나 정류장 상세가 보일 때만 요청한다. 뒤로 가기는 [화면 이력](../src/components/usePanelStack.ts)의 `data-entry`로 목록의 선택 위치와 초점을 되돌린다. 닫기는 지도로 돌아간다. 작은 화면은 [카메라](../src/lib/map/camera.ts)가 요약과 교통 버튼에 가리지 않는 공간으로 집을 투영한다. 등록 중에는 지도의 정중앙이 기준이다. 두 화면 모두 교통 범례가 나타나거나 사라질 때 버튼의 실제 크기를 다시 재서 시설명과 시간을 한꺼번에 가림 처리한다.
- **주변 데이터**는 [우리집 범위](../src/lib/home-range.ts)의 기본 900m, 가게 2km와 패널별 범위를 확인한다. 집 좌표로 조회할 때 브라우저는 URL에 주소를 넣지 않고 [nearby](../src/app/api/nearby/route.ts)와 [neighborhood](../src/app/api/neighborhood/route.ts)에 POST 본문으로 전달한다. 서버는 범위와 형식을 검사한다. 집별 응답을 공개 CDN에 캐시하지 않는다. 공개 정류장 ID나 학교 코드는 집 좌표와 분리한다.
- **실시간과 보관본**은 [API 경로](../src/app/api/)에서 [실시간 모듈](../src/lib/live/)과 [편집 데이터](../src/lib/local-data.ts)를 결합한다. 저장소의 갱신 시각과 서비스의 조회 시각은 다르다. `/api/data/[file]`은 [허용 이름과 필드](../src/lib/data.ts)만 전달하며, `events.json`은 편집 필터를 통과한 공개 응답으로 다시 구성한다. `public/` 파일은 URL로 바로 읽힌다. 여기에는 키나 가공 전 자료를 두지 않는다.
- **공개 도구**는 [llms.txt](../public/llms.txt), [WebMCP 안내](../public/webmcp.md), [공개 기능 구현](../src/lib/public-tools.ts)을 함께 본다. 정류장·운행표·오산역, 시설·달력, 소통·CCTV, 오색전·채용을 조회할 수 있다. 검색어는 브라우저에서만 사용한다. [공개 안내 검사](../scripts/check-public-tools.test.mjs)는 모든 링크, 도구 이름과 입력 예, 시간 경계와 반환 필드를 빌드 전에 대조한다. 배포 뒤 `node scripts/check-webmcp.mjs https://osan-twin.vercel.app`로 두 파일 본문과 Chrome 등록, 초안 인터페이스 모의 등록, 미지원 상태를 확인한다. 신규 데이터는 허용 목록과 실제 호출 입력을 함께 검토한다.
- **DB**는 [연결 코드](../src/lib/db.ts)의 제한된 연결 풀과 [순서가 있는 SQL](../migrations/)을 쓴다. `001`은 제보와 검토, `002`는 일정 갱신, `003`은 도로 관측, `004`는 기본 통계, `005`는 방문·활용 통계다. [사용량과 운영 보고서](usage-privacy.md)에서 동의 범위, 날짜, 전환 분모와 제한을 확인한다. 운영 권한은 기능별로 제한된다. API에서 DB가 비었다는 사실만으로 시민에게 ‘해당 없음’을 확정하지 않는다.

## 자료가 갱신되는 방식

| 방식 | 예시 | 바뀌는 시점과 실패 처리 |
|---|---|---|
| 가공 파일 | 지도, 공동주택, 정류장, 지역화폐 | 원본을 내려받고 정제한 뒤 검토된 결과물을 커밋해 배포한다. 저장본의 기준일이 유지되며 다음 빌드 시각으로 바뀌지 않는다. |
| 편집 자료 | 공사, 휴무 예외, 기관 공지, 시의회 기록 | 원문·정정·기간·대상을 직접 확인한다. 공식 API나 공개 피드로 갱신 가능한 필드만 자동 처리한다. 과거 보관본과 수동 검토가 필요한 목록은 [시청 조사](osan-portal-inventory.md)에 표시한다. |
| 요청 시 조회 | 잡아바, 학교별 급식·일정·시간표, 학원 명부, 정부24 | 정해진 기관과 공개 필드만 사용한다. 한도를 계산할 때 페이지 수와 API 종류를 각각 센다. 고정 입력으로 묶고 화면 선택은 가능한 한 기기에서 처리한다. 저장본으로 전환하거나 기관 링크를 남긴다. |
| 일일 점검과 요청 후 갱신 | 학교 학사일정 요약 | [local-refresh](../src/lib/live/local-refresh.ts)가 방문 요청과 한국 오전 5시대 작업에 같은 12회분을 배정한다. 방문 시 2시간마다 4개교, 정기 점검은 남은 학교를 4개교씩 조회한다. [48시간 사용 기한과 실패 기록](local-notices.md)을 구분한다. |
| 중계·관측 | 버스, ITS, 기상·하천 | [Worker 진입점](../relay/src/index.ts)에서 경로·인자·승인·할당량을 제한한다. 화면에서 허용 시각을 넘긴 관측은 재표시하지 않는다. 앱을 배포해도 중계기 설정과 배포본은 유지된다. |

### 시각과 캐시를 읽는 법

1. **일자**는 [service-day](../src/lib/service-day.ts)의 한국 시각을 따른다. `checked_at`, `asOf` 등은 자료별 대조일이다. `generated_at`은 생성일이고 `fetchedAt`은 조회 시각이다. 교통은 관측이 오래됐는지 개별로 판단한다. 학사일정과 수업의 학년도는 달력 연도와 다를 수 있다.
2. [브라우저 캐시](../src/lib/live/client-cache.ts)는 동일 URL의 대기 요청을 합치고 성공 결과를 지정된 시간만큼 재사용한다. 실패 항목은 제거한다. 화면이 숨겨지면 갱신을 중지하는 경로가 있다. 고정된 TTL 하나를 모든 화면에 적용하지 않는다.
3. [인스턴스 캐시](../src/lib/live/cache.ts)는 키별 처리 중인 Promise를 공유한다. 최근 실패에는 10초 재시도 제한을 걸며 새 인스턴스·리전·배포 사이에는 공유되지 않는다. DB와 Worker 저장소는 별도의 공유 수단이다.
4. 응답의 `Cache-Control`, `CDN-Cache-Control`과 `s-maxage`, DB에 남긴 원자료의 만료 시각을 함께 확인한다. 다음 일정 경계·자정·남은 관측 기한 전까지만 캐시할 수 있는 응답은 캐시를 새로 채울 때도 그 시각을 넘지 않게 한다.
5. **부분 응답**은 자료별로 구분한다. 예를 들어 `/api/jobs`의 `partial`과 `jobaba.mode`, `/api/benefits`의 `checkedAt`과 건수, 학교 응답의 `source`와 시간표·학급별 누락, 학원 명부의 `stale`를 확인한다. HTTP 200만으로 실시간 연결을 판정할 수 없다. 정상 빈 목록, 자료 부재, 권한 거절, 기간 만료와 연결 실패를 각각 시험한다.

<a id="city-data"></a>

### 도시 통계와 시나리오

[도시 개황](../src/app/overview/page.tsx)은 `readDataJson("city_stats.json")`으로 저장본을 읽는다. [시나리오](../src/app/scenarios/page.tsx)는 같은 파일의 `highway_traffic_2025`와 아래 시나리오 세 가지를 병렬로 읽어 [ScenarioView](../src/components/ScenarioView.tsx)에 넘긴다. 입력이 없다고 임의로 보간하거나 원격 자료를 받아 채우는 경로는 없다.

| 자료 | 근거와 변환 | 교체할 때 대조할 항목 |
|---|---|---|
| [도시 통계](../data/city_stats.json) | [행정안전부 주민등록 인구통계](https://jumin.mois.go.kr/)의 월별 인구, [오산시](https://www.osan.go.kr/portal/contents.do?mId=0502010000)와 각 `city_overview` 원문, `budget_2026`의 금액과 단위, 월 기온·강수량, 도로교통공단 연간 합계와 사고다발지점을 구분한다. | 인구 그래프는 ‘오산시 전체’ 키를 쓴다. 분동 전후 동을 합산해 중복을 만들지 않는다. 도시 통계에 섞인 실거래 집계, 출처 URL이 없는 행, 과거 날씨는 각각 근거와 재게시 조건을 재검토한다. |
| [세교3](../data/scenario_segyo3.json) | [국토교통부 고시 제2025-951호](https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=626159)와 [공급 발표](https://www.korea.kr/news/policyNewsView.do?newsId=148957377)를 `official_designation`에, 2026년 11월 인구·세대·연령 비율을 `observed_osan_baseline_2026_11`에 둔다. 세대당 인구와 연령대 보간 가정을 `assumptions`에 남긴다. | 시나리오별 가구 수·인구·학생 수와 공식 수치를 분리한다. `boundary_status=official_maps_only`이면 고시 도면만 연결한다. 좌표 없는 경계는 지도에 그리지 않는다. |
| [교통](../data/scenario_traffic.json) | 2026년 12월 30일 도로망과 환승 거점, [오산시 주정차 단속](https://www.data.go.kr/data/15125239/fileData.do)의 2025년 기록을 구간·시간별로 집계한다. [한국도로공사 교통량 조사](https://www.data.go.kr/data/15062243/fileData.do)는 도시 통계에서 구간·방향 단위로 읽는다. | `is_calibrated_volume_model=false`를 유지한다. 파일의 키 미등록 문구는 생성 당시 상황이다. 지도 혼잡 표시는 [실시간 중계와 만료 정책](transport-data.md)을 따른다. |
| [침수 참고](../data/scenario_flood.json) | Copernicus DEM과 OSM 수계에서 하천 대비 상대고도·수평거리·경사를 계산한 60m 분석 격자다. 분류식은 `method`에 있다. | `cells_lat_lon_lvl_elev_hand`의 위도·경도 순서, 동별 합계와 `is_official_flood_map=false`를 검사한다. [서쪽 지도 확장](sema-map.md)으로 분석 범위가 자동 확장되지 않는다. |

초기 자료를 전부 재생성하는 수집기는 저장소에 없다. 원문·입력 기간·단위가 확인되는 행만 갱신하고 집계와 가정이 함께 바뀌면 이 표와 테스트도 바꾼다. 휴일이 적용되는 서비스는 [공휴일과 운행일](transport-data.md#오산역-전철일반열차환승)을 따른다.

## 실행 환경과 권한

아래는 코드가 참조하는 이름과 용도다. 현재 설정값이나 발급 상태를 덤프하지 않는다. 설정값 변경은 해당 서버에만 적용한다. 일반 로컬 실행과 단위 검사는 운영 계정 없이 가능하다.

| 범위 | 이름 | 용도와 확인 경로 |
|---|---|---|
| 웹 배포 준비 | `PATH` | [임시 폴더에서 복원 검사](production.md#prepare-release)를 실행할 때 설치한 도구를 찾는다. 애플리케이션 인증 설정이 아니다. |
| 런타임 | `NODE_ENV`, `VERCEL_ENV`, `VERCEL` | 개발·운영 및 호스트별 기본값. 개발 전용 검토 기능을 인터넷에 공개하지 않는다. |
| DB | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `OSAN_DB_VERIFY_ONLY` | 앱은 풀링 연결을 쓴다. 개발 미설정 시 PGlite, 운영 빌드에 원격 DB가 없으면 마이그레이션 생략. 소유자 직접 연결은 별도 배포 절차용이다. 운영 앱은 검증 모드 1을 유지한다. |
| 제보·통계 | `OSAN_ENABLE_COMMUNITY`, `OSAN_REVIEW_TOKEN` | [권한 조건](../src/lib/community-mode.ts)을 모두 만족해야 원격 제보가 열린다. [사용 집계](../src/app/api/usage/route.ts)는 별도 동의와 고정된 이벤트 어휘만 허용한다. |
| 길찾기 | `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY` | [카카오내비](sharing.md) 전용 브라우저 공개 키다. 운영 도메인만 등록하고 Production 빌드에 넣는다. 미설정 시 앱 실행 버튼만 생략한다. |
| 일일 점검 | `CRON_SECRET` | 운영 배포에서만 사용하는 32바이트 난수의 소문자 16진수 표현이다. [갱신 절차](production.md#daily-refresh)는 조회 키와 분리한다. |
| 통계 조회 | `OSAN_USAGE_REPORT_SHA256` | 운영에만 등록하는 읽기 키 검증값이다. 미설정·인증 실패·미리보기에서 조회는 404로 닫힌다. 비공개 [집계 보고서](usage-privacy.md#report)는 사이트 초기 파일에 포함되지 않는다. |
| 광고 | `NEXT_PUBLIC_OSAN_AD_HOSTING`, `NEXT_PUBLIC_OSAN_AD_RELEASE`, `NEXT_PUBLIC_OSAN_AD_WEATHER` | 브라우저에 공개되는 검토 설정이다. [광고 조건](../src/components/ReviewedAdSlot.tsx)과 동의가 충족되기 전에는 광고를 요청하지 않는다. |
| 서버 간 인증 | `OSAN_RELAY_TOKEN` | Vercel Production과 Worker 양쪽의 비밀 설정에만 둔다. [18개 인증 경로](../relay/README.md)에서 인증을 먼저 확인한다. `/health`는 공개한다. [방화벽과 호출 한도](traffic-budget.md)를 함께 점검한다. |
| 공공 중계 | `DATA_PROXY_BASE`, `OSAN_LIVE_BUSES`, `OSAN_DISABLE_LIVE_BUSES` | 주소의 미설정과 명시적인 빈 문자열은 다르다. [proxy.ts](../src/lib/live/proxy.ts)와 [its.ts](../src/lib/live/its.ts)의 운영 호스트 예외를 확인한다. 실시간 버스는 disable 1 또는 live 0으로 끌 수 있다. |
| 교통·통합키 | `DATA_GO_KR_KEY`, `GBIS_API_KEY`, `ITS_API_KEY`, `ITS_CCTV_API_KEY`, `ITS_CCTV_APPROVED_AT` | 운영 앱은 교통·기상·대기·수위·의료 원본으로 직결하지 않는다. 중계가 없으면 실시간 조회를 중단한다. CCTV는 서비스 승인과 관측 지점 매칭이 필요하다. 중계 승인을 확인할 때는 [Worker 설명](../relay/README.md)을 따른다. |
| 기상·수위·대기 | `KMA_APIHUB_KEY`, `KMA_AUTHKEY`, `AIRKOREA_API_KEY`, `HRFCO_API_KEY` | [직결 키 선택](../src/lib/live/keys.ts)과 Worker의 설정을 따로 확인한다. 관측 누락을 수위 0이나 맑음으로 치환하지 않는다. |
| 안전 | `OSAN_SAFETY_RELAY_ENABLED`, `SAFEKOREA_ENABLED`, `SAFEKOREA_API_KEY`, `SAFEKOREA_APPROVED_DAILY`, `SAFEKOREA_COST`, `SAFEKOREA_DAILY_CAP`, `SAFEKOREA_CACHE` | 앱과 중계기의 승인·비용 조건이 따로 있다. 현재 승인 및 전용 Durable Object 배치 전으로 공식 조회 링크를 안내한다. |
| 교통 월별 한도 | `ITS_TRAFFIC_MONTHLY_LIMIT`, `ITS_EVENTS_MONTHLY_LIMIT` | Worker의 선택적 서비스별 상한이다. 미설정·형식 오류 시 월 900회, 0이면 새 호출을 멈춘다. 해당 서비스의 실제 승인량과 다른 소비자를 확인하고 설정한다. |
| 공유 관측 캐시 | `PUBLIC_READINGS_CACHE` | 기상·대기·의료 디렉터리를 원본별로 저장한다. 바인딩·저장 실패 시 중계에서 503을 반환하고 원본을 직접 호출하지 않는다. |
| Worker 바인딩 | `CAMERA_CACHE`, `GBIS_CACHE`, `HRFCO_CACHE`, `ITS_CACHE`, `PUBLIC_READINGS_CACHE`, `TAGO_CACHE`, `RATE_LIMITER` | [wrangler.jsonc](../relay/wrangler.jsonc)의 클래스·마이그레이션·호출 제한 설정을 해당 코드와 대조한다. |
| 교육·일자리·혜택·오색전 | `NEIS_API_KEY`, `GG_OPENAPI_KEY`, `ODCLOUD_SERVICE_KEY` | 서버에서만 사용한다. [오색전 가맹점](community-data.md#오색전-사용처-조회)은 공개 필드만 날짜별로 공유한다. 나이스와 경기 포털은 정식 키로 API 요청을 만들고 정부24는 인증 헤더를 쓴다. 키가 없으면 학교 링크·편집 자료·검토한 저장본 범위로 제한한다. |
| 공공대여 | `ESHARE_API_KEY`, `ESHARE_LIST_API_KEY`, `ESHARE_DETAIL_API_KEY` | 동기화 도구에만 사용한다. [공유누리 승인 확인 이슈](https://github.com/kuil09/osan-twin/issues/169)에서 목록과 상세 서비스의 승인 여부를 각각 관리한다. |
| 영상 | `YOUTUBE_DATA_API_KEY` | 공식 임베드 사전 확인에 사용한다. 없으면 임베드 허용을 임의로 가정하지 않는다. |

[설정 참조 위치](data-sources.md#실행-설정의-참조-위치)는 소스에서 추출한다. 플랫폼 자체 변수, 성능 실험용 옵션과 테스트 전용 샘플은 제외될 수 있다. 원문 URL에 키를 넣어 로그나 동작 기록에 남기지 않는다. 실제 인증이 필요한 교차검증은 출력 필드를 제한해 서버에서 수행한다.

## 저장소가 검사하는 범위

- [검사 코드](../scripts/check-sources.mjs)는 네트워크나 비밀값에 접근하지 않는다. `data/` 전체와 `src/`의 자료·이미지·모형, `public/`에 배포하는 정적 자료는 등록부의 `files`에 한 번씩만 속해야 한다. `llms.txt`와 `webmcp.md`는 `system` 묶음의 `code`에서 다룬다. 오색시장 WebP와 고지문도 내용이 바뀌면 검사가 감지한다.
- 공개 API는 `routes`에서 하나의 묶음과 연결한다. `src/`의 실행 코드와 화면, 데이터 준비 스크립트, Worker 코드와 SQL 마이그레이션은 `code` 또는 `views`에 등록한다. 선언 파일, 스타일시트와 벤치마크는 자동 검출 대상에서 제외한다. 관련 검사는 `tests`에 적는다. 가공 코드·화면·API·등록한 검사 코드가 바뀌면 생성 문서의 ‘처리 이력’ 값이 달라진다.
- 환경 변수 접근자와 Worker 바인딩·별칭에서 설정 이름을 추출해 이 문서와 대조한다. 예를 들어 `SAFEKOREA_CACHE`가 검사에 나온다는 사실만으로 해당 서비스가 활성화된 것은 아니다. 사용 여부는 배포 대상에서 확인한다.
- [시설 원본 검사](map-data.md#facility-validation)는 명칭·주소의 유일성, 2차 대조 기록과 좌표·기준일 결합을 확인한다. 기관 파일을 다시 받았을 때는 별도로 `--verify`를 실행한다.
- [자동 생성 문서](data-sources.md), `AGENTS.md`, 두 README와 `docs/`·`src/`·`public/`의 Markdown에서 저장소 상대 링크와 대상 제목을 확인한다. 외부 URL, 자료 최신성, 이용 조건, 좌표의 정확도, 운영 응답과 신청 승인은 원문·API에서 별도로 대조해야 한다.
- 원래 20개 입력의 구성·생성 시각·시군과 좌표계는 [지도 문서](map-data.md)와 검사 코드에 별도로 남긴다. `--refresh-manifest`로 계산해도 원래 명단에서 빠진 파일이나 시점 변경은 통과하지 않는다.

## 변경 한 건을 끝내는 순서

1. **현재 상태**를 확인한다. 작업 중인 다른 변경을 분리하고 [출처 등록부](source-catalog.json)의 ID, 원문과 상세 문서를 찾는다. 운영 자료의 시각, 파일의 단위·근거 필드, API 응답의 의미와 노출 화면을 맞춰 본다.
2. **원자료를 검증**한다. 공식 API 또는 공개 배포본의 서비스 ID, 페이지 총수, 오산 주소·코드, 날짜, 중복, 지역 경계와 이용 조건을 확인한다. 표본 키 응답으로 전체 목록을 덮어쓰지 않는다. 새 URL은 기관 도메인과 실제 연결 대상을 대조한다. 사람의 판단이 들어가는 예외는 사유와 확인일을 기록한다.
3. **구성과 문서를 같이 수정**한다. 파일을 추가할 때는 해당 묶음의 `files`, API는 `routes`, 가공·저장·중계기는 `code`, 화면과 조작 경로는 `views`, 검증은 `tests`에 등록한다. 새 환경 설정은 이 문서에도 적는다. 설명·캐시·만료·서비스 범위가 달라지면 관련 상세 문서, 사용자 출처, 링크와 테스트도 갱신한다.
4. **생성하고 다시 비교**한다. `npm run sources:update`는 파일의 집계·지문·API 메서드·환경 참조 목록을 다시 만든다. 원자료 재조회와 새로운 검토 날짜 부여는 하지 않는다. 초기 `manifest` 대상의 바이트가 바뀌었다면 해당 변화를 먼저 검토하고 `npm run sources:update -- --refresh-manifest`를 실행한다. 원래의 패키지 생성일은 보존한다.
5. **차이를 읽고 검사**한다. 아래 명령은 저장소 루트에서 실행한다. 관련 입력의 실패·빈 목록·한도·위치·날짜 경계까지 검증한다. 한 번도 실행하지 않은 브라우저 검사를 통과로 기록하지 않는다.

```bash
npm ci
npm run check:sources
npm run check:facilities
npm run test:unit
npm run build
git diff --check
git diff -- docs/data-sources.md docs/source-catalog.json data/manifest.json
```

[출처 검사](../scripts/check-sources.mjs)는 `prebuild`에서도 실행한다. 자료 누락·중복, 끊긴 경로, 미등록된 API와 `src/lib`의 로직, 생성기·SQL·중계기, 문서에 없는 환경 설정, 달라진 저장본·API·등록된 화면 구현과 목록 불일치에서 빌드를 중단한다. 링크 검증은 저장소 상대 경로를 대상으로 한다. 외부 기관의 화면 변경, 데이터 정확성, 요금·재표시 조건 및 수동 서술까지 자동으로 보증하지 않는다. 네트워크에 의존하지 않으므로 공급기관 장애 중에도 검토한 버전을 복구할 수 있다.

<a id="verify-external"></a>

## 원본과 배포 결과를 대조하는 법

네트워크 검사는 빌드와 분리한다. 변경 전후에는 **같은 Git 버전에서 무엇을 검증했는지** 기록한다. 조회 실패, 승인 대기, 게시된 자료 없음, 저장본 응답은 구별한다. 운영에는 승인된 버전만 배포한다.

| 단계 | 실행 시점 | 확인하는 것 |
|---|---|---|
| `npm run check:sources` | 작업 시작·수정 후·빌드 | 등록부와 실제 경로, 파일 명세, 처리 코드, 시설 출처와 가공 결과가 일치하는지 검사한다. |
| `npm run check:sources:portal` | 오산시 생활정보를 변경할 때와 배포 전 | [포털 대조기](../scripts/check-portal-releases.mjs)가 등록된 각 ID의 공식 Schema.org JSON을 한 번씩 요청한다. 2027-01-01에는 32종이다. 무료 여부·이용허락범위·주소·제공기관·수정일·게시일·배포본명과 공개 열 순서를 대조한다. 담당자나 응답 전문은 저장하지 않는다. |
| [공식 CSV 재현](community-data.md#verify-files) | 원본, 표시 행, 열 변환, 예외 규칙이 달라지면 | 원본 바이트와 공개 행을 각각 대조한다. 저장한 요금·전화·주소의 실제 값은 위 메타데이터 검사만으로 검증할 수 없다. |
| `npm run check:sources:site -- --local 3000` | 별도로 실행한 로컬 운영 빌드 | [검사기](../scripts/check-source-site.mjs)가 현재 코드로 공개 응답을 생성해 서버와 비교한다. 이 명령으로 서버가 시작되지는 않는다. |
| `npm run check:sources:site` | 배포가 준비되고 운영 별칭이 전환된 직후 | `https://osan-twin.vercel.app`에 동일한 GET 검사를 수행한다. 18개 다운로드 파일에서 지도용·일반·압축을 포함한 25개 응답, 생활정보 전체와 분할 경로 10개를 비교한다. 건수는 허용 목록과 분류에서 계산한다. |

- **포털 변경**이 나오면 [자료 ID별 링크](data-sources.md#osan-files)로 열어 원본 버전, 기준일, 이용 조건, 열을 확인한다. `npm run check:sources:portal -- --candidate /외부경로/후보.json`은 32개를 모두 읽었을 때만 새 파일에 비교 후보를 쓴다. 변경을 감지하면 종료 코드는 여전히 실패다. [기존 기록](osan-releases.json)과 차이를 검토하고 해당 원자료와 표를 함께 갱신한다. 조회일만 바꿔 통과시키지 않는다. 포털이 열 목록을 제공하지 않는 과거 파일은 CSV 헤더로 확인한다.
- **배포 차이**가 나면 대상 커밋과 별칭, 원본과 필터 적용 순서, 콘텐츠 형식, 캐시를 차례로 확인한다. gzip은 압축을 풀고 공개 JSON 바이트를 SHA-256으로 비교한다. `_license`, 편집 필터, 도로명 위치 교정도 검증 대상이다. 비공개 원본은 전송하지 않는다. 실패한 경로의 응답 전문을 이슈에 붙이지 않는다. 외부 응답을 내려받아 저장소를 자동으로 덮어쓰지 않는다.
- **검사 범위**에는 `/api/data`와 `/api/osan-catalog`의 결정적인 응답이 들어간다. 지도에서 실제로 보이는지, 사진·아이콘·기관 웹페이지와 실시간 자료가 현재 유효한지는 별도 검증한다. 예를 들어 [교육 API 전수 점검](education-data.md#갱신과-재검증), [교통 중계기 점검](transport-data.md), [좌표 대조](map-data.md#facility-validation)를 적용한다.
- **인수인계 기록**에는 변경한 자료 ID와 근거 링크, 파일 기준일, 대조일, 승인·접속 범위, 적용한 필터와 제외 수, 실제 실행한 명령과 결과, 배포 커밋과 남은 재검증 조건을 남긴다. 문서와 코드가 같이 바뀌면 한 커밋에 포함하고 배포 결과는 연결된 이슈에 기록한다.

### 운영 확인과 복구

- 배포는 [운영 기준](production.md)과 [중계기 절차](../relay/README.md)를 구분한다. GitHub `main` 커밋과 Vercel 운영 도메인 별칭의 배포본이 같은 변경인지 확인한다. Git 푸시 성공은 앱 배포 성공을 보장하지 않는다.
- [함수별 리전](../vercel.json)을 사용할 때는 첫 호출과 재호출의 `x-vercel-id`, `x-vercel-cache`, 소요 시간과 실제 필드를 대조한다. 2027-01-01 잡아바 민간 공고 2쪽이 기본 미국 리전에서 시간 제한을 넘었다. 서울 리전으로 바꾸고 두 종류의 응답과 `partial=false`를 확인했다. 이 관측값을 향후의 보장값으로 간주하지 않는다.
- 저장소 커밋으로 직접 빌드할 수 있다. 파일 전송 방식에서는 [커밋 복원 검사와 배포 묶음](production.md#prepare-release)을 사용한다. 압축 배포할 경우에도 깨끗한 해당 커밋을 기준으로 `data`, `src`, `public`, `migrations`, `scripts`, `docs`, `relay/src`, 중계기 설정·설명·검사, `AGENTS.md`, `README.md`와 프로젝트 설정·잠금 파일을 포함한다. 빌드 전에 압축을 해제한다. 임시 디렉터리·환경 파일·로그·DB를 포장하지 않는다. 중계기 소스를 포함하는 이유는 출처 확인이며 Worker를 배포하는 단계는 없다.
- 정상 응답, 만료, 0건, 인증 누락 및 화면 복귀까지 확인한다. Vercel·Worker 로그에는 허용된 상태 코드와 단계만 남긴다. 장애 시 마지막 정상 배포의 별칭 복구와 원인 수정은 [장애 대응](production.md#장애-대응과-복구)을 따른다. DB를 같이 되돌릴지는 해당 마이그레이션의 호환성으로 별도 판단한다.

```bash
# 공개 응답에서 민감한 요청 정보 없이 상태만 확인하는 예
curl -fsS https://osan-twin.vercel.app/api/jobs | node -e 'const p=JSON.parse(require("node:fs").readFileSync(0,"utf8"));console.log(p.jobaba?.mode,p.partial,p.items.length,p.checkedAt)'
curl -fsS https://osan-twin.vercel.app/api/benefits | node -e 'const p=JSON.parse(require("node:fs").readFileSync(0,"utf8"));console.log(p.partial,p.items.length,p.checkedAt)'
# 로컬 운영 빌드 실행 후 브라우저 검증 예
node scripts/check-mobile-navigation.mjs http://localhost:3000
node scripts/check-jobs.mjs http://localhost:3000
node scripts/check-benefits.mjs http://localhost:3000 --webkit
node scripts/check-school-meals.mjs http://localhost:3000
```

브라우저 검사는 로컬 Chrome 또는 해당 Playwright WebKit 설치가 필요하다. 정식 연결까지 검사할 때 `check-jobs.mjs`와 `check-benefits.mjs`에 `--require-api`를 붙인다. 브라우저 화면 검사에 고정 자료를 쓰는 구간과 첫 실응답 검사를 구분한다.

## 계속 확인할 항목

- [공유누리 목록과 상세](https://github.com/kuil09/osan-twin/issues/169) 신청 내역은 2027-01-01 승인 대기였다. 1월 4~8일에 실제 승인 상태부터 재확인한다. 승인 전에는 검토한 자원과 공식 신청 링크를 유지한다. 자동 재신청은 하지 않는다.
- 외부 원본이 사라지거나 발급 대기, 지역 코드의 불일치, 좌표의 정밀도 부족이 있으면 확인한 범위와 서비스 대체 동작을 기록한다. 담당 이슈에 확인 날짜, 비교한 범위, 다음 검증 조건과 커밋을 남긴다.

### 생활시설과 장소 공유

[생활시설](local-services.md)의 공식 자료 10종은 오산 행만 가공한다. 화면을 열 때 필요한 분류만 불러오고 집 기준 거리 계산은 기기 안에서 처리한다. [장소 공유](sharing.md)에서는 공개 코드와 등록부를 대조해 수신 화면과 링크 미리보기를 결정한다. 생활시설을 추가하거나 식별자를 바꿀 때 주소 호환성·지도 표시·출처·WebMCP를 함께 확인한다.

## 글꼴과 첫 화면

제목·메뉴·지도는 시스템 글꼴로도 동작해야 한다. [AppShell](../src/components/AppShell.tsx)은 화면이 준비된 뒤 [Pretendard 1.3.9 공식 가변 서브셋](https://github.com/orioncactus/pretendard/blob/v1.3.9/README.md)을 문서당 한 번 요청한다. jsDelivr의 고정 버전 원본 CSS만 사용하고 주소와 SHA-384를 함께 대조한다. 동적 압축 CSS는 빌드에 따라 해시가 달라질 수 있다. 폰트 파일은 표시하는 문자의 유니코드 범위에 따라 브라우저가 요청한다. [고지와 라이선스](../public/licenses/pretendard.txt)를 유지한다.

`node scripts/check-typeface.mjs http://localhost:3000`에서 지연·실패 중 메뉴와 지도가 동작하는지 본다. `--live-font`는 공개 CDN에서 무결성 검사와 실제 파일 전송량을 확인한다. 첫 방문과 브라우저 캐시를 분리하고, 글꼴은 Vercel 전송량 합계에서 분리한다. 안내 이미지 생성 시 본문 글꼴 대기는 최대 200ms다. [이름 QR](sharing.md)은 사용자가 선택했을 때만 같은 출처에서 Gaegu Bold WOFF2를 읽는다. 늦거나 실패하면 기기 글꼴로 이름을 그린다.
