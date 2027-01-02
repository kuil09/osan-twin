// Nearby lists contain local schedules; only their reference data and
// notices need the network. Business clocks advance separately on device.
export const NEARBY_PERIOD = 10 * 60_000;
export function nearbyDelay(now:number, receivedAt:number) {
  const elapsed = now - receivedAt;
  // Local events and notices have a KST day boundary.
  const midnight = Math.floor((now + 9*3600_000) / 86_400_000) * 86_400_000 - 9*3600_000;
  return elapsed < 0 || receivedAt < midnight ? 0
    : Math.max(0, Math.min(NEARBY_PERIOD - elapsed, midnight + 86_400_000 - now));
}

// One subscription per position. Never put the coordinates or result in the
// public feed cache. A hidden tab resumes the existing deadline, not a new poll.
export function pollNearby<T>(
  {lat, lon}: { lat: number; lon: number }, receive: (data: T) => void, debounceMs = 0,
  onFailure?: (retry: () => void, lastReceived: string | null) => void,
  isCurrent: () => boolean = () => true,
) {
  let due = Date.now() + debounceMs;
  let timer = 0;
  let timeout = 0;
  let current: AbortController | undefined;
  let stopped = false;
  let lastReceived: string | null = null;
  let failures = 0;
  let retryAt = 0;

  function retry() {
    if (stopped || current || !failures) return;
    due = Math.max(Date.now(), retryAt);
    schedule();
  }

  function schedule() {
    window.clearTimeout(timer);
    if (stopped || document.hidden || current) return;
    const delay = due - Date.now();
    if (delay > 0) {
      timer = window.setTimeout(schedule, delay);
      return;
    }
    // A tab restored from suspension can wake before its storage event.
    if (!isCurrent()) return;
    const request = new AbortController();
    current = request;
    const started = Date.now();
    timeout = window.setTimeout(() => request.abort(), 20_000);
    void fetch("/api/nearby", {
      method: "POST", body: new URLSearchParams({lat: String(lat), lon: String(lon)}),
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: request.signal,
    }).then(async response => {
      if (!response.ok) {
        if (response.status === 429 || response.status === 503) {
          const value = response.headers?.get("retry-after")?.trim() ?? "";
          const at = /^\d+$/.test(value) ? Date.now() + Number(value)*1000 : Date.parse(value);
          retryAt = Number.isFinite(at) && at > Date.now() ? Math.min(at, Date.now()+3600_000) :
            response.status === 429 ? Date.now() + 60_000 : 0;
        }
        throw new Error("Nearby lookup failed");
      }
      const data: T = await response.json();
      if (stopped || request.signal.aborted || !isCurrent()) return;
      // checked_at is the pharmacy dataset date, not a request sequence.
      receive(data);
      const at = Date.now();
      due = at + nearbyDelay(at, started);
      failures = 0;
      retryAt = 0;
      lastReceived = new Date(Date.now()).toISOString();
    }).catch(() => {
      if (stopped) return;
      failures++;
      due = Math.max(retryAt, Date.now() + (failures === 1 ? 10_000 : failures === 2 ? 30_000 : 60_000));
      onFailure?.(retry, lastReceived);
    }).finally(() => {
      window.clearTimeout(timeout);
      current = undefined;
      schedule();
    });
  }
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", schedule);
    window.clearTimeout(timer);
    window.clearTimeout(timeout);
    current?.abort();
  };
}
