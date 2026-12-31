// Apply the same policy before publishing maps, search results and neighbourhood lists.
const excludedSource = /착한가격|goodprice|3082153|음식점|식품접객|restaurant/i;
const foodCategory = /^(음식|한식|중식|일식|양식|분식|경양식|뷔페식|주점|제과점|식육구이|커피숍|휴게음식점|일반음식점|호프|김밥)(?:$|[ (/])/;
const diningName = /카페(?!트)|café|cafe|커피|식당|음식점|레스토랑|김밥|스타벅스|맥도날드|버거킹|순대국|추어탕|삼계탕|설렁탕|갈비|낙지마당|정육식당/i;

type Listing = {
  name?: unknown;
  category?: unknown;
  source?: unknown;
  url?: unknown;
};

export function isPublicListing(item: Listing) {
  const category = String(item.category ?? "");
  return !foodCategory.test(category) &&
    !excludedSource.test([category, item.name, item.source, item.url].join(" ")) &&
    !diningName.test(String(item.name ?? "")) && !diningName.test(category);
}

// These places have dedicated map models or civic entries. Keep them in local search.
export function isLocalShop({ category, title }: { category?: string; title: string }) {
  return !/전통시장|도서관|행정기관|학교|교육기관|문화예술시설/.test(category ?? "") &&
    !/(?:행정복지센터|주민센터|도서관|학교|문화예술회관)$/.test(title);
}

export function publicCatalog(items: Array<{ id: string; name: string; rows: string[][]; count: number; url: string; updated: string; provider: string }>) {
  return items.filter(item => item.id !== "3082153" && item.id !== "15139670")
    .map(item => {
      if (item.id !== "15128240" && item.id !== "15033610") return item;
      const rows = item.rows.filter(([name, detail]) => isPublicListing({ name, category: detail?.split(" · ")[0] }));
      return { ...item, rows, count: rows.length };
    });
}

type StoreRow = [string, string, number, number, string];

export function publicStores(raw: { rows: StoreRow[]; count: number }) {
  const rows = raw.rows.filter(([name, category]) => isPublicListing({ name, category }));
  return { ...raw, rows, count: rows.length };
}

export function storeCounts(rows: StoreRow[]) {
  const by_dong: Record<string, number> = {};
  const by_major_category: Record<string, number> = {};
  for (const [, category, , , dong] of rows) {
    by_dong[dong] = (by_dong[dong] ?? 0) + 1;
    by_major_category[category] = (by_major_category[category] ?? 0) + 1;
  }
  return { total_stores: rows.length, by_dong, by_major_category };
}

type PublicFeature = { properties: { n: string; t: string; hd?: string } };

export function publicFacilities<T extends PublicFeature>(features: T[], catalog: ReturnType<typeof publicCatalog>) {
  // GeoJSON lacks the playground licence type. Only list names with a public, non-food catalogue entry.
  const playgrounds = new Set(catalog.find(item => item.id === "15128240")?.rows.map(([name]) => name.trim()));
  return features.filter(({ properties: { t, n } }) => {
    if (t === "goodprice_store") return false;
    if (t === "indoor_playground") return playgrounds.has(n.trim());
    if (t === "sports_facility") return isPublicListing({ name: n });
    return true;
  });
}

export function publicBuildingName(name: string) {
  // Keep the building for terrain and picking, but suppress dining labels with no industry field.
  if (diningName.test(name) || /^(소플러스 북오산점|운봉|백미헌 오산점|보나카바|행복나루|찜스토리|장수촌)$/.test(name)) return "";
  return name;
}
