// 경기도 지역화폐 가맹점 현황 (15058640). Server and offline import only.
// Do not expose registration IDs or retain a raw page in a fetch cache.
export type GgMerchant = Record<string, unknown>;
export const registerColumns = {
  SIGUN_NM: "시군명", CMPNM_NM: "상호명", REFINE_ROADNM_ADDR: "정제도로명주소",
  LEAD_TAX_MAN_STATE: "휴폐업상태", LEAD_TAX_MAN_STATE_CD: "휴폐업상태코드", CLSBIZ_DAY: "폐업일자",
};

export function activeMerchant(row:GgMerchant) {
  if (row.SIGUN_NM !== "오산시" || row.LEAD_TAX_MAN_STATE_CD !== "01" ||
      row.LEAD_TAX_MAN_STATE !== "계속사업자" || String(row.CLSBIZ_DAY ?? "").trim()) return;
  const name = typeof row.CMPNM_NM === "string" ? row.CMPNM_NM.trim() : "";
  const address = typeof row.REFINE_ROADNM_ADDR === "string" ? row.REFINE_ROADNM_ADDR.trim() : "";
  if (name && /^경기(?:도)?\s+오산시\s+/.test(address) && !/[\uFFFD\u0000]/.test(name + address))
    return {name, address};
}

type ReadOptions<T> = {
  request?: typeof fetch | { json(url: URL, init: RequestInit): Promise<unknown> };
  project:(row:GgMerchant) => T | undefined;
  // Only the offline tool may look up missing terms from a previous snapshot.
  recover?: (rows:T[])=>string[];
  signal?: AbortSignal;
};

async function merchantPage(key:string, request:NonNullable<ReadOptions<unknown>["request"]>, page:number, size:number, signal?:AbortSignal, title?:string) {
  const url = new URL("https://openapi.gg.go.kr/RegionMnyFacltStus");
  url.search = new URLSearchParams({ KEY:key, Type:"json", SIGUN_NM:"오산시",
    pIndex:String(page), pSize:String(size), ...(title ? { CMPNM_NM:title } : {}) }).toString();
  let head, row;
  try {
    const init:RequestInit = {signal:signal ?? AbortSignal.timeout(30000), redirect:"error", cache:"no-store"};
    const payload = typeof request !== "function" ? await request.json(url,init) :
      await request(url,init).then(response=>{
        if (!response.ok) throw new Error();
        return response.json();
      });
    if (title && payload?.RESULT?.CODE === "INFO-200") return { count:0, row:[] };
    [{head}, {row}] = payload.RegionMnyFacltStus;
  } catch {
    throw new Error("경기데이터드림 인증 또는 응답을 확인하세요.");
  }
  const count = Number(head?.[0]?.list_total_count);
  if (head?.[1]?.RESULT?.CODE !== "INFO-000" || !Number.isSafeInteger(count) ||
      count < (title ? 1 : 6) || count > (title ? 1000 : 20000) || !Array.isArray(row) ||
      row.length !== Math.min(size, count - (page - 1) * size))
    throw new Error("샘플 또는 불완전한 API 응답입니다.");
  return { count, row:row as GgMerchant[] };
}

export async function readRegister<T>(key:string, {request=fetch, project, signal, recover}:ReadOptions<T>) {
  if (!key?.trim() || /^sample/i.test(key.trim())) throw new Error("정식 인증키가 필요합니다.");
  const registrations = new Map<string, T | undefined>();
  const add = (rows:GgMerchant[], term?:string) => {
    for (const row of rows) {
      const number = row?.FRCS_NO;
      if (row?.SIGUN_NM !== "오산시" || !Object.keys(registerColumns).every(k => Object.hasOwn(row,k)) ||
          typeof number !== "string" || !number.trim() ||
          (term && (typeof row.CMPNM_NM!=="string" || !row.CMPNM_NM.includes(term))))
        throw new Error("오산시 가맹점의 검색 조건과 열을 확인하세요.");
      const candidate = project(row);
      const id = number.trim();
      if (registrations.has(id)) {
        if (JSON.stringify(registrations.get(id)) !== JSON.stringify(candidate))
          throw new Error("조회 도중 가맹 정보가 바뀌었습니다. 다시 조회하세요.");
      } else registrations.set(id, candidate);
    }
  };
  const active = () => [...registrations.values()].filter((row):row is T => row !== undefined);
  const get = (i:number, size:number, title?:string) => merchantPage(key.trim(),request,i,size,signal,title);
  const first = await get(1,1000);
  add(first.row);
  const load = async (page:number, size:number) => {
    const next = await get(page,size);
    if (first.count !== next.count) throw new Error("조회 도중 가맹점 수가 바뀌었습니다.");
    add(next.row);
  };
  for (let i=2; i<=Math.ceil(first.count/1000); i++) await load(i,1000);
  const overlap = first.count - registrations.size;
  const terms = overlap && recover ? recover(active()) : [];
  for (const title of terms) add((await get(1,1000,title)).row,title);
  // The order across page boundaries is unstable. A full row count alone
  // can conceal hundreds of duplicates. Only publish a complete ID set.
  let extraPages = 0;
  for (const size of [877,711,967]) {
    for (let i=1; registrations.size<first.count && i<=Math.ceil(first.count/size); i++) {
      await load(i,size);
      extraPages++;
    }
  }
  if (registrations.size!==first.count)
    throw new Error("페이지 중복으로 전체 가맹점 수를 대조할 수 없습니다. 공식 CSV와 기준일을 확인하세요. (" + registrations.size + "/" + first.count + ")");
  return { count:first.count, active:active(), overlap, extraPages, lookups:terms.length, unique:registrations.size };
}
