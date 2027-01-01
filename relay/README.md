# osan-twin-data

Public read-only proxy for the 오산 트윈 app: https://osan-twin-data.under-09.workers.dev

| Endpoint | Allowed query parameters | Cache TTL |
|---|---|---|
| `/gbis/location?routeId=...` | `routeId`: one of 137 Osan GBIS routes | adaptive, at least 2 minutes (see GBIS budget) |
| `/gbis/arrival?stationId=...` | `stationId`: one of 472 Osan stops | adaptive, at least 1 minute (see GBIS budget) |
| `/airkorea?stationName=오산동` | `stationName`: 오산동 (default) | 10 minutes |
| `/nmc/pharmacy` | `pageNo`, `numOfRows` (1–500) | 12 hours |
| `/nmc/clinic` | `pageNo`, `numOfRows` (1–500) | 12 hours |
| `/tago/location?routeId=...` | TAGO route ID, or a known GBIS route ID | 25 seconds |
| `/tago/routes` | `pageNo`, `numOfRows` (1–500); city fixed to 31240 | 12 hours |
| `/kma/ncst` | optional `nx`, `ny`: Osan KMA grid; default 62, 118 | 10 minutes |
| `/kma/ultrafcst` | optional `nx`, `ny`: Osan KMA grid; default 62, 118 | 10 minutes |
| `/kma/vilage` | optional `nx`, `ny`: Osan KMA grid; default 62, 118 | 30 minutes |
| `/its/traffic` and `/its/events` | none, fixed Osan road bounds | 5 min on demand, expire observations after 10 min |
| `/its/cameras` | none, fixed Osan bounds, two road classes | 2 h directory, no media proxy |
| `/hrfco/waterlevel` | none; fixed to HRFCO gauge 1101645 (오산시(탑동대교)) | 10 minutes; gauge metadata 24 hours |
| `/health` | none | none |

KMA weather uses the Worker secret `KMA_AUTHKEY`. The default grid is Osan city hall. Allowed (nx, ny) cells: (60,118), (60,119), (61,117), (61,118), (61,119), (62,117), (62,118). If either coordinate is supplied, both are required.

