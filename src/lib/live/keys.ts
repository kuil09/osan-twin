function env(name: string) {
  // Production transit, water, weather and health use the metered relay.
  // A missing relay must never multiply the allowance per server instance.
  if (process.env.VERCEL_ENV === "production") return "";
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
