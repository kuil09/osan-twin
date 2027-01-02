// Fixed vocabulary only. Never pass an object, URL, location, label or identifier.
export const usageEvents = [
  "pageview", "map", "bus", "traffic", "news", "today", "apply", "changes", "cameras", "station",
] as const;
export type UsageEvent = typeof usageEvents[number];

export function isUsageEvent(value: unknown): value is UsageEvent {
  return typeof value === "string" && usageEvents.some(name => name === value);
}

export const usageConsent = "statistics-v1";

export const usageDetailConsent = "statistics-v2";
export const detailMenus = [
  "officials", "pay", "jobs", "services", "benefits", "schools", "rentals", "videos", "pins",
] as const;
export type DetailMenu = typeof detailMenus[number];

export function isDetailMenu(value: unknown): value is DetailMenu {
  return detailMenus.some(name => name === value);
}

export const detailEvents = [
  ...usageEvents, ...detailMenus,
  "view2", "day_first", "day_back", "sec10", "sec60",
  "from_direct", "from_search", "from_social", "from_share", "from_other", "from_self",
  "share_open", "share_used", "route_open", "route_go",
] as const;
export type Metric = typeof detailEvents[number];
export const maxBatchBytes = 448;
export const maxInBatch = 32;
export const maxPerMetric = 15;

// A canonical, unordered histogram. Never accept arbitrary labels, ids,
// referrers, timestamps or an ordered click stream.
export function parseUsageBatch(body: string) {
  if (!body || body.length > maxBatchBytes) return null;
  const counts = new Map<Metric,number>();
  let prior = "", sum = 0, sources = 0;
  for (const pair of body.split(",")) {
    const match = /^([a-z0-9_]+):([1-9]|1[0-5])$/.exec(pair);
    if (!match || match[1] <= prior) return null;
    const key = match[1] as Metric;
    const n = Number(match[2]);
    sum += n;
    if (!detailEvents.includes(key) || sum > maxInBatch || n > maxPerMetric) return null;
    if (key.startsWith("from_")) sources += n;
    if ((key === "sec10" || key === "sec60") && n > 1) return null;
    prior = key;
    counts.set(key,n);
  }
  if (sources > 1 || sources !== (counts.get("view2") ?? 0) ||
      sources !== (counts.get("pageview") ?? 0) ||
      (counts.get("day_first") ?? 0) + (counts.get("day_back") ?? 0) > 1) return null;
  return counts;
}
