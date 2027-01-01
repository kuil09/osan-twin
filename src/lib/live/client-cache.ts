type Entry = { pending: Promise<unknown>; finishedAt: number | null; retryAt?: number };
const responses = new Map<string, Entry>();

// Only public, same-origin feeds belong here. Keep in-flight requests across
// Strict Mode replays and quick switches between the map and home screen.
export function cachedJson<T>(url: string, ttlMs: number, timeoutMs=20_000): Promise<T> {
  const hit = responses.get(url);
  if (hit && (hit.finishedAt === null || (Date.now() - hit.finishedAt < ttlMs && (hit.retryAt == null || Date.now() < hit.retryAt)))) {
    return hit.pending as Promise<T>;
  }
  // Do not pin an unresolved request forever across tabs within the app.
  const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  const pending = fetch(url, {signal}).then(response => {
    if (!response.ok) throw new Error(`Feed HTTP ${response.status}`);
    return response.json() as Promise<T>;
  }).then(value => {
    entry.finishedAt = Date.now();
    return value;
  }).catch(error => {
    responses.delete(url);
    throw error;
  });
  const entry: Entry = { pending, finishedAt: null };
  responses.delete(url);
  responses.set(url, entry);
  // Bound retained bus route combinations without evicting in-flight calls.
  if (responses.size > 32) {
    for (const [key, item] of responses) {
      if (item.finishedAt !== null) responses.delete(key);
      if (responses.size <= 32) break;
    }
  }
  return pending;
}

// A manual retry must bypass partial payloads without forking a request
// already in progress in another panel.
export function invalidateJson(url: string) {
  if (responses.get(url)?.finishedAt != null) responses.delete(url);
}

// Resume at the original expiry, even when joining another view's request.
export function pollJson<T>(url: string, ttlMs: number, receive: (data: T | null) => void,
  retryMs = ttlMs, incomplete?: (value: T) => boolean, refreshBy?: (value: T) => number, timeoutMs?:number) {
  let timer = 0;
  let stopped = false;
  let loading = false;
  let due = 0;
  const refresh = () => {
    window.clearTimeout(timer);
    if (stopped || loading || document.visibilityState !== "visible") return;
    const remaining = due - Date.now();
    if (remaining > 0) {
      timer = window.setTimeout(refresh, remaining);
      return;
    }
    loading = true;
    void cachedJson<T>(url, ttlMs, timeoutMs).catch(() => null).then(value => {
      if (stopped) return;
      loading = false;
      const entry = responses.get(url);
      if (value == null) {
        due = Date.now() + retryMs;
      } else {
        const at = entry?.finishedAt ?? Date.now();
        // Partial JSON is useful immediately, but must not remain fresh for
        // the entire normal TTL when a consumer remounts or the tab wakes.
        const early = incomplete?.(value);
        due = at + (early ? Math.min(retryMs, ttlMs) : ttlMs);
        // Some feeds expire at the source, even after a very recent fetch.
        // A past deadline must not turn an unavailable feed into a tight loop.
        if (refreshBy) due = Math.min(due, Math.max(at + retryMs, refreshBy(value)));
        if (entry && due < at + ttlMs) entry.retryAt = due;
      }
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
