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
| `/hrfco/waterlevel` | none; fixed to HRFCO gauge 1101645 (오산시(탑동대교)) | 10 minutes; gauge metadata 24 hours |
| `/health` | none | none |

KMA weather uses the Worker secret `KMA_AUTHKEY`. The default grid is Osan city hall. Allowed (nx, ny) cells: (60,118), (60,119), (61,117), (61,118), (61,119), (62,117), (62,118). If either coordinate is supplied, both are required.

HRFCO water levels use the Worker secret `HRFCO_API_KEY`. Automatic traces are disabled because they record outbound URL paths and the HRFCO key is part of the path.

NMC and TAGO route lists default to page 1 with 500 rows. NMC XML is converted to JSON while preserving text values such as opening times.
Only successful upstream responses are cached. Per-IP rate limit: 600 data requests per minute.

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
