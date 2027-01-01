// Server-side review only. No route, client bundle, HTML parsing or publication.
// Official list and detail contracts, including the county filters:
// https://www.eshare.go.kr/OpenApi/Info/detail.do?svcNo=1
// https://www.eshare.go.kr/OpenApi/Info/detail.do?svcNo=2
// v2.3 pp. 4, 8, 17–18 (data[], resultCode, batch size, POST and success code)
// https://www.eshare.go.kr/UserPortal/Upv/293801/fileDown.do
import type { RentalPlace } from "../osan-rentals";

type Credentials = { listKey?: string; detailKey?: string };
type Review = { id: string; reasons: string[]; updated?: string };
type Report = {
  inspectedAt: string;
  baseline: string;
  listed: number;
  tracked: number;
  review: Review[];
  candidates: string[];
};
type Row = Record<string, unknown> & { rsrcNo: string };

const pageSize = 100;
const maxPages = 10;
const ttlMs = 12 * 60 * 60 * 1000;

function day(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRows(payload: unknown): Row[] {
  if (!isRecord(payload) || payload.resultCode !== "200" ||
      !Array.isArray(payload.data) || payload.data.length > pageSize) {
    throw new Error("공유누리 응답 코드 또는 데이터 형식을 확인하세요.");
  }
  return payload.data.map((row: unknown): Row => {
    if (!isRecord(row) || !validId(row.rsrcNo)) throw new Error("공유누리 자원번호 오류");
    return { ...row, rsrcNo: row.rsrcNo };
  });
}

// Both keys travel in the path. Never follow redirects, include a URL in an
// error or store provider bodies in the framework's URL-keyed fetch cache.
async function request(send: typeof fetch, service: "list" | "detail", key: string, body: object) {
  let response: Response;
  try {
    response = await send(`https://www.eshare.go.kr/eshare-openapi/rsrc/${service}/${encodeURIComponent(key)}`, {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json; charset=utf-8", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error(`공유누리 ${service} 연결 실패`);
  }
  if (response.status !== 200) throw new Error(`공유누리 ${service} HTTP ${response.status}`);
  const data: unknown = await response.json().catch(() => null);
  return parseRows(data);
}

async function inspect(send: typeof fetch, keys: Credentials, ids: string[], baseline: string): Promise<Report> {
  const listKey = keys.listKey?.trim();
  const detailKey = keys.detailKey?.trim();
  if (!listKey || !detailKey || /^\.\.?$/.test(listKey) || /^\.\.?$/.test(detailKey)) {
    throw new Error("공유누리 목록·상세 인증키가 필요합니다.");
  }
  // 41370 = 경기도(41) 오산시(370). The list contract doesn't promise a
  // total, so require a short final page and reject duplicates or truncation.
  const listed = new Set<string>();
  for (let pageNo = 1; ; pageNo++) {
    if (pageNo > maxPages) throw new Error("공유누리 목록 범위 초과");
    const rows = await request(send, "list", listKey, { ctpvCd: "41", sggCd: "370", pageNo, numOfRows: pageSize });
    for (const row of rows) {
      if (listed.has(row.rsrcNo)) throw new Error("공유누리 목록 자원번호 중복");
      if (typeof row.addr !== "string" || !/^(?:경기도|경기)\s+오산시(?:\s|$)/.test(row.addr.trim())) {
        throw new Error("공유누리 오산시 주소 범위를 확인하세요.");
      }
      listed.add(row.rsrcNo);
    }
    if (rows.length < pageSize) break;
  }
  if (!listed.size) throw new Error("공유누리 오산시 목록이 비어 있습니다.");

  // New resources need manual review. Spend detail calls only on known items,
  // including those missing from the index. Absence is not proof of deletion.
  const details = new Map<string, Row>();
  for (let start = 0; start < ids.length; start += pageSize) {
    const rsrcNoList = ids.slice(start, start + pageSize);
    for (const row of await request(send, "detail", detailKey, { rsrcNoList })) {
      if (!rsrcNoList.includes(row.rsrcNo) || details.has(row.rsrcNo)) {
        throw new Error("공유누리 상세 자원번호 불일치");
      }
      details.set(row.rsrcNo, row);
    }
  }
  const review: Review[] = [];
  for (const id of ids) {
    const reasons: string[] = [];
    if (!listed.has(id)) reasons.push("목록 누락");
    const row = details.get(id);
    const updated = day(row?.updYmd);
    if (!row) reasons.push("상세 누락");
    else {
      if (row.delYn === "Y") reasons.push("삭제");
      if (row.rsrcAprvYn === "N") reasons.push("미승인");
      if (row.freeYn === "N") reasons.push("유료 전환");
      if (row.usePsblYn === "N") reasons.push("사용 불가");
      const flags = [row.delYn, row.rsrcAprvYn, row.freeYn, row.usePsblYn];
      if (flags.some(v => v !== "Y" && v !== "N")) reasons.push("상태 값 검토");
      if (!updated) reasons.push("수정일 검토");
      else if (updated > baseline) reasons.push("기준일 이후 변경");
    }
    if (reasons.length) review.push({ id, reasons, updated });
  }
  return {
    inspectedAt: new Date().toISOString(), baseline, listed: listed.size, tracked: ids.length, review,
    candidates: [...listed].filter(id => !ids.includes(id)).sort(),
  };
}

// One reader per fixed source snapshot and credential pair. Concurrent requests
// share a single in-flight read, and failed requests never replace a good report.
export function createRentalAudit(
  places: RentalPlace[], baseline: string, keys: Credentials, send: typeof fetch = fetch,
) {
  if (typeof window !== "undefined") throw new Error("공유누리 점검은 서버 전용입니다.");
  const ids = places.filter(p => p.kind !== "room").flatMap(p => p.desks.flatMap(d =>
    d.items.map(item => new URL(item.url).searchParams.get("rsrc_no") ?? ""),
  ));
  if (!day(baseline) || !ids.length || !ids.every(validId) || new Set(ids).size !== ids.length) {
    throw new Error("공유누리 기준일과 자원번호를 확인하세요.");
  }
  let report: Report | undefined;
  let expires = 0;
  let pending: Promise<Report> | undefined;
  return async () => {
    if (report && Date.now() < expires) return report;
    pending ??= inspect(send, keys, ids, baseline).then(result => {
      report = result;
      expires = Date.now() + ttlMs;
      return result;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
