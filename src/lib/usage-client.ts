import {
  isDetailMenu, isUsageEvent, maxInBatch, maxPerMetric, usageConsent, usageDetailConsent,
  type DetailMenu, type Metric, type UsageEvent,
} from "@/lib/usage";

const keys = {statistics:"osan:statistics:v1", detail:"osan:statistics:v2", marketing:"osan:marketing:v1"};
const lastDay = "osan:statistics:last-day";
const change = "osan:privacy-change";
export type Purpose = keyof typeof keys;

const disabled = new Set<Purpose>();
const pending = new Map<AbortController,boolean>();
const queued = new Map<Metric,number>();
let size = 0;
let batch: ReturnType<typeof setTimeout> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: number | undefined;
let segment = 0, elapsed = 0, generation = 0;
let measuring = false;

export function allowed(purpose: Purpose): boolean {
  if (disabled.has(purpose) || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(keys[purpose]) === "yes" &&
      (purpose !== "detail" || allowed("statistics"));
  } catch { return false; }
}

function discard() {
  generation++;
  clearTimeout(batch);
  clearTimeout(timer);
  batch = timer = running = undefined;
  size = segment = elapsed = 0;
  measuring = false;
  queued.clear();
  for (const [controller,detail] of pending) {
    if (detail || !allowed("statistics")) {
      controller.abort();
      pending.delete(controller);
    }
  }
}

export function subscribe(notify: () => void) {
  function sync(e: Event) {
    const storage = e as StorageEvent;
    // Revocation must invalidate a pending share callback even if consent
    // has already been granted again by another tab.
    if (!allowed("detail") || (e.type === "storage" && storage.newValue !== "yes" &&
      (!storage.key || storage.key === keys.detail || storage.key === keys.statistics))) discard();
    notify();
  }
  window.addEventListener(change,sync);
  window.addEventListener("storage",sync);
  window.addEventListener("pageshow",sync);
  return () => {
    window.removeEventListener(change,sync);
    window.removeEventListener("storage",sync);
    window.removeEventListener("pageshow",sync);
  };
}

export function saveChoice(purpose: Purpose, enabled: boolean) {
  if (purpose === "detail" && enabled && !allowed("statistics")) return false;
  try {
    const store = window.localStorage;
    // A basic grant must never reactivate a leftover extended grant.
    if (purpose === "statistics" && (!enabled || !allowed("statistics"))) {
      store.removeItem(keys.detail);
      store.removeItem(lastDay);
    }
    if (!enabled && purpose === "detail") {
      store.removeItem(keys.detail);
      store.removeItem(lastDay);
    }
    if (enabled) store.setItem(keys[purpose],"yes");
    else store.removeItem(keys[purpose]);
    disabled.delete(purpose);
    return true;
  } catch {
    disabled.add(purpose);
    return false;
  } finally {
    if (!allowed("detail")) discard();
    window.dispatchEvent(new Event(change));
  }
}

function send(body: string, detail: boolean, leaving = false) {
  if (!allowed(detail ? "detail" : "statistics")) return;
  const controller = new AbortController();
  pending.set(controller,detail);
  void fetch("/api/usage", {
    method:"POST", mode:"same-origin", credentials:"omit", cache:"no-store",
    referrerPolicy:"no-referrer", redirect:"error", keepalive:leaving,
    headers:{"Content-Type":"text/plain", "X-Osan-Consent":detail ? usageDetailConsent : usageConsent},
    body, signal:controller.signal,
  }).catch(()=>{}).finally(()=>pending.delete(controller));
}

function flush(leaving = false) {
  clearTimeout(batch);
  batch = undefined;
  if (!size) return;
  if (!allowed("detail")) return discard();
  const body = [...queued.keys()].sort().map(k=>k+":"+queued.get(k)).join(",");
  queued.clear();
  size = 0;
  send(body,true,leaving);
}

function add(code: Metric) {
  const n = queued.get(code) ?? 0;
  if (size >= maxInBatch || n >= maxPerMetric) return false;
  queued.set(code,n+1);
  size++;
  if (batch === undefined) batch = setTimeout(flush,5000);
  return true;
}