ITS road and incident APIs use `ITS_API_KEY`. Request [CCTV 화상자료](https://www.its.go.kr/opendata/opendataList?service=cctv) for the same key or configure the separate Worker secret `ITS_CCTV_API_KEY`. A successful traffic request alone does not establish CCTV access. A camera directory lookup costs two calls even if denied. The global monthly ceiling is 900 per service. Authorization errors use fixed categories and numeric codes, with no upstream message. After confirmation of a new grant on the existing key, set `ITS_CCTV_APPROVED_AT` in `wrangler.jsonc` to the UTC approval time and redeploy. Only cached denials older than that instant are rechecked early. The monthly allowance and successful responses are unchanged.

HRFCO water levels use the Worker secret `HRFCO_API_KEY`. Automatic traces are disabled because they record outbound URL paths and the HRFCO key is part of the path.

NMC and TAGO route lists default to page 1 with 500 rows. NMC XML is converted to JSON while preserving text values such as opening times.
The water-level cache keeps an observation for less than one hour and limits attempts to once per 10 minutes. If a refresh is slow, read `diagnostic.reason` and `retryAfterSeconds` without repeating the upstream request. Per-IP rate limit: 600 data requests per minute.

## Deploy

`src/allowlist.ts` is already generated and committed. `generate-allowlist.py` reads `../package/bus_routes.json`, which is not in this repository, so skip regeneration unless that input is available.

```sh
cd relay
npm ci
npx wrangler types
npx tsc --noEmit
npx wrangler deploy
```

Set the Cloudflare secret (the existing environment variable currently contains the encoded form; the Worker normalizes it before encoding once):

```sh
printf %s "$DATA_GO_KR_KEY" | npx wrangler secret put DATA_GO_KR_KEY
```

## GBIS daily budget

The GBIS location (15080648) and arrival (15080346) APIs each allow **1,000 calls per day** on a development account (data.go.kr "신청 가능 트래픽: 개발계정 : 1,000"), reset at midnight KST. On 2026-12-30 the location quota ran out.

/gbis/location and /gbis/arrival no longer use the per-colo Cache API. One SQLite Durable Object (GbisCache, binding GBIS_CACHE) stores the latest good response for every route/stop and the upstream-call counters, shared globally.

- Budget per API per KST day: 850 upstream calls (150 below the quota, leaving room for direct calls made with the same key elsewhere).
- Pacing: 150 calls are available at 00:00 KST, and the allowance grows linearly to 850 by midnight. Requests beyond the allowance get the stored response.
- Per-key refresh interval = max(minimum, 86,400 s x active keys / 850), where active keys are the distinct routes (or stops) requested in the last 30 minutes. Minimum is 120 s for locations and 60 s for arrivals. From 00:00 to 04:59 KST the interval is tripled. Examples for locations: 1 active route -> 2 min; 5 -> about 8.5 min; 59 -> about 1 h 40 min; all 137 -> about 3 h 52 min.
- Empty "no buses" results (resultCode 4) are cached like normal results.
- When a refresh is not allowed or fails, the last good response is returned with HTTP 200 and the same body shape.
- Upstream code 22 stops upstream calls for that API for 30 minutes (or until midnight KST). Other upstream errors back off per key from 1 to 15 minutes.
- If nothing is cached yet and no upstream call is possible, the relay returns HTTP 503 {"error":"GBIS data is not available yet","reason":...} with Retry-After. It never returns code 22 on its own, because clients treat 22 as "stop for the day".

Response bodies are unchanged. Freshness is reported in headers: X-Cache (HIT, MISS, REFRESH, STALE), X-Fetched-At, X-Age (seconds), X-Stale (0/1), X-Empty (0/1), X-Stale-Reason, X-GBIS-Upstream-Called, X-GBIS-Refresh-Seconds, X-GBIS-Active-Keys, X-GBIS-Budget-Used, X-GBIS-Budget-Limit.

## TAGO bus GPS

TAGO allows 10,000 calls per day per operation (verified, free). The old paths `/1613000/BusLcInfoInqireService/...` and `/1613000/BusRouteInfoInqireService/...` now return code 30; the current paths are `/1613000/BusLcInfo/GetRouteAcctoBusLcList` and `/1613000/BusRouteInfo/GetRouteNoList`.

| Endpoint | Query | Notes |
|---|---|---|
| `/tago/location?routeId=...` | one of the 60 Osan routes that exist in TAGO (TAGO ID, or GBIS numeric ID) | original TAGO JSON body |
| `/tago/locations?routeIds=a,b,...` | up to 10 comma-separated route IDs | `{routes:[{routeId, cityCode, status, cache, fetchedAt, ageSeconds, stale, empty, reason, data}]}` |
| `/tago/routes` | `pageNo`, `numOfRows` | 오산시 route list, cityCode 31140 |

- Each location query uses the route's licensing city code (`src/tago-routes.ts`); 31140 is 오산시, 31240 is 화성시. Village and intercity routes are not in TAGO and return 400.
- One SQLite Durable Object (`TagoCache`, binding `TAGO_CACHE`) holds the shared cache and counters. Location budget: 8,500 upstream calls per KST day, hard. Pacing: 500 calls available at 00:00 KST, growing linearly to 8,500 by midnight. Route list budget: 40 per day, cached 12 hours.
- Refresh interval per route = max(30 s, 86,400 s x active routes / 8,500), tripled from 00:00 to 04:59 KST. Active routes are those requested in the last 30 minutes.
- When a refresh is not allowed or fails, the last good response is returned with `X-Stale: 1`. With nothing cached, the relay returns 503 with `Retry-After`.
- Freshness headers are the same as GBIS, with the `X-TAGO-` prefix: `X-Cache`, `X-Fetched-At`, `X-Age`, `X-Stale`, `X-Stale-Reason`, `X-Empty`, `X-TAGO-Upstream-Called`, `X-TAGO-Refresh-Seconds`, `X-TAGO-Active-Keys`, `X-TAGO-Budget-Used`, `X-TAGO-Budget-Limit`, plus `X-TAGO-City-Code`.
- GBIS behavior and its Durable Object are unchanged.

## 긴급재난문자 준비 경로 (#5)

현재 외부 호출 한도는 **0건**이다. 이 저장소에는 전용 바인딩과 키, 승인량, 요금 확인, 운영 상한 설정이 없다. 앱에서 이 경로를 자동 조회하지 않는다. [국민안전24 재난문자](https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y)에서 경기도와 오산시, 기간을 선택해 직접 조회할 수 있다. [안전시설 지도](https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2)도 함께 안내한다.

[행정안전부 긴급재난문자 공식 명세](https://www.safetydata.go.kr/disaster-data/view?dataSn=228)는 DSSP-IF-00247 사용 신청과 서비스키를 요구한다. 제공기관명과 출처 링크를 밝히고 [공공누리 제3유형](https://www.kogl.or.kr/info/license.do)에 따라 문자 원문을 변경하지 않는다. 원문은 HTML로 해석하지 않고 줄바꿈을 유지한다.

- `GET /safekorea/sms`는 쿼리를 받지 않는다. 반환 필드는 `messages[{id,createdAt,region,message,level,category}]`, `fetchedAt`, `unavailable`, `partial`, `source`, `url`이다. `createdAt`은 생성일시(KST), `fetchedAt`은 조회 시작 시각(UTC)이다. 비활성·오류는 503, 한도 초과는 429이며 `unavailable=true`와 빈 배열을 반환한다.
- 어제부터 오산시로 조회한 첫 100건 중 수신지역에 오산시가 명시된 최근 24시간만 담는다. 전국·경기도 일괄 문자나 동 단위 한정 문자 등이 빠질 수 있어 항상 `partial=true`다. 빈 결과를 재난이나 발송이 없다는 뜻으로 표시하지 않는다.
- 활성화 전 승인 내역, 이용 조건, 등록 IP 필요 여부, 무료 여부, 승인 일량과 초기화 시각, 중계 인프라 비용 상한을 따로 확인한다. 승인 후 별도 허가된 검증에서 정상 JSON의 `header.resultCode="00"`, `body` 배열, `CRT_DT` 한국 시각 형식, 지역 선택과 빈 결과 처리를 대조해야 한다. 현재 검증은 모의 응답만 사용했다.
- 운영 전제는 중계 전용 비밀값 `SAFEKOREA_API_KEY`, 승인된 일량 `SAFEKOREA_APPROVED_DAILY`, 이보다 작거나 같은 자체 고정 상한 `SAFEKOREA_DAILY_CAP`, `SAFEKOREA_COST=confirmed-free`, 단일 전용 Durable Object `SafetySmsCache` 바인딩 `SAFEKOREA_CACHE`, 명시적 `SAFEKOREA_ENABLED=true`다. 별도 환경이나 다른 서비스와 키를 공유하지 않는다. 유료 API는 지원하지 않는다.
- 운영 상한은 자체 제한으로 하루 최대 288건까지 설정 가능하다. 5분에 한 번만 요청이 있을 때 조회하고 시도 전에 한국 날짜별 사용량을 영속 저장한다. 실패도 한 건으로 계산하며 재시도와 추가 페이지 조회는 없다. 응답은 메모리에만 5분간 유지한다. 재시작 시 대기 시간 동안에는 조회 불가를 반환한다.
- 저장소 루트에서 `node --experimental-strip-types --test scripts/check-safekorea.test.mjs`로 외부 호출 없이 검증한다.

### 앱 연결과 검증

중계에 승인과 비용 제한을 설정하고 모의 검증과 허가된 응답 대조를 마친 경우에만 앱의 전용 환경변수 `OSAN_SAFETY_RELAY_ENABLED=true`와 `DATA_PROXY_BASE`를 설정한다. 주소는 경로나 쿼리가 없는 HTTPS 원점이다. 앱에는 원본 키가 필요 없다. 기능을 끄면 중계 요청을 하지 않고 공식 조회 링크를 유지한다.

집을 등록하지 않아도 [공지·소식](https://osan-twin.vercel.app/#calendar/notices)에서 재난문자·대피시설·침수 지도를 열 수 있다. 집을 등록한 경우 지금 주변에서도 같은 내용을 제공한다. 앱 전용 `GET /api/safety`는 위치나 조회 조건을 받지 않는다. 서버는 동시 요청을 합치며 오류도 45초간 보관하고 5.5초를 넘기면 응답을 포기한다. 6분 이상 지난 피드나 24시간이 지난 문자는 표시하지 않는다. 화면을 떠나거나 접으면 조회를 중단한다. 시각은 공공데이터의 생성일시와 조회 시각으로 구분한다. 원문과 출처를 보존한다.

모의 검증은 저장소 루트에서 `node --experimental-strip-types --test scripts/check-safekorea.test.mjs scripts/check-safety-client.test.mjs`로 실행한다. 화면 검증은 전용 로컬 서버 두 개를 사용한다. 두 번째 서버에만 위 플래그와 `DATA_PROXY_BASE=https://relay.invalid`를 적용한다. `node scripts/check-safety-ui.mjs http://localhost:3000 http://localhost:3001`은 브라우저에서 중계 응답을 대체하며 정부 API를 호출하지 않는다.

### ITS 도로 소통과 돌발 정보

- `/its/traffic`, `/its/events`는 각 서비스의 기존 Durable Object와 월간 사용량을 그대로 사용합니다. 요청이 있을 때만 5분 이상 간격으로 갱신하며 실패하면 5분부터 최대 60분까지 대기 시간을 두 배씩 늘립니다. 이전 배포가 기록한 재시도 시각도 존중합니다.
- KST 기준 월별 서비스당 최대 900회입니다. 각 HTTPS 시도 직전에 누적 한도 `min(900, 30 + floor(870 × 이달 경과시간 / 이달 전체시간))`를 검사해 예약합니다. 기본 포트 9443과 대체 포트 443은 따로 차감합니다. 리디렉션을 따라가지 않고, 4xx는 다른 포트로 재시도하지 않습니다. 수요가 많으면 5분보다 갱신이 늦어질 수 있습니다.
- `fetchedAt`은 최근 채택한 응답의 확인 시각입니다. `observedAt`은 반환된 도로 구간 중 가장 이른 관측 시각이며 돌발은 확인 시각을 사용합니다. `ageSeconds`는 이 기준으로 계산합니다. 도로의 `createdDate`는 KST 14자리여야 하며 누락, 잘못된 날짜, 수집 당시 미래 시각, 관측 후 10분 이상인 행은 제외합니다. 돌발의 정상 빈 목록은 이전 기록을 지웁니다.
- 장애 중에도 매 응답마다 남은 유효 시간을 검사합니다. 유효한 자료가 없으면 HTTP 503과 `stale: true`, `items: []`를 반환합니다. 원본 응답은 전달하지 않습니다. 소통 정보와 돌발 정보는 각각 독립적으로 처리하세요.
- 네트워크 없는 회귀 검사 (저장소 루트, Node 22.17+) — `node --experimental-strip-types --test relay/check-its.test.mjs`.
