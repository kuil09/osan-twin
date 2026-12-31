// Fixed vocabulary only. Never pass an object, URL, location, label or identifier.
export const usageEvents = [
  "pageview", "map", "bus", "traffic", "news", "today", "apply", "changes", "cameras", "station",
] as const;
export type UsageEvent = typeof usageEvents[number];

export function isUsageEvent(value: unknown): value is UsageEvent {
  return typeof value === "string" && usageEvents.some(name => name === value);
}

export const usageConsent = "statistics-v1";
