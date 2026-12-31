// Map styling policy only. Do not use this predicate for feeds, statistics or data downloads.
const foodCategory = /^(음식|한식|중식|일식|양식|분식|경양식|뷔페식|주점|제과점|기타요식업|식육구이|커피숍|호프|김밥)(?:$|[ (/])/;
const diningName = /카페(?!트)|café|cafe|커피|식당|음식점|레스토랑|김밥|스타벅스|맥도날드|버거킹|순대국|추어탕|삼계탕|설렁탕|갈비|낙지마당|정육식당/i;
type Listing = { name?: string; title?: string; source?: string; kind?: string; category?: string; traits?: string[] };

export function isDining(item: Listing) {
  const category = item.category ?? item.traits?.[0] ?? "";
  if (item.kind === "restaurant" || foodCategory.test(category) ||
      /음식점|식품접객|restaurant/i.test([category, item.source].join(" "))) return true;
  return diningName.test(item.name ?? item.title ?? "") || diningName.test(category);
}

// Civic records are already independently represented and must never acquire store controls.
export function isLocalShop({ category, title }: { category?: string; title: string }) {
  return !/전통시장|도서관|행정기관|학교|교육기관|문화예술시설/.test(category ?? "") &&
    !/(?:행정복지센터|주민센터|도서관|학교|문화예술회관)$/.test(title);
}

export function publicBuildingName(name: string) {
  // Keep the base mesh, even when a restaurant is its sole named tenant.
  if (diningName.test(name) || /^(소플러스 북오산점|운봉|백미헌 오산점|보나카바|행복나루|찜스토리|장수촌)$/.test(name)) return "";
  return name;
}
