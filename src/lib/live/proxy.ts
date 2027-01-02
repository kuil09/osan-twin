const relayOrigin = "https://osan-twin-data.under-09.workers.dev";
const relayData = new Set([
  "/gbis/arrival", "/gbis/location", "/tago/location", "/tago/locations", "/tago/routes",
  "/its/traffic", "/its/events", "/its/cameras", "/airkorea", "/hrfco/waterlevel",
  "/kma/ncst", "/kma/ultrafcst", "/kma/vilage", "/nmc/clinic", "/nmc/pharmacy", "/safekorea/sms",
]);

// Only the server's own GET requests to known relay endpoints may carry a
// credential. Never copy a browser header or follow a redirect with it.
export async function providerFetch(url: string, init: RequestInit) {
  if (!url.startsWith(relayOrigin + "/")) return fetch(url, init);
  const target = new URL(url);
  const token = process.env.OSAN_RELAY_TOKEN;
  if (target.origin !== relayOrigin || !relayData.has(target.pathname) ||
      process.env.VERCEL_ENV !== "production" || process.env.VERCEL !== "1" ||
      (init.method && init.method !== "GET") || !token || !/^[0-9a-f]{64}$/.test(token)) {
    throw new Error("Relay unavailable");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token);
  try {
    return await fetch(url, {...init, headers, redirect: "error", cache: "no-store"});
  } catch {
    throw new Error("Relay request failed");
  }
}

/** Server proxy base. Empty or unset DATA_PROXY_BASE disables the proxy. */
export function dataProxyBase() {
  if (process.env.VERCEL_ENV === "preview" || (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production")) return "";
  return (process.env.DATA_PROXY_BASE ?? "").trim().replace(/\/$/, "");
}

export function proxyUrl(path: string, params: Record<string, string> = {}) {
  const base = dataProxyBase();
  if (!base) return "";
  const query = new URLSearchParams(params).toString();
  return `${base}${path}${query ? `?${query}` : ""}`;
}

/** Only the known production site may default to the shared, allowlisted
 * transit relay. An explicitly empty setting still disables the fallback. */
export function busProxyBase(host: string) {
  const configured = dataProxyBase();
  if (configured || process.env.DATA_PROXY_BASE !== undefined || process.env.VERCEL_ENV !== "production") return configured;
  return host.split(",")[0].trim().toLowerCase().replace(/:443$/, "") === "osan-twin.vercel.app"
    ? relayOrigin : "";
}
