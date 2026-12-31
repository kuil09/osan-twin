import { observation } from "./water-reading";

export const SAFETY_BOARD = "https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y";
export const SAFETY_SOURCE = "행정안전부 긴급재난문자";
export const MESSAGE_WINDOW = 86_400_000;
export const FEED_WINDOW = 360_000;

type Notice = {
  id: string; createdAt: string; message: string;
  region: string; level: string; category: string;
};
export type SafetyPage = {
  source: string; url: string; fetchedAt: string;
  partial: true; unavailable: false; messages: Notice[];
};

function field(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && value.trim().length > 0;
}

// Revalidate both clocks on every read. An incomplete or unexpected response
// must never look like a successful empty result. The text is not transformed.
export function safetyPage(input: unknown, now = Date.now()): SafetyPage | null {
  const body = input as Partial<SafetyPage> | null;
  if (!body || body.partial !== true || body.unavailable !== false ||
      body.source !== SAFETY_SOURCE || body.url !== SAFETY_BOARD ||
      !Array.isArray(body.messages) || body.messages.length > 100) return null;
  const at = observation(body.fetchedAt);
  if (!at || !at.endsWith("Z")) return null;
  const stamp = Date.parse(at);
  if (stamp > now || now - stamp >= FEED_WINDOW) return null;
  const seen = new Set<string>();
  const messages: Notice[] = [];
  for (const row of body.messages) {
    if (!row || !field(row.id, 22) || !/^\d+$/.test(row.id) || seen.has(row.id) ||
        !field(row.region, 4000) || !field(row.message, 4000) ||
        !field(row.level, 100) || !field(row.category, 100)) return null;
    const { id, region, message, level, category } = row;
    const createdAt = observation(row.createdAt);
    if (!createdAt || !createdAt.endsWith("+09:00") || Date.parse(createdAt) > stamp ||
        !region.split(/[,;\n]/).some(part => /^(경기도\s+)?오산시(\s+(전체|전역))?$/.test(part.trim()))) return null;
    seen.add(id);
    if (Date.parse(createdAt) <= now - MESSAGE_WINDOW) continue;
    messages.push({ id, createdAt, region, message, level, category });
  }
  messages.sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { fetchedAt: at, source: SAFETY_SOURCE, url: SAFETY_BOARD, unavailable: false, partial: true, messages };
}
