// The deployment audit and the private daily check use the exact same projection.
import { isDeepStrictEqual } from "node:util";

export const terms = {
  open: { name: "이용허락범위 제한 없음", url: "https://www.data.go.kr/ugs/selectPortalPolicyView.do" },
  type1: { name: "공공저작물 : 출처표시 (제 1유형)", url: "https://www.kogl.or.kr/info/licenseType1.do" },
};
export class ReleaseMismatch extends Error {
  constructor(field) {
    super("포털 자료 확인 필요 · " + field);
    this.field = field;
  }
}
export function requireField(ok, field) {
  if (!ok) throw new ReleaseMismatch(field);
}

function validDay(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

export function metadataURL(id) {
  requireField(typeof id === "string" && /^\d{7,8}$/.test(id), "자료 ID");
  return "https://www.data.go.kr/catalog/" + id + "/fileData.json";
}

function validateItem(row, asOf) {
  const text = v => typeof v === "string" && v.trim() && v.length <= 160 && !/[|<>\r\n]/.test(v);
  requireField(text(row?.name) && text(row.edition), "제목과 배포본명");
  requireField(validDay(row.published) && validDay(row.modified) &&
    row.published <= asOf && row.modified <= asOf, "게시일·수정일");
  requireField(Object.hasOwn(terms, row.license), "이용허락범위");
  requireField(Array.isArray(row.columns) && row.columns.length <= 200 && row.columns.every(text) &&
    row.columns.length === new Set(row.columns).size, "공개 열 이름");
}

// A metadata date is not a reference date for the rows in the CSV.
export function validateReleases(catalog, evidence) {
  const ids = catalog.items.map(item => item.id);
  requireField(validDay(evidence?.checkedOn) && evidence.items && new Set(ids).size === ids.length &&
    Object.keys(evidence.items).length === ids.length, "대조일과 자료 수");
  for (const item of catalog.items) {
    metadataURL(item.id);
    const row = evidence.items[item.id];
    validateItem(row, evidence.checkedOn);
    requireField(row.modified === item.updated, item.id + " 수정일");
  }
}

export function projectRelease(item, d, asOf) {
  metadataURL(item.id);
  requireField(d?.["@context"] === "https://schema.org" && d["@type"] === "Dataset" &&
    d.identifier === item.id && d.url === item.url &&
    d.url === "https://www.data.go.kr/data/" + item.id + "/fileData.do", "자료 ID·주소");
  requireField(d.creator?.name === item.provider && d.encodingFormat === "CSV", "제공기관·형식");
  const license = Object.keys(terms).find(k =>
    d.license?.name === terms[k].name && d.license?.url === terms[k].url);
  requireField(license && d.isAccessibleForFree === true, "이용허락범위·비용");
  requireField(d.variableMeasured == null || Array.isArray(d.variableMeasured), "제공 항목");
  const row = {
    name: d.name, edition: d.alternateName, published: d.datePublished, modified: d.dateModified,
    license, columns: (d.variableMeasured ?? []).map(field => field?.name),
  };
  validateItem(row, asOf);
  return row;
}

export async function getRelease(item, asOf, request = fetch, timeout = 12000) {
  const url = metadataURL(item.id);
  let data;
  try {
    const response = await request(url, {
      headers: { Accept: "application/ld+json, application/json" },
      redirect: "error", credentials: "omit", signal: AbortSignal.timeout(timeout), cache: "no-store",
    });
    if (response.status !== 200) throw Error();
    // Portal sometimes returns valid JSON with a text/html header. Only parse JSON.
    const reader = response.body?.getReader();
    if (!reader) throw Error();
    let size = 0;
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512 * 1024) {
        await reader.cancel();
        throw Error();
      }
      chunks.push(value);
    }
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    // An HTTP 200 can still be a JSON outage notice or another dataset.
    // Only attribute schema changes to a positively identified publication.
    if (data?.["@type"] !== "Dataset" || data.identifier !== item.id) throw Error();
  } catch {
    throw Error("포털 응답 실패 · 연결 및 JSON 형식 확인");
  }
  return projectRelease(item, data, asOf);
}

export function differences(recorded, latest) {
  return Object.keys(latest).filter(key => !isDeepStrictEqual(recorded?.[key], latest[key]));
}

// Stored only as fixed field names. Do not persist or log raw responses.
export const fieldLabels = {
  name: "자료명", edition: "배포본", published: "게시일", modified: "수정일",
  license: "이용 조건", columns: "공개 항목", format: "기관·파일 형식", schema: "자료 구조",
};

export async function inspectReleases(catalog, saved, day, request = fetch) {
  validateReleases(catalog, saved);
  const changes = [];
  let cursor = 0, unavailable = 0;
  // No retries. Two concurrent requests, then stop early on a portal-wide
  // outage. Count skipped datasets as unresolved, never as unchanged.
  async function run() {
    while (cursor < catalog.items.length && unavailable < 4) {
      const item = catalog.items[cursor++];
      try {
        const row = await getRelease(item, day, request, 5000);
        const fields = differences(saved.items[item.id], row);
        if (fields.length) changes.push({ id: item.id, kind:"changed", fields });
      } catch (err) {
        if (err instanceof ReleaseMismatch) {
          const field = /이용허락/.test(err.field) ? "license" :
            /제공기관/.test(err.field) ? "format" : "schema";
          changes.push({ id: item.id, kind:"changed", fields:[field] });
        } else {
          unavailable++;
          changes.push({ id: item.id, kind:"failed", fields:[] });
        }
      }
    }
  }
  await Promise.all([run(), run()]);
  for (const item of catalog.items.slice(cursor)) changes.push({ id:item.id, kind:"failed", fields:[] });
  changes.sort((a,b) => a.id.localeCompare(b.id));
  return { total: catalog.items.length, attempted: cursor, changes };
}
