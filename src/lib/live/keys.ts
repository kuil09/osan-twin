function env(name: string) {
  return (process.env[name] ?? "").trim();
}

/** Direct data.go.kr calls. Unused while DATA_PROXY_BASE is set. */
export function dataGoKrKey() {
  return env("DATA_GO_KR_KEY") || env("GBIS_API_KEY");
}

export function gbisKey() {
  return env("GBIS_API_KEY") || env("DATA_GO_KR_KEY");
}

export function airKoreaKey() {
  return env("AIRKOREA_API_KEY") || env("DATA_GO_KR_KEY");
}

export function kmaKey() {
  return env("KMA_APIHUB_KEY") || env("KMA_AUTHKEY");
}

export function itsKey() {
  return env("ITS_API_KEY");
}

export function hrfcoKey() {
  return env("HRFCO_API_KEY");
}

export function safeKoreaKey() {
  return env("SAFEKOREA_API_KEY");
}
