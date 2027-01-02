# osan-twin-data

[Production-only read-only relay](https://osan-twin-data.under-09.workers.dev/health) for 오산 트윈. See [app data flows and verification](../docs/transport-data.md) for display lifetimes and the offline test commands. A cache interval is the earliest time a request may trigger a refresh. The app checks observation age separately.

Only `GET /health` reports public status. Each data request requires the private `OSAN_RELAY_TOKEN` in its bearer header. The Worker checks this before its rate limiter, Cache API and Durable Objects. Missing configuration returns 503 and missing or invalid authentication returns 403. An authorized response may use remaining private freshness but cannot populate a shared downstream cache. Keep internal cache keys independent of the credential. The public app continues to serve residents without login.

| Endpoint | Allowed query parameters | Cache TTL |
|---|---|---|
| `/gbis/location?routeId=...` | one of 137 Osan GBIS route IDs | adaptive, at least 2 minutes (see GBIS budget) |
| `/gbis/arrival?stationId=...` | one of 472 allowed GBIS stop IDs | 90 seconds with spare allowance, otherwise adaptive |
| `/airkorea?stationName=오산동` | `stationName` defaults to 오산동 | 10 minutes |
| `/nmc/pharmacy` | `pageNo` (1–4), `numOfRows` (500 only) | 12 hours |
| `/nmc/clinic` | `pageNo` (1–4), `numOfRows` (500 only) | 12 hours |
| `/tago/location?routeId=...` | one mapped TAGO route or its numeric GBIS ID | adaptive, at least 30 seconds |
| `/tago/locations?routeIds=...` | up to 10 mapped IDs separated by commas | same per-route cache as `/tago/location` |
| `/tago/routes` | `pageNo` (1–9999), `numOfRows` (1–500) only. The Worker sets `cityCode=31140` | 12 hours |
| `/kma/ncst` | optional `nx` and `ny` (default 62, 118) | 10 minutes |
| `/kma/ultrafcst` | optional `nx` and `ny` (default 62, 118) | 10 minutes |
| `/kma/vilage` | optional `nx` and `ny` (default 62, 118) | 30 minutes |
| `/its/traffic` and `/its/events` | none, fixed Osan road bounds | 5 min on demand, expire observations after 10 min |
| `/its/status` | none, private operator report | Read traffic and incident counters, retry bounds and timestamps only. No upstream call, refresh, storage write, raw result, error text or HTTP cache. |
| `/ops/status` | none, private operator report | Read the GBIS, TAGO, camera, gauge, weather, air and two medical ledgers. Report only fixed service counters, times and known failure categories. No origin call, individual stop or route history, media URL, stored message, write or HTTP cache. |
| `/its/cameras` | none, fixed Osan bounds, two road classes | 2 h directory, no media proxy |
| `/hrfco/waterlevel` | none, fixed to HRFCO gauge 1101645 (오산시 탑동대교) | 10 minutes, gauge metadata 24 hours |
| `/safekorea/sms` | none, disabled by default | 5 minutes when explicitly enabled |
| `/health` | none | none |

KMA weather uses the Worker secret `KMA_AUTHKEY`. The default grid is Osan city hall. Allowed (nx, ny) cells are (60,118), (60,119), (61,117), (61,118), (61,119), (62,117), (62,118). If either coordinate is supplied, both are required.

ITS road and incident APIs use `ITS_API_KEY`. Request [CCTV 화상자료](https://www.its.go.kr/opendata/opendataList?service=cctv) for the same key or configure the separate Worker secret `ITS_CCTV_API_KEY`. A successful traffic request alone does not establish CCTV access. Each upstream directory refresh reserves two calls. A 429 or a 503 with a delay stops the pair and releases only the unsent request. The minimum hold is two hours for 429 and 15 minutes for a delayed 503. A longer requested delay is honored for up to one day. An explicit monthly quota response pauses both road classes until the next month in Korea. A camera approval timestamp never overrides these pauses. A cache hit does not consume this allowance. If both classes are blocked, the relay waits 24 hours. If both encounter transient errors, the next attempt is eligible after 15 minutes. The monthly allowance still applies. The global monthly ceiling is 900 per service. Authorization errors use fixed categories and numeric codes, with no upstream message. After confirmation of a new grant on the existing key, set `ITS_CCTV_APPROVED_AT` in `wrangler.jsonc` to the UTC approval time and redeploy. Only cached denials older than that instant are rechecked early. The monthly allowance and successful responses are unchanged.

The relay sends at most one HRFCO observation request per 10-minute slot. A period timeout, network failure, malformed result or missing recent reading switches the *next* slot to the latest-reading format for the same station. Both formats follow the same age checks. The following slot returns to the period format. The private status only distinguishes the format and whether the timeout occurred before or after headers. No request path is exported.

HRFCO water levels use the Worker secret `HRFCO_API_KEY`. Automatic traces are disabled because they record outbound URL paths and the HRFCO key is part of the path.

NMC and TAGO route lists default to page 1 with 500 rows. NMC XML is converted to JSON while preserving text values such as opening times.
The water-level cache keeps an observation for less than one hour and limits refresh attempts to once per 10 minutes. Metadata failure pauses the metadata request for one hour while readings continue independently. Each honors a longer 429 or 503 `Retry-After` for up to one day. Check `diagnostic.reason` and `diagnostic.retryAfterSeconds` when available. Data requests share a rate limit of 600 per IP per minute. A successful `/health` response confirms only that the Worker is reachable.

## KMA, AirKorea and NMC call budgets

[PublicReadingCache](src/public-readings.ts) owns the upstream calls. The four named objects share requests globally within KMA, AirKorea, NMC clinics and NMC pharmacies respectively. Equivalent defaults share a slot. On a regional `caches.default` miss, simultaneous readers of one slot join one refresh. Rejected queries, fresh hits, concurrent followers and blocked attempts spend no provider calls. A missing binding, a failed reservation or unavailable storage returns HTTP 503. There is no unmetered fallback.

These are local KST-day ceilings based on the app's data needs. Check actual provider grants and other consumers before rolling out or increasing any limit.

| Source | Counter | Daily ceiling | Initial allowance | Reason |
|---|---|---:|---:|---|
| KMA | per grid, shared by all three products | 72 per grid, 504 across seven grids | 8 | 24 hourly observations, 24 hourly short forecasts and 8 three-hour forecasts leave room for 16 failed attempts or cold starts |
| AirKorea | Osan-dong station | 168 | 8 | At most 144 ten-minute refreshes on a normal day plus 24 attempts for failures |
| NMC | per service and page | 4 per page, 16 per service | 2 | Two twelve-hour refreshes plus two spare attempts. The app requests up to four 500-row pages per service |

- An attempt is durably reserved before network I/O, including on timeouts and interruptions. The allowance is `min(cap, initial + floor(cap × elapsed fraction of the KST day))`. The initial burst is part of the cap. The first deployment starts with no history of requests made outside these objects.
- KMA shares the published issue until the next scheduled release. Its edge and browser TTL is at most the interval in the table above and ends no later than the next release. Up to three secondary-grid refreshes may overlap, leaving space for the three default city-hall products. The gateway makes one attempt with a timeout of 4.8 s for KMA, 6.5 s for AirKorea and 10 s for NMC. It never follows redirects.
- A failed slot waits 1, 2, 4, 8 then 15 minutes. HTTP 401, 403, 429 and provider code 22 pause that family for at least 30 minutes. Longer valid `Retry-After` values are observed for up to 24 hours. Failed responses have HTTP 503, `Retry-After` in seconds and `Cache-Control: no-store`. A client that received a normal result must still check observation age.
- Only validated public data fields are retained. Invalid bodies, raw gateway messages and credentials are excluded. NMC accepts page 1 through 4 with exactly 500 rows per page, matching the application. Body limits are checked while streaming. Only complete payloads are published after all 96 KiB chunks are saved.

## Migration and offline checks

Migration `v5-public-readings-budget` appends the SQLite-backed `PublicReadingCache` and `PUBLIC_READINGS_CACHE` binding. Keep all previous migration tags, object names and existing secrets. The ITS, CCTV, GBIS, TAGO and river object names and quota stores are unchanged. Regenerate Worker types from the new configuration as part of integration.

From the repository root, Node 22.17+ runs the offline fixtures without production credentials. The tests cover concurrent readers, cache restart, KST rollover, busy operations, error holds, credential filtering and transport failures.

```sh
node --experimental-strip-types --test relay/check-*.test.mjs
```

The bus endpoints return early in [handle](src/index.ts) and use their own Durable Objects. See [GBIS](src/gbis.ts) and [TAGO](src/tago.ts) for refresh intervals.

## Deploy

Generate 32 random bytes as 64 lowercase hex characters. Provision `OSAN_RELAY_TOKEN` as a [production-only Vercel Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables) and a [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) using protected input. Never copy it to a URL, public variable, browser, repository or log. Only [the server helper](../src/lib/live/proxy.ts) attaches it to the exact HTTPS origin and allowed paths, with redirects disabled. Rotate both together during a maintenance window. A mismatch deliberately stops relay reads. Use Node 24 for Wrangler and preserve other bindings. See [release checks](../docs/production.md) and [the offline contract](check-private-relay.test.mjs).


Build from the complete repository. The Worker and the application use the same [Osan-dong air observation parser](../src/lib/live/air-hour.ts) for measurement times, numeric values and midnight. Test both before publishing.

`src/allowlist.ts` is already generated and committed. `generate-allowlist.py` reads `../package/bus_routes.json`, which is not in this repository, so skip regeneration unless that input is available.

```sh
cd relay
npm ci
npx wrangler types
npx tsc --noEmit
npx wrangler deploy --keep-vars
```

For data.go.kr, pass the existing credential through standard input. The Worker normalizes the encoding.

```sh
printf %s "$DATA_GO_KR_KEY" | npx wrangler secret put DATA_GO_KR_KEY
```

## GBIS daily budget

[GBIS locations](https://www.data.go.kr/data/15080648/openapi.do) and [GBIS arrivals](https://www.data.go.kr/data/15080346/openapi.do) have separate budgets in the shared `GbisCache` Durable Object (`GBIS_CACHE`). The code assumes a development quota of 1,000 calls per API per KST day. Check the account's grant before changing the limit.

- Each service reserves an attempt before contacting GBIS. The cumulative allowance is `min(850, 150 + floor(850 × elapsed fraction of the KST day))`. The initial 150 calls are included in the 850 cap.
- Locations count distinct routes requested in the preceding 30 minutes. Arrivals count distinct stops requested in the preceding 2 minutes. The adaptive interval in milliseconds is `max(minimum, ceil(86400000 × active IDs / 850))`. Its minimum is 120 seconds for locations and 60 seconds for arrivals. Triple this interval during 00:00–04:59 KST.
- For arrivals only, when the current cumulative allowance minus attempts used exceeds 45, the interval is 90 seconds even at night. This preserves the budget and backoff checks. The app still hides predictions after 120 seconds.
- Successful empty results, including `4` and `04`, replace previous entries. On an upstream error or a blocked refresh the relay returns the last successful entry with HTTP 200 and `X-Stale: 1` if available. A cache miss under those conditions returns 503 with a reason and `Retry-After` of 30–600 seconds.
- GBIS and TAGO location hits can skip storing a repeated activity timestamp within 15 seconds. This bounds hot-key writes while keeping the existing refresh intervals. Budget charges, successful observations and error holds are persisted immediately.
- Matching requests share one job per ID. The existing service and entry keys are reused. Only durable updates are serialized. Distinct IDs may refresh in parallel, up to three requests per service. Another cold miss returns `busy` and `Retry-After: 30` without using an attempt. Cache hits and the other service can still proceed. Each upstream request has a 7.5 s deadline.
- Provider code 22 pauses the affected service for 30 minutes or until its KST quota day ends, whichever comes first. HTTP 401, 403 and 429 impose a service-wide hold for 30 minutes or a longer `Retry-After` of up to 24 hours, including across midnight. Other failures trigger per-ID exponential backoff from 1 to 15 minutes. Successful requests already underway cannot cancel that hold.

Inspect `X-Cache`, `X-Fetched-At`, `X-Age` (seconds), `X-Stale`, `X-Empty` and `X-Stale-Reason` when present. The `X-GBIS-` headers report `Upstream-Called`, `Refresh-Seconds`, `Active-Keys`, `Budget-Used` and `Budget-Limit`. A short browser poll interval never guarantees a new provider observation.

## TAGO bus GPS

[TagoCache](src/tago.ts) queries [bus positions](https://www.data.go.kr/data/15098533/openapi.do) at `/1613000/BusLcInfo/GetRouteAcctoBusLcList` and [route lists](https://www.data.go.kr/data/15098529/openapi.do) at `/1613000/BusRouteInfo/GetRouteNoList` under `https://apis.data.go.kr`. The shared `TAGO_CACHE` Durable Object keeps independent counts for both operations and uses the same per-ID error and quota backoff periods as GBIS.

- Route lists cover Osan (`31140`). Position lookups require the licensing city from [TAGO_ROUTE_CITY](src/tago-routes.ts), which covers 60 routes. A numeric GBIS route ID is accepted only when its `GGB` form has that mapping. An unknown route returns 400, including in a batch.
- For positions the daily cap is 8,500 calls and the initial allowance is 500. For route lists the values are 40 and 10. Each cumulative allowance is `min(cap, initial + floor(cap × elapsed fraction of the KST day))`. Requests for a batch share cached entries, but each distinct route that needs an upstream call consumes one attempt.
- The per-route interval in milliseconds is `max(30000, ceil(86400000 × active routes / 8500))`, tripled during 00:00–04:59 KST. Count routes requested in the previous 30 minutes. The route list is cached for 12 hours per page and page size.
- Each TAGO operation has a separate queue. The ten-second request window includes time waiting behind other requests. A late batch returns any cached entries and marks unavailable routes as `busy`. Unsent attempts are not charged. Route-list pagination keeps transient activity records only for recently charged page combinations.
- TAGO code 22 pauses its operation for 30 minutes or until the next KST quota day. HTTP 401, 403 or 429 pause it for at least 30 minutes, and HTTP 503 with a delay pauses it for at least one minute. Longer `Retry-After` values are honored through midnight for up to one day. Numeric provider errors are limited to three digits and response streams to 2 MiB.
- Single results use the provider JSON shape. Check `X-Fetched-At`, `X-Age`, `X-Stale`, `X-Empty` and `X-Stale-Reason` when present. A stale result can have HTTP 200. `X-TAGO-City-Code` identifies the city, and the `X-TAGO-` budget and interval headers mirror GBIS.
- In a batch, inspect each element of `routes` for `routeId`, `cityCode`, `status`, `cache`, `fetchedAt`, `ageSeconds`, `stale`, `empty`, `reason` and `data`. HTTP 200 means at least one route succeeded, including cached entries. If no requested entry is available, the cache returns 503 and the Worker sets `Retry-After` to 60 seconds.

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

429·503 응답의 `Retry-After`는 초 단위와 HTTP 날짜를 모두 읽는다. 대기 종료 시각이 한국 시각의 다음 달에 걸쳐도 소통·돌발·카메라별 저장된 대기를 지킨다. 캐시 객체가 다시 시작되더라도 새 월간 한도만으로 일찍 재호출하지 않는다.

- `/its/traffic`, `/its/events`는 각 서비스의 기존 Durable Object와 월간 사용량을 그대로 사용합니다. 요청이 있을 때만 5분 이상 간격으로 갱신하며 실패하면 5분부터 최대 60분까지 대기 시간을 두 배씩 늘립니다. 이전 배포가 기록한 재시도 시각도 존중합니다.
- 한국시간 월별 서비스당 기본 900회입니다. 소통 `ITS_TRAFFIC_MONTHLY_LIMIT`와 돌발 `ITS_EVENTS_MONTHLY_LIMIT`는 해당 서비스에 승인된 범위 안에서만 설정합니다. 미설정이나 잘못된 형식은 기본값, 0은 호출 중단입니다. `C`는 월 상한(최대 17,856), `I = min(C, 30)`입니다. 각 HTTPS 시도 직전에 `min(C, I + floor((C - I + 1) × 이달 경과시간 / 이달 전체시간))`까지 예약할 수 있습니다. 포트 9443과 443은 따로 차감합니다. 처음에는 9443, 이후 서비스별로 정상 관측에 성공한 포트부터 시도합니다. 두 연결이 모두 시간 초과나 연결 오류라면 대기 후 한 번에 한 포트씩 번갈아 확인합니다. 당월 누적 값이 손상되면 새 호출을 하지 않습니다. 리디렉션을 따라가지 않고, 4xx는 다른 포트로 재시도하지 않습니다. 수요가 많으면 5분보다 갱신이 늦어질 수 있습니다. 유효한 관측이 없을 때는 다음 예약 가능 시각과 오류 대기를 합쳐 503의 `Retry-After`를 60~86,400초로 설정합니다. 돌발 목록 누락은 총계가 명시적으로 0일 때만 빈 결과로 받습니다.
- `fetchedAt`은 최근 채택한 응답의 확인 시각입니다. `observedAt`은 반환된 도로 구간 중 가장 이른 관측 시각이며 돌발은 확인 시각을 사용합니다. `ageSeconds`는 이 기준으로 계산합니다. 도로의 `createdDate`는 KST 14자리여야 하며 누락, 잘못된 날짜, 수집 당시 미래 시각, 관측 후 10분 이상인 행은 제외합니다. 돌발의 정상 빈 목록은 이전 기록을 지웁니다.
- 장애 중에도 매 응답마다 남은 유효 시간을 검사합니다. 유효한 자료가 없으면 HTTP 503과 `stale: true`, `items: []`를 반환합니다. 원본 응답은 전달하지 않습니다. 소통 정보와 돌발 정보는 각각 독립적으로 처리하세요.
- 네트워크 없는 회귀 검사 (저장소 루트, Node 22.17+) — `node --experimental-strip-types --test relay/check-its.test.mjs`.
