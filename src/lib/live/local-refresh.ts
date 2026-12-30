import { sql } from "@/lib/db";
import { readIncoming, type SourceItem } from "@/lib/incoming";
import { fetchText } from "@/lib/live/sanitize";

const REFRESH_MS = 6 * 60 * 60 * 1000;
const MAJOR_IDS = ["src-001", "src-002", "src-003", "src-004"];

type RefreshState = {
  refreshed_at: string;
  seen: Record<string, string>;
  sources: Record<string, { status: string; titles: number; last_success_at?: string; last_failure_at?: string }>;
};

const memory = globalThis as unknown as {
  localRefresh?: RefreshState;
  localRefreshJob?: Promise<void>;
  localRefreshAt?: number;
};

function plain(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesFrom(html: string) {
  const titles = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = plain(match[1]);
    if (title.length >= 8 && title.length <= 180) titles.add(title);
  }
  for (const match of html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)) {
    const title = plain(match[1]);
    if (title.length >= 8 && title.length <= 180) titles.add(title);
  }
  return [...titles];
}

function compact(value: string) {
  return value.replace(/\s+/g, "").replace(/[·・]/g, "");
}

async function readStored(): Promise<RefreshState | null> {
  if (memory.localRefresh) return memory.localRefresh;
  try {
    const rows = await sql<{ payload: string }>("select payload from local_refresh where id = $1", ["sources"]);
    if (!rows[0]?.payload) return null;
    const parsed = JSON.parse(rows[0].payload) as RefreshState;
    memory.localRefresh = parsed;
    return parsed;
  } catch {
    return null;
  }
}

async function writeStored(state: RefreshState) {
  memory.localRefresh = state;
  try {
    await sql(
      `insert into local_refresh (id, payload, updated_at) values ($1, $2, now())
       on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
      ["sources", JSON.stringify(state)],
    );
  } catch {
    // Keep the in-memory copy when the database is unavailable.
  }
}

async function refreshSources() {
  const previous = (await readStored()) ?? { refreshed_at: "", seen: {}, sources: {} };
  const lastRun = Date.parse(previous.refreshed_at);
  if (lastRun <= Date.now() && Date.now() - lastRun < REFRESH_MS) {
    memory.localRefreshAt = lastRun;
    return;
  }
  const sources = (await readIncoming<{ items?: SourceItem[] }>("sources.json"))?.items ?? [];
  const events = (await readIncoming<{ items?: Array<{ id: string; title: string; source?: string }> }>("local_events.json"))?.items ?? [];
  const next: RefreshState = {
    refreshed_at: new Date().toISOString(),
    seen: { ...previous.seen },
    sources: { ...previous.sources },
  };

  for (const id of MAJOR_IDS) {
    const prior = previous.sources[id];
    const source = sources.find((item) => item.id === id);
    if (!source?.url || source.needs_api_key || source.auto_refreshable === false) {
      next.sources[id] = { ...prior, status: "skipped", titles: prior?.titles ?? 0 };
      continue;
    }
    try {
      const html = await fetchText(source.url, 8000);
      const titles = titlesFrom(html);
      if (!titles.length) {
        next.sources[id] = { ...prior, status: "empty", titles: prior?.titles ?? 0, last_failure_at: new Date().toISOString() };
        continue;
      }
      const candidates = titles.map(compact);
      let matched = 0;
      for (const event of events) {
        if (!event.source?.startsWith(source.name)) continue;
        const needle = compact(event.title);
        if (needle.length < 8) continue;
        if (candidates.some(title => title.includes(needle))) {
          next.seen[event.id] = next.refreshed_at;
          matched += 1;
        }
      }
      next.sources[id] = { ...prior, status: matched ? "ok" : "kept", titles: titles.length, last_success_at: new Date().toISOString() };
    } catch {
      next.sources[id] = { ...prior, status: "failed", titles: prior?.titles ?? 0, last_failure_at: new Date().toISOString() };
    }
  }

  await writeStored(next);
  memory.localRefreshAt = Date.now();
}

export function kickLocalRefresh() {
  const age = Date.now() - (memory.localRefreshAt ?? 0);
  if (memory.localRefreshJob) return;
  if (memory.localRefreshAt && age < REFRESH_MS) return;
  memory.localRefreshJob = refreshSources()
    .catch(() => undefined)
    .finally(() => {
      memory.localRefreshJob = undefined;
    });
}

// The first response can use the checked-in date while the background job restores its cache.
export function refreshedCheckedAt(id: string, fallback: string) {
  return memory.localRefresh?.seen[id] ?? fallback;
}
