import { providerFetch } from "@/lib/live/proxy";

export function sanitizeError(message: unknown, ...secrets: string[]) {
  let text = String(message ?? "");
  for (const secret of secrets) {
    if (!secret) continue;
    text = text.split(secret).join("[KEY]");
    text = text.split(encodeURIComponent(secret)).join("[KEY]");
  }
  text = text.replace(/(serviceKey|authKey|apiKey|ServiceKey)=[^&\s]+/gi, "$1=[KEY]");
  text = text.replace(/(api\.hrfco\.go\.kr\/)[^/\s]+/gi, "$1[KEY]");
  text = text.replace(/https?:\/\/\S+/g, "[URL]");
  return text.slice(0, 200);
}

export async function fetchText(url: string, timeoutMs = 15000) {
  const response = await providerFetch(url, {
    headers: {
      "User-Agent": "osan-twin/0.1 (independent civic viewer)",
      "Accept-Language": "ko-KR,ko;q=0.9",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
}

/** Keep the body on gateway errors so result codes such as 22 and 30 can be read. */
export async function fetchGatewayText(url: string, timeoutMs = 15000) {
  const response = await providerFetch(url, {
    headers: {
      "User-Agent": "osan-twin/0.1 (independent civic viewer)",
      "Accept-Language": "ko-KR,ko;q=0.9",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, text, headers: response.headers };
}

export async function fetchJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text) as T;
}
