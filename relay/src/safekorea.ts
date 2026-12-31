// DSSP-IF-00247. No binding or credential is provisioned in this project.
export type SafetyEnv = {
  SAFEKOREA_CACHE?: DurableObjectNamespace;
  SAFEKOREA_API_KEY?: string;
  SAFEKOREA_ENABLED?: string;
  SAFEKOREA_APPROVED_DAILY?: string;
  SAFEKOREA_DAILY_CAP?: string;
  SAFEKOREA_COST?: string;
};

const TTL = 300_000;
const DAY = 86_400_000;
const kst = (ms: number) => new Date(ms + 9 * 3600_000).toISOString();

export function safetyConfig(env: SafetyEnv) {
  const key = env.SAFEKOREA_API_KEY;
  const approved = env.SAFEKOREA_APPROVED_DAILY;
  const cap = env.SAFEKOREA_DAILY_CAP;
  if (env.SAFEKOREA_ENABLED !== "true" || env.SAFEKOREA_COST !== "confirmed-free" ||
      !key || /\s/.test(key) || !approved || !/^[1-9]\d{0,8}$/.test(approved) ||
      !cap || !/^[1-9]\d{0,2}$/.test(cap) || +cap > Math.min(+approved, DAY / TTL)) return null;
  return { key, cap: +cap };
}

type Message = {
  id: string; createdAt: string; message: string; region: string; category: string; level: string;
};
export function safetyFeed(messages: Message[] = [], fetchedAt: string | null = null) {
  return {
    messages, fetchedAt, unavailable: !fetchedAt, partial: true,
    source: "행정안전부 긴급재난문자",
    url: "https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y",
  };
}

function field(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid field");
  return value;
}

function parse(row: Record<string, unknown>, now: number): Message | null {
  const id = Number.isSafeInteger(row.SN) ? String(row.SN) : field(row.SN, 22);
  const region = field(row.RCPTN_RGN_NM, 4000);
  const created = field(row.CRT_DT, 50);
  if (!/^\d{1,22}$/.test(id) || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(created)) {
    throw new Error("Invalid serial or time");
  }
  const local = created.replace(" ", "T");
  const createdAt = local + "+09:00";
  const stamp = Date.parse(createdAt);
  if (!Number.isFinite(stamp) || kst(stamp).slice(0, 19) !== local) throw new Error("Invalid time");
  if (stamp > now || stamp <= now - DAY ||
      !region.split(/[,;\n]/).some(part => /^(경기도\s+)?오산시(\s+(전체|전역))?$/.test(part.trim()))) return null;
  return { id, createdAt, region, message: field(row.MSG_CN, 4000),
    level: field(row.EMRG_STEP_NM, 100), category: field(row.DST_SE_NM, 100) };
}

async function readMessages(key: string, now: number) {
  const url = new URL("https://www.safetydata.go.kr/V2/api/DSSP-IF-00247");
  url.search = new URLSearchParams({
    serviceKey: key, pageNo: "1", numOfRows: "100", returnType: "json",
    crtDt: kst(now - DAY).slice(0, 10).replaceAll("-", ""), rgnNm: "오산시",
  }).toString();
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
  if (!response.ok || !response.body) throw new Error("Unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 1_048_576) {
      await reader.cancel();
      throw new Error("Oversize response");
    }
    text += decoder.decode(value, { stream: true });
  }
  const payload = JSON.parse(text + decoder.decode());
  if (payload?.header?.resultCode !== "00" || !Array.isArray(payload.body) || payload.body.length > 100) {
    throw new Error("Unexpected response");
  }
  const found = new Map<string, Message>();
  for (const row of payload.body) {
    const item = parse(row, now);
    if (item) found.set(item.id, item);
  }
  const messages = [...found.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  // Reject contaminated responses rather than modifying government text.
  const encoded = encodeURIComponent(key);
  const tokens = [key, encoded, encodeURIComponent(encoded), new URLSearchParams({ key }).toString().slice(4)];
  if (messages.some(m => Object.values(m).some(v => tokens.some(t => v.includes(t))))) {
    throw new Error("Unsafe payload");
  }
  return messages;
}

type Budget = { attempted: number; used: number };
type Result = { feed: ReturnType<typeof safetyFeed>; status: number };
const failed = (status = 503): Result => ({ feed: safetyFeed(), status });

// One named object for all clients. Only the budget and cooldown survive eviction.
export class SafetySmsCache {
  private state: DurableObjectState;
  private env: SafetyEnv;
  private flight?: Promise<Result>;
  private cached?: { at: number; messages: Message[] };

  constructor(state: DurableObjectState, env: Env & SafetyEnv) {
    this.state = state;
    this.env = env;
  }

  async fetch() {
    const result = await (this.flight ??= this.read().catch(() => failed()).finally(() => { this.flight = undefined; }));
    return Response.json(result.feed, { status: result.status });
  }

  private async read(): Promise<Result> {
    const config = safetyConfig(this.env);
    if (!config) return failed();
    const now = Date.now();
    if (this.cached && now >= this.cached.at && now - this.cached.at < TTL) {
      const messages = this.cached.messages.filter(m => Date.parse(m.createdAt) > now - DAY);
      return { status: 200, feed: safetyFeed(messages, new Date(this.cached.at).toISOString()) };
    }
    this.cached = undefined;
    const prev = await this.state.storage.get<Budget>("budget");
    if (prev !== undefined && (!Number.isSafeInteger(prev.attempted) || prev.attempted <= 0 ||
        !Number.isSafeInteger(prev.used) || prev.used <= 0 || now - prev.attempted < TTL)) return failed();
    const used = prev && kst(prev.attempted).slice(0, 10) === kst(now).slice(0, 10) ? prev.used : 0;
    if (used >= config.cap) return failed(429);
    // Reserve before any network access. Failures consume a slot and cannot trigger retries.
    await this.state.storage.put("budget", { attempted: now, used: used + 1 });
    const messages = await readMessages(config.key, now);
    this.cached = { at: now, messages };
    return { status: 200, feed: safetyFeed(messages, new Date(now).toISOString()) };
  }
}
