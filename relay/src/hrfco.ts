
const GAUGE = "1101645";
const TTL = 600;
const INFO_TTL = 24 * 60 * 60;
const TEN_MINUTES = 10 * 60 * 1000;

type Row = Record<string, unknown>;
type HrfcoEnv = { HRFCO_API_KEY?: string };
type Point = {
  observedAt: string;
  level: number;
  flow: number | null;
  elevation: number | null;
};

class UpstreamError extends Error {
  status: number;
  constructor(status: number) {
    super("HRFCO request failed");
    this.status = status;
  }
}

function record(v: unknown): Row | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Row : undefined;
}

function num(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).trim();
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  return v.trim() || null;
}

function dms(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  const m = /^(-?\d+)-(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(s);
  if (!m) return num(s);
  const value = Math.abs(Number(m[1])) + Number(m[2]) / 60 + Number(m[3]) / 3600;
  return Number(((m[1].startsWith("-") ? -1 : 1) * value).toFixed(6));
}

function stamp(ms: number): string {
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 12);
}

function iso(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{12}$/.test(v)) return null;
  const s = v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8) + "T" +
    v.slice(8, 10) + ":" + v.slice(10, 12) + ":00+09:00";
  return Number.isFinite(Date.parse(s)) ? s : null;
}

export function hrfcoSecrets(env: unknown): string[] {
  const key = (env as HrfcoEnv).HRFCO_API_KEY;
  return key ? [...new Set([key, key.trim()])].filter(Boolean) : [];
}

function scrub(text: string, env: unknown): string {
  let out = text;
  for (const key of hrfcoSecrets(env)) {
    for (const v of new Set([key, encodeURIComponent(key), encodeURIComponent(encodeURIComponent(key))])) {
      out = out.split(v).join("[REDACTED]");
    }
  }
  return out.replace(/(api\.hrfco\.go\.kr\/)[^/\s"'<>]+/gi, "$1[REDACTED]");
}

async function request(env: HrfcoEnv, suffix: string): Promise<Row[]> {
  const key = env.HRFCO_API_KEY?.trim();
  if (!key) throw new UpstreamError(503);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch("https://api.hrfco.go.kr/" + encodeURIComponent(key) + "/" + suffix, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new UpstreamError(res.status);
      }
      const max = 5 * 1024 * 1024;
      let text = "";
      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let size = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > max) {
              await reader.cancel();
              throw new UpstreamError(502);
            }
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
        } finally {
          reader.releaseLock();
        }
      }
      let data: Row | undefined;
      try {
        data = record(JSON.parse(scrub(text.replace(/^\uFEFF/, ""), env)));
      } catch {
        throw new UpstreamError(502);
      }
      if (!data || !Array.isArray(data.content)) throw new UpstreamError(502);
      return data.content.map(record).filter((r): r is Row => !!r && String(r.wlobscd) === GAUGE);
    } catch (e) {
      if (e instanceof UpstreamError) {
        if (e.status < 500 || attempt >= 1) throw e;
      } else if (attempt >= 1) {
        const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        throw new UpstreamError(timeout ? 504 : 502);
      }
    }
  }
}

function points(rows: Row[]): Point[] {
  const out: Point[] = [];
  for (const r of rows) {
    const observedAt = iso(r.ymdhm);
    const level = num(r.wl);
    if (observedAt && level !== null) {
      out.push({ observedAt, level, flow: num(r.fw), elevation: num(r.seawl) });
    }
  }
  return out;
}

type GaugeInfo = {
  code: string;
  name: string;
  address: string | null;
  detailAddress: string | null;
  agency: string | null;
  latitude: number | null;
  longitude: number | null;
  datumElevation: number | null;
  floodWarning: boolean | null;
  thresholds: {
    attention: number | null;
    advisory: number | null;
    warning: number | null;
    serious: number | null;
    plannedFlood: number | null;
    unit: "m";
    labels: Record<string, string>;
  } | null;
};

async function gaugeInfo(origin: string, env: HrfcoEnv): Promise<GaugeInfo | null> {
  const cacheKey = new Request(new URL("/__proxy_cache/hrfco/v1/info/" + GAUGE, origin));
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) {
      const saved = await hit.json() as { expires: number; info: GaugeInfo };
      if (saved.expires > Date.now()) return saved.info;
    }
  } catch {
    console.error(JSON.stringify({ message: "HRFCO info cache read failed" }));
  }
  try {
    const rows = await request(env, "waterlevel/info.json");
    const r = rows[0];
    if (!r) return null;
    const thresholds = {
      attention: num(r.attwl),
      advisory: num(r.wrnwl),
      warning: num(r.almwl),
      serious: num(r.srswl),
      plannedFlood: num(r.pfh),
      unit: "m" as const,
      labels: {
        attention: "관심",
        advisory: "주의보",
        warning: "경보",
        serious: "심각",
        plannedFlood: "계획홍수위",
      },
    };
    const hasThresholds = [thresholds.attention, thresholds.advisory, thresholds.warning, thresholds.serious, thresholds.plannedFlood]
      .some((v) => v !== null);
    const info: GaugeInfo = {
      code: GAUGE,
      name: str(r.obsnm) ?? "오산시(탑동대교)",
      address: str(r.addr),
      detailAddress: str(r.etcaddr),
      agency: str(r.agcnm),
      latitude: dms(r.lat),
      longitude: dms(r.lon),
      datumElevation: num(r.gdt),
      floodWarning: r.fstnyn === "Y" ? true : r.fstnyn === "N" ? false : null,
      thresholds: hasThresholds ? thresholds : null,
    };
    try {
      await caches.default.put(cacheKey, new Response(scrub(JSON.stringify({ expires: Date.now() + INFO_TTL * 1000, info }), env), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + INFO_TTL },
      }));
    } catch {
      console.error(JSON.stringify({ message: "HRFCO info cache write failed" }));
    }
    return info;
  } catch {
    console.error(JSON.stringify({ message: "HRFCO info unavailable" }));
    return null;
  }
}

