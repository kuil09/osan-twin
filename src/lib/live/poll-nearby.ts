// One subscription per position. Never put the coordinates or result in the
// public feed cache. A hidden tab resumes the existing deadline, not a new poll.
export function pollNearby<T>(
  {lat, lon}: { lat: number; lon: number }, receive: (data: T) => void, debounceMs = 0,
  onFailure?: (retry: () => void, lastReceived: string | null) => void,
  isCurrent: () => boolean = () => true,
) {
  const period = 60_000;
  let due = Date.now() + debounceMs;
  let timer = 0;
  let timeout = 0;
  let current: AbortController | undefined;
  let stopped = false;
  let lastReceived: string | null = null;
  let failures = 0;

  function retry() {
    if (stopped || current || !failures) return;
    due = Date.now();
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
    due = Date.now() + period;
    timeout = window.setTimeout(() => request.abort(), 20_000);
    void fetch("/api/nearby", {
      method: "POST", body: new URLSearchParams({lat: String(lat), lon: String(lon)}),
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: request.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Nearby lookup failed");
      const data: T = await response.json();
      if (stopped || request.signal.aborted || !isCurrent()) return;
      // checked_at is the pharmacy dataset date, not a request sequence.
      receive(data);
      failures = 0;
      lastReceived = new Date(Date.now()).toISOString();
    }).catch(() => {
      if (stopped) return;
      failures++;
      due = Date.now() + (failures === 1 ? 10_000 : failures === 2 ? 30_000 : period);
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
