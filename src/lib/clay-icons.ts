export type ClayIcon =
  | "home" | "bus" | "village_bus" | "bus_stop" | "pharmacy" | "clinic"
  | "school" | "library" | "community_center" | "market" | "restaurant" | "cafe"
  | "shop" | "event" | "class" | "notice" | "recruitment" | "welfare"
  | "construction" | "development" | "trash" | "report" | "today" | "news"
  | "briefcase" | "assembly";

export function clayIcon(name: ClayIcon) {
  return `/clay/${name}.${name === "briefcase" || name === "assembly" ? "webp" : "png"}`;
}

export function placeIcon(name: string, category = ""): ClayIcon {
  const text = category + " " + name;
  if (/도서관/.test(text)) return "library";
  if (/행정복지센터|행정기관|주민센터/.test(text)) return "community_center";
  if (/전통시장|오색시장/.test(text)) return "market";
  if (/카페|커피|다방|cafe/i.test(text)) return "cafe";
  if (/한식|중식|양식|일식|음식점|식품접객|식당|분식|국밥|치킨|족발/.test(text)) return "restaurant";
  if (/문화예술시설/.test(text)) return "event";
  return "shop";
}

export function lifeIcon(item: { kind: string; title: string; category?: string; place?: string }): ClayIcon {
  switch (item.kind) {
    case "place": return placeIcon(item.title, item.category);
    case "change": return "development";
    case "road": return "construction";
    case "program": return "welfare";
    case "waste": return "trash";
    case "business": return "shop";
  }
  const text = [item.category, item.title, item.place].join(" ");
  if (/학사일정|초등학교|중학교|고등학교/.test(text)) return "school";
  if (/공사|도로 통제/.test(text)) return "construction";
  if (/강좌|강의|수업|교육|특강/.test(text)) return "class";
  if (/모집|채용/.test(text)) return "recruitment";
  if (/공연|축제|행사|전시/.test(text)) return "event";
  if (/공지|공고|안내|설문/.test(text)) return "notice";
  return "event";
}
