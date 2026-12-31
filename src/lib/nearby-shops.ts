// List-only supplement. Never add these rows to map marker or schedule inputs.
import rows from "./nearby-shops.json";
import type { LifeRecord } from "./local-data";

export type ShopRow = {
  id: string;
  name: string;
  road: string;
  address?: string;
  dong: string;
  category: string;
  industry: string;
  lat: number;
  lon: number;
  phone?: string;
  evidence: string;
  offers?: string[];
  landmark?: string;
  meters?: number;
};

const market = "https://www.data.go.kr/data/15083033/fileData.do";
const sources = {
  market: ["소상공인시장진흥공단 상가(상권)정보", market, "2026-09-30"],
  hygiene: ["오산시 공중위생업소 현황", "https://www.data.go.kr/data/15033607/fileData.do", "2026-12-03"],
  price: ["오산시 착한가격업소 현황", "https://www.data.go.kr/data/3082153/fileData.do", "2026-10-13"],
  bags: ["오산도시공사 종량제봉투 판매소", "https://www.osuc.or.kr/brd/board/340/L/menu/214", "2026-12-31"],
  optical: ["으뜸50안경 매장 안내", "https://www.top50glasses.com/map", "2026-12-31"],
} as const;

export const shopRows: readonly ShopRow[] = rows;
export const nearbyShops: LifeRecord[] = shopRows.map(row => {
  const [source, url, asOf] = sources[row.evidence as keyof typeof sources];
  const prices = (row.offers ?? []).map(offer => {
    const split = offer.lastIndexOf(" ");
    return { service: offer.slice(0, split), price: offer.slice(split + 1) };
  });
  const designation = prices.length ? "착한가격업소" :
    row.evidence === "bags" ? "종량제봉투 판매소" : undefined;
  const description: string[] = [];
  if (row.evidence === "bags") {
    description.push("오산도시공사 판매소 목록에 올라 있어요. 필요한 봉투 종류와 용량별 재고는 매장에 따라 달라요.");
  } else if (prices.length) {
    description.push("오산시가 공개한 품목별 가격이에요. 방문 전에 현재 요금을 확인하세요.");
  } else if (row.evidence === "optical") {
    description.push("방문이나 렌즈 예약은 오산대역점에 전화로 문의할 수 있어요.");
  }
  if (row.landmark && row.meters != null) {
    description.push(row.meters < 20 ? row.landmark + " 바로 근처예요. 주소에서 건물 동과 층을 확인하세요." :
      row.landmark + "에서 직선으로 약 " + row.meters + "m 떨어져 있어요. 건물 대표점 기준이에요.");
  }
  if (!description.length) description.push(row.dong + "에서 " + row.industry + " 업종으로 등록된 곳이에요.");
  if (!prices.length) {
    const label = row.evidence === "bags" || row.evidence === "optical" ? " 확인" : " 기준";
    description.push(source + " · " + asOf + label);
  }
  return {
    id: row.id, kind: "place", title: row.name, place: row.name,
    category: row.category, address: row.address ?? row.road, dong: row.dong,
    phone: row.phone ?? "", lat: row.lat, lon: row.lon,
    source, url, extra_url: url === market ? null : market, checked_at: "2026-12-31",
    summary: description.join("\n"), profile: { category: row.category, designation, asOf, prices, description },
    traits: designation ? [row.category, designation] : [row.category],
    hours_text: null, child_ok: null, start: null, end: null, deadline: null,
    affected: "", comment_how: null, positions: [],
  };
});
