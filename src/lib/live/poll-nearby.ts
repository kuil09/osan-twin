// One subscription per position. Never put the coordinates or result in the
// public feed cache. A hidden tab resumes the existing deadline, not a new poll.
export function pollNearby<T>(
  {lat, lon}: { lat: number; lon: number }, receive: (data: T) => void, debounceMs = 0,
) {
  const period = 60_000;
  let due = Date.now() + debounceMs;
  let timer = 0;
  let timeout = 0;
  let current: AbortController | undefined;
  let stopped = false;

  function schedule() {
    window.clearTimeout(timer);
    if (stopped || document.hidden || current) return;
    const delay = due - Date.now();
    if (delay > 0) {
      timer = window.setTimeout(schedule, delay);
      return;
    }
    const request = new AbortController();
    current = request;
    due = Date.now() + period;
    timeout = window.setTimeout(() => request.abort(), 20_000);
    void fetch("/api/nearby", {
      method: "POST", body: new URLSearchParams({lat: String(lat), lon: String(lon)}),
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: request.signal,
    }).then(async response => {
      if (!response.ok) return;
      const data: T = await response.json();
      if (stopped || request.signal.aborted) return;
      // checked_at is the pharmacy dataset date, not a request sequence.
      receive(data);
    }).catch(() => {
      // Keep the current position's last successful snapshot until the next poll.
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
