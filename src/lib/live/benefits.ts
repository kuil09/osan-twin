import { providerJson, providerKey } from "./provider-request";
import { benefitExpiresAt, benefits, type BenefitsFeed, type BenefitUpdate } from "../benefits";
import { cached } from "./cache";
import { directoryRead, directoryExpiry, fallbackExpiry, withinDirectoryDeadline } from "./public-directory";
import { seoulDay } from "../service-day";

const successMs = 12 * 60 * 60 * 1000;
export const retryMs = 5 * 60 * 1000;

function clean(raw: unknown, maximum: number) {
  if (typeof raw !== "string") return "";
  const s = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (s.length > maximum || /[<>@]|https?:|www\.|\b01[016789][ .-]?\d{3,4}[ .-]?\d{4}\b|[가-힣][○*][가-힣]/i.test(s)) return "";
  return s;
}

// Only attach supplementary fields to a reviewed ID. Eligibility, application
// links and date-specific restrictions remain part of the editorial record.
export function benefitUpdate(id: string, payload: unknown): BenefitUpdate {
  const data = payload as { matchCount?: number; data?: Record<string, unknown>[] } | null;
  const row = data?.data?.[0];
  const updated = clean(row?.수정일시, 10);
  if (!row || data?.matchCount !== 1 || !Array.isArray(data.data) || data.data.length !== 1 ||
      row.서비스ID !== id || !/^\d{4}-\d\d-\d\d$/.test(updated) ||
      !Number.isFinite(Date.parse(updated)) || new Date(updated).toISOString().slice(0, 10) !== updated) {
    throw Error("Unexpected benefit record");
  }
  const lines = typeof row.구비서류 === "string" ? row.구비서류.split(/\r?\n|<br\s*\/?>/i) : [];
  const documents = [...new Set(lines.map(line =>
    clean(line.replace(/^\s*(?:[-•○ㅇ]|\d{1,2}[.)])\s*/, ""), 280)
      .replace("국가요공자증", "국가유공자증")
  ).filter(text => text && !/^(?:구비서류|해당|별도|제출서류)?(?:사항)?(?:없음|불필요|없습니다\.?)$|^[-.]+$/.test(text.replaceAll(" ", ""))))];
  const deadline = clean(row.신청기한, 130);
  // A generic '상시' does not supersede the birth year or accident date limit.
  return { id, updated, documents, ...(!deadline || /^(상시|수시|해당없음|별도문의|접수기관)/.test(deadline.replaceAll(" ", "")) ? {} : { deadline }) };
}

async function lookup(id: string, key: string) {
  const load = async () => {
    const url = new URL("https://api.odcloud.kr/api/gov24/v3/serviceDetail");
    url.search = new URLSearchParams({
      page: "1", perPage: "1", returnType: "JSON", "cond[서비스ID::EQ]": id,
    }).toString();
    const item = await providerJson("gov24", "serviceDetail", url, {
      headers: { Authorization: "Infuser " + decodeURIComponent(key) },
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(4000),
    }, async response => {
      const raw = await response.text();
      if (raw.length > 200_000) throw Error("Unexpected benefit size");
      return JSON.parse(raw);
    });
    return { item: benefitUpdate(id, item), at: Date.now() };
  };
  // In production the complete, sanitized group has one shared expiry.
  return process.env.VERCEL_ENV === "production" ? load() : cached("gov24:detail:" + id, successMs, load);
}

async function collect(key: string): Promise<BenefitsFeed> {
  const items: BenefitUpdate[] = [];
  const times: number[] = [];
  let failed: unknown;
  // Every user gets the same group. Opening an individual card never sends
  // the server an indication of household status or health conditions.
  for (let i = 0; i < benefits.length; i += 3) {
    const batch = await Promise.all(benefits.slice(i, i + 3).map(({ id }) =>
      lookup(id, key).catch(error => { failed ??= error; return null; })
    ));
    for (const row of batch) if (row) {
      items.push(row.item);
      times.push(row.at);
    }
  }
  if (!items.length && process.env.VERCEL_ENV === "production") throw failed ?? Error("No benefit records");
  return { items, checkedAt: times.length ? new Date(Math.min(...times)).toISOString() : null, partial: items.length !== benefits.length };
}

function readGroup(day: string, key: string) {
  return directoryRead("benefits",day,()=>collect(key),data=>data.partial);
}

export async function refreshBenefits(day: string) {
  const key = providerKey(process.env.ODCLOUD_SERVICE_KEY);
  if (!key) return "missing";
  const data = await readGroup(day,key);
  return !data ? "waiting" : data.partial ? "partial" : "ok";
}

export async function benefitsFeed(): Promise<BenefitsFeed> {
  const fallback = { items: [], checkedAt: null, partial: true };
  const key = providerKey(process.env.ODCLOUD_SERVICE_KEY);
  if (!key) return fallback;
  if (process.env.VERCEL_ENV !== "production") return cached("gov24:public", retryMs, () => collect(key));
  const day = seoulDay(new Date()).date;
  const data = await withinDirectoryDeadline(readGroup(day,key),true);
  const now = Date.now(), today = seoulDay(new Date(now)).date;
  const result = data && today===day ? data : fallback;
  const expires = result===data ? directoryExpiry(result) : fallbackExpiry("benefits",today,now);
  return {...result, validUntil:Math.min(expires,benefitExpiresAt(result,now))};
}

export function feedTtl(feed: BenefitsFeed) {
  const now = Date.now();
  const remaining = benefitExpiresAt(feed,now)-now;
  return Math.floor(Math.max(0, Math.min(feed.partial ? retryMs : successMs, remaining)) / 1000);
}
