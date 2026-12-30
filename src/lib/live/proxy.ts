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
