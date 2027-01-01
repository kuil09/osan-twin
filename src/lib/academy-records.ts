import type { Academy } from "./academies";

function invalid(field: string): never {
  // Errors may reach a refresh log. Never include a row or rejected value.
  throw new Error("나이스 학원 필수 항목 오류 (" + field + ")");
}

function text(value: unknown) {
  return typeof value === "string" ? value.normalize("NFC").replace(/\s+/g, " ").trim() : "";
}

// Telephone numbers also turn up in free text. Only the dedicated public
// telephone field is allowed to supply a contact, even for business lines.
const embeddedPhone = /(?:전화(?:번호)?|연락처|☎|tel\.?)?[ :]*\(?(?:0|\+82[ .-]?(?:\(0\))?)(?:1[016789]|2|[3-6]\d|70)[().\s-]*\d{3,4}[.\s-]*\d{4}\)?/gi;
function publicText(value: unknown) {
  const clean = text(value).replace(/[０-９＋．－：＠＜＞（）]/g, ch => ch.normalize("NFKC"))
    .replace(/[‐‑‒–—―−]/g, "-").replace(embeddedPhone, " ").replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ").trim();
  if (/[<>@\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufffd]|https?:|www\.|\d{6}[- ]?[1-8]\d{6}/i.test(clean)) return "";
  return clean;
}

function phoneNumber(value: unknown) {
  const match = /^\(?(031|070)\)?[ .-]?(\d{3,4})[ .-]?(\d{4})$/.exec(text(value));
  return match ? match.slice(1).join("-") : undefined;
}

function isoDay(value: unknown) {
  const raw = text(value);
  if (!/^\d{8}$/.test(raw)) return;
  const date = raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6);
  if (Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) return date;
}

function category(value: unknown) {
  switch (text(value)) {
    case "입시.검정 및 보습": return "교과·입시";
    case "예능(대)": return "예능";
    case "국제화": return "외국어";
    case "독서실": return "독서실";
    case "직업기술":
    case "정보": return "직업·기술";
    default: return "종합·기타";
  }
}

function publishedFees(value: unknown) {
  const raw = text(value);
  const fees: NonNullable<Academy["fees"]> = [];
  // Names contain commas both in bundled subjects and grade designations.
  // A fee ends at the amount, never at an arbitrary comma in the title.
  let start = 0;
  for (const match of raw.matchAll(/[:：]\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*(?:,|$)/g)) {
    let label = raw.slice(start, match.index);
    start = match.index + match[0].length;
    // An earlier item may carry text such as '미정' instead of a price.
    // Drop that item without assigning its title to the next valid fee.
    const prior = Math.max(label.lastIndexOf(":"), label.lastIndexOf("："));
    if (prior >= 0) {
      const boundary = label.indexOf(",", prior);
      if (boundary < 0) continue;
      label = label.slice(boundary + 1);
    }
    const name = publicText(label);
    const won = Number(match[1].replaceAll(",", ""));
    if (name && !/[:：]/.test(name) && !match[1].startsWith("0") && Number.isSafeInteger(won) && won > 0) {
      fees.push({ name, won });
    }
  }
  return fees;
}

export function academyRecord(row: Record<string, unknown>, day: string): Academy | null {
  if (row.ATPT_OFCDC_SC_CODE !== "J10" || text(row.REG_STTUS_NM) !== "개원") return null;

  // Five local addresses in the reviewed file are filed under 화성시.
  // Never use ADMST_ZONE_NM alone to include or exclude a valid street.
  const road = text(row.FA_RDNMA);
  if (!road && text(row.ADMST_ZONE_NM).endsWith("오산시")) invalid("FA_RDNMA");
  if (!/^경기도 오산시(?: |$)/.test(road)) return null;
  const main = publicText(road).replace(/[,，\s]+$/, "")
    .replace(/([로길])\s+(\d+번길)\s*(\d)/,"$1$2 $3");
  if (!/^경기도 오산시 .+(?:로|길)\s*\d+(?:-\d+)?(?:$|[ ,(（])/.test(main)) invalid("FA_RDNMA");
  const detail = publicText(row.FA_RDNDA).replace(/^[,，\s]+/, "");
  const dong = detail.match(/[(（]\s*([가-힣]+동)/)?.[1];
  // In residential addresses the unit may precede the building number,
  // sometimes with the building name and number inside parentheses.
  const residential = /아파트|빌라|연립|공동주택|\d+\s*동/.test(detail) &&
    !/상가|프라자|플라자|빌딩|근린생활시설/.test(detail);
  const location = residential && /\d+\s*호/.test(detail) ? dong && "(" + dong + ")" : detail;
  const id = text(row.ACA_ASNUM);
  if (!/^\d{3,10}$/.test(id)) invalid("ACA_ASNUM");
  const name = publicText(row.ACA_NM);
  if (!/[\p{L}\p{N}]/u.test(name)) invalid("ACA_NM");
  const kind = text(row.ACA_INSTI_SC_NM);
  if (kind !== "학원" && kind !== "교습소") invalid("ACA_INSTI_SC_NM");

  const course = publicText(row.LE_CRSE_NM) || publicText(row.LE_ORD_NM);
  const phone = phoneNumber(row.FA_TELNO);
  const loaded = isoDay(row.LOAD_DTM);
  const from = isoDay(row.CAA_BEGIN_YMD);
  const to = isoDay(row.CAA_END_YMD);
  const fees = row.THCC_OTHBC_YN === "Y" ? publishedFees(row.PSNBY_THCC_CNTNT) : [];

  return {
    id, name, kind, category: category(row.REALM_SC_NM), address: [main, location].filter(Boolean).join(" "),
    ...(dong && { dong }),
    ...(course && { course }),
    ...(phone && { phone }),
    ...(loaded && { loaded }),
    ...(from && to && from <= day && day <= to && { paused: true }),
    ...(fees.length && { fees }),
  };
}
