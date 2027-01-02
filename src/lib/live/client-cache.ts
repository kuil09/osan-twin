type Entry<T> = {
  pending: Promise<T>;
  finishedAt: number | null;
  expiresAt: number;
  blockedUntil: number;
  failed: boolean;
};
const responses = new Map<string, Entry<unknown>>();
const cooldown = 30_000;

function retryAfter(response: Response) {
  if (response.status !== 429 && response.status !== 503) return 0;
  const raw = response.headers?.get("Retry-After")?.trim();
  if (!raw) return 0;
  const now = Date.now();
  const until = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw);
  return Number.isFinite(until) && until > now ? until : 0;
}

// Only public same-origin feeds belong here. Deadlines belong to the shared
// request, even if its last consumer unmounts before the response arrives.
export function cachedRequest<T>(url: string, ttlMs: number, options: {
  timeoutMs?: number;
  cache?: RequestCache;
  retryMs?: number;
  expiresAt?: (value: T, at: number) => number;
} = {}): Readonly<Entry<T>> {
  const hit = responses.get(url);
  const now = Date.now();
  if (hit && (hit.finishedAt === null ||
      (now < hit.expiresAt && (hit.failed || now - hit.finishedAt < ttlMs)))) return hit as Entry<T>;

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  const pending = fetch(url, {signal:controller.signal, ...(options.cache && {cache:options.cache})}).then(response => {
    if (!response.ok) {
      entry.blockedUntil = retryAfter(response);
      throw new Error(`Feed HTTP ${response.status}`);
    }
    return response.json() as Promise<T>;
  }).then(value => {
    if (controller.signal.aborted || value == null) throw new Error("No valid feed");
    const at = Date.now();
    // Public directory responses can carry an absolute Seoul-day, record
    // or shared-cache deadline. A late packet must not restart the TTL.
    const limit=(value as {validUntil?:unknown}).validUntil;
    const until=typeof limit==="number" && Number.isSafeInteger(limit) ? limit : Infinity;
    if (until<=at) throw new Error("Feed expired in transit");
    const deadline = options.expiresAt?.(value, at);
    entry.finishedAt = at;
    entry.expiresAt = Math.min(until,at + ttlMs,deadline != null && Number.isFinite(deadline) ? deadline : Infinity);
    return value;
  }).catch(error => {
    entry.failed = true;
    entry.finishedAt = Date.now();
    // Reuse the *failure*, never an older success. A remount gets an explicit
    // error immediately without issuing another automatic request.
    entry.expiresAt = Math.max(entry.blockedUntil, entry.finishedAt + Math.min(options.retryMs ?? cooldown, cooldown));
    throw error;
  }).finally(() => globalThis.clearTimeout(timeout));
  const entry: Entry<T> = { pending, finishedAt: null, expiresAt: 0, blockedUntil: 0, failed: false };
  responses.delete(url);
  responses.set(url, entry);
  // Bound retained bus route combinations without evicting in-flight calls.
  if (responses.size > 32) {
    for (const [key, item] of responses) {
      if (item.finishedAt !== null) responses.delete(key);
      if (responses.size <= 32) break;
    }
  }
  return entry;
}

export function cachedJson<T>(url: string, ttlMs: number, timeoutMs=20_000): Promise<T> {
  return cachedRequest<T>(url, ttlMs, {timeoutMs}).pending;
}

// Explicit retries bypass partial payloads and soft failures. They still
// join existing requests and honor a server's Retry-After deadline.
export function invalidateJson(url: string) {
  const entry = responses.get(url);
  if (entry?.finishedAt != null && Date.now() >= entry.blockedUntil) responses.delete(url);
}

export function pollJson<T>(url: string, ttlMs: number, receive: (data: T | null) => void,
  retryMs = ttlMs, incomplete?: (value: T) => boolean, refreshBy?: (value: T) => number, timeoutMs?:number,
  onExpired?: () => void) {
  let timer = 0;
  let stopped = false;
  let loading = false;
  let due = 0, validUntil = Infinity;
  const refresh = () => {
    window.clearTimeout(timer);
    if (stopped || loading || document.visibilityState !== "visible") return;
    const remaining = due - Date.now();
    if (remaining > 0) {
      timer = window.setTimeout(refresh, Math.min(remaining, 2_147_483_647));
      return;
    }
    // Clear date-sensitive details while the replacement is in flight, also
    // when resuming a tab that slept through the Seoul midnight deadline.
    if (Date.now()>=validUntil) {
      validUntil=Infinity;
      onExpired?.();
    }
    loading = true;
    const entry = cachedRequest<T>(url, ttlMs, {timeoutMs, retryMs, expiresAt(value, at) {
      let deadline = at + (incomplete?.(value) ? Math.min(retryMs, ttlMs) : ttlMs);
      // A past source deadline must not turn an unavailable feed into a tight loop.
      const by = refreshBy?.(value);
      if (by != null && Number.isFinite(by)) deadline = Math.min(deadline, Math.max(at + retryMs, by));
      return deadline;
    }});
    void entry.pending.catch(() => null).then(value => {
      loading = false;
      if (stopped || document.visibilityState !== "visible") return;
      const at = entry.finishedAt ?? Date.now();
      due = value == null
        ? entry.blockedUntil ? entry.expiresAt : Math.max(entry.expiresAt, at + retryMs)
        : Math.min(at + ttlMs, entry.expiresAt);
      const expiry = (value as {validUntil?:number}|null)?.validUntil;
      if (expiry!=null && Number.isSafeInteger(expiry)) validUntil=expiry;
      receive(value);
      refresh();
    });
  };
  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}
