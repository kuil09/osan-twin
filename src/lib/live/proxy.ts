/** Keyless proxy base. Empty or unset DATA_PROXY_BASE disables the proxy. */
export function dataProxyBase() {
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
    ? "https://osan-twin-data.under-09.workers.dev" : "";
}
