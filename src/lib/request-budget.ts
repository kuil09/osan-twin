import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";

// The edge handles floods before invocation. Limit sustained work separately
// inside a warm function. No reads from a DB, no attacker-selected bucket keys.
// A shared Wi-Fi group can open the map together without paying a per-user tax.
const limits = {
  nearby: { burst: 120, perMinute: 12, total: 600 },
  report: { burst: 6, perMinute: 4, total: 24 },
  usage: { burst: 120, perMinute: 30, total: 600 },
  arrivals: { burst: 180, perMinute: 60, total: 1200 },
  buses: { burst: 120, perMinute: 40, total: 600 },
  cameras: { burst: 120, perMinute: 24, total: 600 },
} as const;
type Lane = keyof typeof limits;
type Bucket = { remaining: number; at: number };
type State = { minute: number; count: number; clients: Map<string, Bucket> };
const lanes = new Map<Lane,State>();
const minute = 60_000;
const lifetime = 10 * minute;
const maxClients = 2048;
let salt: Buffer | undefined;
let starts = 0;

function reset() {
  for (const lane of lanes.values()) lane.clients.clear();
  salt?.fill(0);
  salt = undefined;
}

// Never trust a visitor-supplied forwarding header on other deployments.
// No IP or hash is sent to the database, a provider or an application log.
// The random key is local, rotated and discarded with the in-memory counts.
function clientKey(request: Request, now: number) {
  if (process.env.VERCEL !== "1") return;
  const ip = request.headers.get("x-vercel-forwarded-for");
  if (!ip || ip.length > 45 || !isIP(ip)) return;
  if (!salt || now >= starts + lifetime || now < starts) {
    reset();
    starts = now;
    const current = salt = randomBytes(32);
    setTimeout(() => { if (salt === current) reset(); }, lifetime).unref();
  }
  return createHmac("sha256",salt).update(ip).digest("base64url").slice(0,22);
}

function busy(waitMs: number) {
  return new Response(null, {status:429, headers:{
    "Cache-Control": "private, no-store",
    "Retry-After": String(Math.max(1, Math.ceil(waitMs / 1000))),
  }});
}

export function overBudget(request: Request, lane: Lane) {
  const now = Date.now();
  const key = clientKey(request, now);
  const {burst,perMinute,total} = limits[lane];
  const tick = Math.floor(now / minute);
  let state = lanes.get(lane);
  if (!state) {
    state = {minute: tick, count: 0, clients: new Map()};
    lanes.set(lane,state);
  }
  if (state.minute !== tick) {
    state.minute = tick;
    state.count = 0;
  }
  if (state.count >= total) return busy((tick + 1) * minute - now);
  if (key) {
    const bucket = state.clients.get(key) ?? {at:now, remaining:burst};
    const interval = minute / perMinute;
    const credit = Math.min(burst, bucket.remaining + Math.max(0, now - bucket.at) / interval);
    if (credit < 1) return busy((1 - credit) * interval);
    if (state.clients.size >= maxClients && !state.clients.has(key)) {
      const oldest = state.clients.keys().next().value;
      if (oldest) state.clients.delete(oldest);
    }
    state.clients.set(key,{at: now, remaining:credit-1});
  }
  state.count++;
}

// HTTP transfer encoding can omit a length. Bound bytes as they arrive,
// before parsing, and discard the rest without buffering it in the function.
export async function smallBody(request: Request, maxBytes: number) {
  if (!request.body || request.headers.has("content-encoding")) return null;
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) return null;
  const reader = request.body.getReader();
  const body = new Uint8Array(maxBytes);
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) {
        if (length !== null && Number(length) !== size) return null;
        return new TextDecoder("utf-8",{fatal:true}).decode(body.subarray(0,size));
      }
      if (size + value.byteLength > maxBytes) {
        void reader.cancel().catch(()=>{});
        return null;
      }
      body.set(value,size);
      size += value.byteLength;
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
