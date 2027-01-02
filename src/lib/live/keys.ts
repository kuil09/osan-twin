function env(name: string) {
  // Remote builds never use a direct key, including a preview with inherited settings.
  // A missing relay must never multiply the allowance per server instance.
  if (process.env.VERCEL === "1" || ["production","preview"].includes(process.env.VERCEL_ENV ?? "")) return "";
  return (process.env[name] ?? "").trim();
}

/** Direct data.go.kr calls. Local operations only. */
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
