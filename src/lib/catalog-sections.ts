export const catalogSections = [
  ["bag-stores", "종량제봉투"], ["15097803", "폐기물 요금"], ["15127124", "헌옷통"],
  ["parking", "주차장"], ["3082153", "착한가격업소"], ["15142404", "반려견"],
  ["3072088", "복지시설"], ["15128240", "실내 놀이터"], ["15033610", "체육시설"],
] as const;
export type CatalogId = (typeof catalogSections)[number][0];
export type CatalogSection = {id: CatalogId; name:string; updated:string; rows:string[][]};
export function sellerDistrict(dong:string) {
  return dong.replace(/^(신장|대원)[12]동$/, "$1동");
}
export function sellerAddress(value:string) {
  return value.trim().replace(/^기도 오산시 /,"경기도 오산시 ").replace(/^오산 /,"오산시 ")
    .replace(/^([가-힣]+동)(?=[0-9])/,"$1 ");
}
export function addressGroup(value:string) {
  const local = value.replace(/^(?:(?:경기(?:도)?|기도)\s*)?오산(?:시)?\s+/, "");
  return local.match(/^([가-힣0-9.·-]+(?:로|길))(?=\s|\d|$)/)?.[1] ||
    (local.match(/^([가-힣0-9]+동)(?=\s|\d|$)/)?.[1] || "기타") + " · 지번";
}
export function catalogFacet(id:CatalogId, row:string[]) {
  if (id === "bag-stores" || id === "15127124") return addressGroup(row[1]);
  if (id === "15097803") return row[0];
  if (["15033610","15128240","3082153"].includes(id)) return row[1].split(" · ")[0];
  return "";
}