export function recordUsage(event: UsageEvent | DetailMenu) {
  if ((!isUsageEvent(event) && !isDetailMenu(event)) || !allowed("statistics") ||
    document.visibilityState !== "visible") return;
  if (!allowed("detail")) {
    if (isUsageEvent(event)) send(event,false);
    return;
  }
  if (event === "pageview") {
    if (measuring) return;
    measuring = true;
    // Keep the view and its one coarse source in the same request.
    if (size > maxInBatch-3) flush();
    add("pageview");
    add("view2");
    add(entrySource());
    trackDay();
    resume();
    return;
  }
  add(event);
}

// At most one successful use for each explicit opening. An old share result
// cannot be counted after withdrawal, re-grant or a previously declined open.
export function startUsageAction(kind:"share"|"route") {
  const active = allowed("detail") && document.visibilityState === "visible" &&
    add(kind === "share" ? "share_open" : "route_open");
  const started = generation;
  let done = false;
  return () => {
    if (!active || done || generation !== started || !allowed("detail")) return;
    done = true;
    add(kind === "share" ? "share_used" : "route_go");
    if (document.visibilityState !== "visible") flush(true);
  };
}

function entrySource(): Metric {
  try {
    // A shared venue is removed from the address bar during hydration.
    const initial = performance.getEntriesByType("navigation")[0]?.name || location.href;
    const code = new URL(initial).searchParams.get("place");
    if (code && /^[a-z_-]+-[a-z0-9]{14}$/.test(code)) return "from_share";
    if (!document.referrer) return "from_direct";
    const ref = new URL(document.referrer);
    if (ref.origin === location.origin) return "from_self";
    if (/(^|\.)(google\.(com|co\.kr)|search\.naver\.com|search\.daum\.net|bing\.com|duckduckgo\.com)$/.test(ref.hostname)) return "from_search";
    if (/(^|\.)(kakao\.com|instagram\.com|threads\.(net|com)|facebook\.com|youtube\.com|x\.com|t\.co|twitter\.com|band\.us|blog\.naver\.com|cafe\.naver\.com)$/.test(ref.hostname)) return "from_social";
    return "from_other";
  } catch { return "from_direct"; }
}

// Only a Korean calendar day is kept locally. The date itself is never sent.
// Serialize competing first opens where Web Locks is available.
function trackDay() {
  const started = generation;
  const today = Math.floor((Date.now()+9*3600_000)/86_400_000);
  const mark = () => {
    if (started !== generation || !allowed("detail")) return;
    try {
      const storage = window.localStorage;
      const prior = Number(storage.getItem(lastDay));
      if (prior === today) return;
      const returning = Number.isInteger(prior) && prior > today-90 && prior < today;
      if (add(returning ? "day_back" : "day_first")) storage.setItem(lastDay,String(today));
    } catch { /* No identifier or fallback storage. */ }
  };
  if (typeof navigator !== "undefined" && navigator.locks) {
    void navigator.locks.request(lastDay, mark).catch(mark);
  } else mark();
}

// Count threshold crossings, not heartbeats. Timers only run for visible
// documents that were already enrolled on the first visible paint.
const steps = [10_000,60_000];
function advance() {
  clearTimeout(timer);
  timer = undefined;
  if (!measuring || running === undefined) return;
  if (!allowed("detail")) return discard();
  const now = performance.now();
  elapsed += Math.max(0,now-running);
  running = now;
  while (segment < steps.length && elapsed >= steps[segment]) {
    add(segment++ === 0 ? "sec10" : "sec60");
  }
  if (segment < steps.length) {
    timer = setTimeout(advance,Math.ceil(steps[segment]-elapsed));
  } else running = undefined;
}

function resume() {
  if (!allowed("detail")) return discard();
  if (!measuring || running !== undefined || segment >= steps.length) return;
  running = performance.now();
  advance();
}

export function watchUsage(once: {current:boolean}) {
  function hide() {
    advance();
    clearTimeout(timer);
    timer = running = undefined;
    flush(true);
  }
  function visible() {
    if (document.visibilityState !== "visible") return hide();
    if (!once.current) {
      once.current = true;
      recordUsage("pageview");
    } else resume();
  }
  visible();
  document.addEventListener("visibilitychange",visible);
  window.addEventListener("pagehide",hide);
  window.addEventListener("pageshow",visible);
  const stop = subscribe(()=>{});
  return () => {
    document.removeEventListener("visibilitychange",visible);
    window.removeEventListener("pagehide",hide);
    window.removeEventListener("pageshow",visible);
    stop();
  };
}
