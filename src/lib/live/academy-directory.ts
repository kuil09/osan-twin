import type { Academy } from "../academies";
import type { academyRecord } from "../academy-records";

type Row = Record<string, unknown>;
// CLI and unit tests supply raw fetch. The server supplies its guarded JSON reader.
type Request = typeof fetch | { json(url: URL, init: RequestInit): Promise<unknown> };
const ordering = new Intl.Collator("ko", { numeric: true });

async function region(key: string, district: string, date: string, project: typeof academyRecord,
  request: Request, signal: AbortSignal) {
  const found = new Map<string, Academy>();
  const ids = new Set<string>();
  let count: number | undefined;
  // One page in Osan, four in Hwaseong at the last audit. A province-wide
  // comparison is available only to the offline importer.
  const maxPages = district ? 8 : 50;
  for (let i=1; i<=maxPages; i++) {
    signal.throwIfAborted();
    const url = new URL("https://open.neis.go.kr/hub/acaInsTiInfo");
    url.search = new URLSearchParams({
      KEY: key, Type: "json", ATPT_OFCDC_SC_CODE: "J10", pIndex: String(i), pSize: "1000",
      ...(district ? { ADMST_ZONE_NM: district } : {}),
    }).toString();
    const init: RequestInit = { redirect: "error", cache: "no-store", signal };
    const data = typeof request !== "function" ? await request.json(url,init) :
      await request(url,init).then(res=>{
        if (!res.ok) throw Error();
        return res.json();
      }).catch(()=>{ throw Error("나이스 학원 명부를 받지 못했습니다."); });
    signal.throwIfAborted();
    const result = data?.acaInsTiInfo;
    const head = result?.[0]?.head;
    const total = head?.[0]?.list_total_count;
    const rows: Row[] = result?.[1]?.row;
    // This is a city-wide directory. Even a valid empty page cannot be used
    // to replace the entire reviewed directory.
    if (data?.RESULT || !Array.isArray(rows) || !Number.isSafeInteger(total) || total < 1 ||
      (count !== undefined && total !== count) || total > 1000 * maxPages ||
      rows.length !== Math.min(1000,total - ids.size) || head?.[1]?.RESULT?.CODE !== "INFO-000")
      throw Error("나이스 학원 명부가 완전하지 않습니다.");
    count = total;
    for (const row of rows) {
      const id = row?.ACA_ASNUM;
      if (row?.ATPT_OFCDC_SC_CODE !== "J10" || (district && row.ADMST_ZONE_NM !== district) ||
          typeof id !== "string" || !id.trim() || ids.has(id.trim()) ||
          typeof row.REG_STTUS_NM !== "string" || !row.REG_STTUS_NM.trim())
        throw Error("나이스 학원 관할·등록번호·상태를 확인하세요.");
      ids.add(id.trim());
      const item = project(row, date);
      if (item) found.set(item.id, item);
    }
    if (ids.size === count) return { count, items: Array.from(found.values()) };
  }
  throw Error("나이스 학원 페이지 상한을 확인하세요.");
}

export async function readAcademies(key: string, date: string, project: typeof academyRecord,
    auditProvince=false, request: Request=fetch) {
  if (!key?.trim() || /^sample/i.test(key.trim())) throw Error("정식 키가 필요합니다.");
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal,AbortSignal.timeout(auditProvince ? 120_000 : 12_000)]);
  const zones = auditProvince ? [""] : ["오산시", "화성시"];
  const sources = await Promise.all(zones.map(d=>region(key.trim(), d, date, project, request, signal)))
    .catch(error=>{
      stop.abort();
      throw error;
    });
  const items = sources.flatMap(s=>s.items).sort((a,b)=>ordering.compare(a.name,b.name)||a.id.localeCompare(b.id));
  if (!items.some(s=>s.kind === "학원") || !items.some(s=>s.kind === "교습소") ||
      new Set(items.map(it=>it.id)).size !== items.length) throw Error("오산시 학원·교습소 명부를 대조하세요.");
  return { items, counts: sources.map(s=>s.count) };
}

export function academyRoad(address: string) {
  return /^(?:경기(?:도)?\s+오산시\s+)?([가-힣A-Za-z0-9·.]+(?:로|길))\s*(\d+(?:-\d+)?)(?=$|[\s,(（])/.exec(address.trim())
    ?.slice(1).join(" ");
}

type Building = { road: string; lon: number; lat: number; source: "address"|"gg"|"complex"|"currency"|"sports"; dong?: string };
export function locateAcademies(items: Academy[], buildings: Building[]) {
  const byRoad = new Map<string, Building | null>();
  for (const site of buildings) {
    const road = academyRoad(site.road);
    if (!road || !Number.isFinite(site.lat) || !Number.isFinite(site.lon) ||
      site.lat < 37.10 || site.lat > 37.23 || site.lon < 127.0 || site.lon > 127.13) continue;
    const old = byRoad.get(road);
    if (old === null) continue;
    if (old && Math.hypot((old.lon-site.lon)*88600, (old.lat-site.lat)*111000)>100) {
      byRoad.set(road,null);
    } else if (!old || site.source==="gg") byRoad.set(road,site);
  }
  return items.map(row=>{
    const point = byRoad.get(academyRoad(row.address) ?? "");
    if (!point) return row;
    const site: Academy["site"] = point.source === "complex" ? "complex" : "building";
    return { ...row, lat:point.lat, lon:point.lon, site,
      ...(!row.dong && point.dong ? { dong:point.dong } : {}) };
  });
}

export type { Building };