async function loadSeries(env: HrfcoEnv): Promise<Point[]> {
  const end = Math.floor(Date.now() / TEN_MINUTES) * TEN_MINUTES;
  const suffix = "waterlevel/list/10M/" + GAUGE;
  let rangeError: unknown;
  try {
    const rows = await request(env, suffix + "/" + stamp(end - 24 * 60 * 60 * 1000) + "/" + stamp(end) + ".json");
    const series = points(rows);
    if (series.length) {
      const unique = new Map<string, Point>();
      for (const p of series) unique.set(p.observedAt, p);
      return [...unique.values()].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
    }
  } catch (e) {
    rangeError = e;
    if (e instanceof UpstreamError && [401, 403, 429].includes(e.status)) throw e;
  }
  const latest = points(await request(env, suffix + ".json"));
  if (!latest.length) throw rangeError ?? new UpstreamError(502);
  return latest;
}

function levelStatus(level: number, info: GaugeInfo | null): string | null {
  const t = info?.thresholds;
  if (!t) return null;
  const steps: [number | null, string][] = [
    [t.serious, "심각"],
    [t.warning, "경보"],
    [t.advisory, "주의보"],
    [t.attention, "관심"],
  ];
  for (const [threshold, label] of steps) {
    if (threshold !== null && level >= threshold) return label;
  }
  return "정상";
}

export async function hrfcoWaterlevel(url: URL, env: HrfcoEnv, ctx: ExecutionContext, cors: Record<string, string>): Promise<Response> {
  const respond = (body: string, status: number, headers: Record<string, string> = {}) =>
    new Response(scrub(body, env), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        ...cors,
        ...headers,
      },
    });
  if (url.search) return respond(JSON.stringify({ error: "Unsupported query parameter" }), 400);
  if (!env.HRFCO_API_KEY?.trim()) {
    return respond(JSON.stringify({ error: "Service credential is not configured" }), 503);
  }

  const cacheKey = new Request(new URL("/__proxy_cache/hrfco/v1/waterlevel/" + GAUGE, url.origin));
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) {
      const expires = Number(hit.headers.get("X-Cache-Expires"));
      if (expires > Date.now()) {
        const remaining = Math.max(0, Math.floor((expires - Date.now()) / 1000));
        return respond(await hit.text(), 200, {
          "X-Cache": "HIT",
          "Cache-Control": "public, max-age=" + remaining,
        });
      }
      await hit.body?.cancel();
    }
  } catch {
    console.error(JSON.stringify({ message: "HRFCO cache read failed" }));
  }

  return await (async () => {
      try {
        const [series, info] = await Promise.all([loadSeries(env), gaugeInfo(url.origin, env)]);
        const current = series[series.length - 1];
        const body = scrub(JSON.stringify({
          source: "한강홍수통제소",
          gauge: info ? {
            code: info.code,
            name: info.name,
            address: info.address,
            detailAddress: info.detailAddress,
            agency: info.agency,
            latitude: info.latitude,
            longitude: info.longitude,
            datumElevation: info.datumElevation,
            floodWarning: info.floodWarning,
          } : {
            code: GAUGE,
            name: "오산시(탑동대교)",
            address: "경기도 오산시",
            detailAddress: null,
            agency: null,
            latitude: null,
            longitude: null,
            datumElevation: null,
            floodWarning: null,
          },
          currentLevel: current.level,
          observedAt: current.observedAt,
          timezone: "Asia/Seoul",
          flow: current.flow,
          elevation: current.elevation,
          units: { level: "m", flow: "m³/s", elevation: "EL.m" },
          status: levelStatus(current.level, info),
          thresholds: info?.thresholds ?? null,
          intervalMinutes: 10,
          series,
          fetchedAt: new Date().toISOString(),
          cacheSeconds: TTL,
        }), env);
        const result = respond(body, 200, {
          "X-Cache": "MISS",
          "Cache-Control": "public, max-age=" + TTL,
        });
        // If metadata temporarily failed, retry on the next request rather than
        // keeping an incomplete response for ten minutes.
        if (info) {
          const stored = new Response(body, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "public, max-age=" + TTL,
              "X-Cache-Expires": String(Date.now() + TTL * 1000),
            },
          });
          ctx.waitUntil(caches.default.put(cacheKey, stored).catch(() => {
            console.error(JSON.stringify({ message: "HRFCO cache write failed" }));
          }));
        } else {
          result.headers.set("Cache-Control", "no-store");
        }
        return result;
      } catch (e) {
        const upstreamStatus = e instanceof UpstreamError ? e.status : 502;
        console.error(JSON.stringify({ message: "HRFCO upstream error", status: upstreamStatus }));
        const status = upstreamStatus === 503 ? 503 : upstreamStatus === 504 ? 504 : 502;
        return respond(JSON.stringify({ error: "HRFCO water level is unavailable" }), status, { "X-Cache": "BYPASS" });
      }
    })();
}
