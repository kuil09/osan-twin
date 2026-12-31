// List-only supplement. Never add these rows to map marker or restaurant feeds.
import rows from "./nearby-shops.json";
import type { ShopWithHours } from "./home-range";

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

// Match both the storefront and street when the public shop directory is regenerated.
type StoreGuide = {
  name: string; road: string; floor?: string; phone?: string;
  source: string; url: string; checked: string; note: string; hoursText?: string; feature?: { title:string; url:string };
} & Pick<ShopWithHours, "hours" | "breaks">;

const rounz = { source: "라운즈 제휴 안경원 안내", url: "https://rounz.com/find_store.php", checked: "2026-12-31" };
const guides: Record<string, StoreGuide> = {
  "shop-MA0106202201A0208221": {
    name: "삼성전자서비스 오산휴대폰센터", road: "경기도 오산시 원동로 34", floor: "삼성스토어 오산 2층",
    source: "삼성전자서비스 센터 안내", url: "https://www.samsungsvc.co.kr/reserve/searchCenter/190", checked: "2026-12-31",
    note: "스마트폰·태블릿·웨어러블 기기만 수리해요. 접수가 일찍 끝날 수 있어 마감 1시간 전까지 방문하는 걸 권해요.",
    hours: { 1: "0900-1900", 2: "0900-1900", 3: "0900-1900", 4: "0900-1900", 5: "0900-1900", 6: "0900-1300", 7: null, holiday: null },
  },
  "shop-MA0106202201A0056366": {
    name: "LG전자 오산서비스센터", road: "경기도 오산시 원동로 30-4", floor: "LG베스트샵 오산본점 2층",
    source: "LG전자 서비스센터 안내", url: "https://www.lge.co.kr/support/find-service-center-365", checked: "2026-12-31",
    // A weekly grid cannot express the 2nd and 4th Saturday exception or the earlier intake cutoff.
    hoursText: "평일 09:00~18:00 · 토요일 09:00~13:00 · 매월 둘째·넷째 토요일과 일요일·공휴일 휴무",
    note: "가전제품과 PC를 수리해요. 점심시간은 12:00~13:00이고 접수는 평일 17:30, 토요일 12:30에 끝나요. 토요일은 점심시간과 겹치니 낮 12시 전에 방문하는 걸 권해요.",
  },
  "shop-MA0101202509A0040873": {
    name: "으뜸플러스안경 오산역점", road: "경기도 오산시 운천로 57", floor: "2층", phone: "031-372-5579",
    source: "으뜸플러스안경 지점 안내", url: "https://top-plus.co.kr/location/4857", checked: "2026-12-31",
    hoursText: "10:00~20:30", note: "쉬는 날과 공휴일 영업은 매장에 전화로 확인하세요.",
  },
  "shop-MA010120220802460221": {
    name: "올리브영 오산점", road: "경기도 오산시 대원로 16", phone: "031-373-3008",
    source: "올리브영 매장 안내", url: "https://m.oliveyoung.co.kr/m/mtn/store/information/B072", checked: "2026-12-31",
    note: "온라인 주문 상품을 매장에서 찾거나 스마트 반품을 이용할 수 있어요. 기프트카드도 판매해요.",
  },
  "shop-MA010120220811779539": {
    name: "다비치안경 오산역2호점", road: "경기도 오산시 대원로 5", phone: "031-374-4551",
    source: "다비치안경 매장 찾기", url: "https://davich.com/support/m_findStore", checked: "2026-12-31",
    note: "주차장과 와이파이를 이용할 수 있어요. 주차 요금은 매장에 문의하세요.",
  },
  "shop-MA010120220802940074": {
    name: "으뜸50안경 오산점", road: "경기도 오산시 대원로 18", floor: "오산제일신협 건물", phone: "031-376-5667",
    source: "으뜸50안경 매장 찾기", url: "https://en.top50glasses.com/SHOP/?category=L7ae8R6S3N&keyword_type=all&page=5&q=YToyOntzOjEyOiJrZXl3b3JkX3R5cGUiO3M6MzoiYWxsIjtzOjg6ImNhdGVnb3J5IjtzOjEwOiJMN2FlOFI2UzNOIjt9%3Fsort%3DSTREET", checked: "2026-12-31",
    note: "오산역 인근 오산점이에요. 오산대역점은 내삼미로79번길에 있어요.",
  },
  "shop-MA010120220808064521": {
    ...rounz, name: "안경박사", road: "경기도 오산시 청학로 108", floor: "1층 101호", phone: "031-372-8777",
    note: "라운즈렌즈를 취급하는 오산궐동점이에요. 필요한 렌즈가 있는지 전화로 확인하세요.",
  },
  "shop-MA010120220807149894": {
    ...rounz, name: "잇츠안경", road: "경기도 오산시 궐리사로 65", phone: "031-376-2040",
    note: "라운즈렌즈를 취급하는 오산궐동점이에요. 필요한 렌즈가 있는지 전화로 확인하세요.",
  },
  "shop-MA010120220800462575": {
    ...rounz, name: "밝은안경콘택트", road: "경기도 오산시 누읍로 10", phone: "031-376-5110",
    note: "탑동입구 한라그린타운아파트 앞에 있는 라운즈 제휴 안경원이에요.",
  },
  "shop-MA0101202411A0032526": {
    name: "빵꾸똥꾸문구야오산점", road: "경기도 오산시 남부대로 411-13", floor: "원동푸르지오상가 102호",
    source: "빵꾸똥꾸문구야 오산점 안내", url: "https://bbanggu.co.kr/", checked: "2026-12-31",
    note: "직접 물건을 고르고 계산하는 무인 문구점이에요.",
    feature: { title: "매장 위치 안내 영상", url: "https://www.youtube.com/watch?v=uO5rppEtXUw" },
  },
  "shop-MA010120220801258985": {
    name: "경스바이크", road: "경기도 오산시 경기대로 320", floor: "1층", phone: "070-4120-7493",
    source: "경스바이크 매장 안내", url: "https://duck3312.cafe24.com/", checked: "2026-12-31",
    note: "자이언트 온라인 주문 시 이 매장에서 자전거를 받을 수 있어요. 매주 월요일은 쉬어요.",
    feature: { title: "자이언트 온라인 주문 매장 수령", url: "https://www.giant-bicycles.com/kr/clickcollect" },
    hours: { 1: null, 2: "1000-2000", 3: "1000-2000", 4: "1000-2000", 5: "1000-2000", 6: "1000-2000", 7: "1000-1900" },
    breaks: { 2: "1200-1300", 3: "1200-1300", 4: "1200-1300", 5: "1200-1300", 6: "1200-1300", 7: "1200-1300" },
  },
  "shop-MA010120220802469570": {
    name: "드림디포오산점", road: "경기도 오산시 성호대로 129", floor: "대신증권빌딩 지하 1층", phone: "031-378-6155",
    source: "드림디포 오산점 안내", url: "https://www.dreamdepot.co.kr/m/chain_info.php?ps_page=10", checked: "2026-12-31",
    note: "이 지점에서는 문화누리카드로 결제할 수 없어요.",
  },
  "shop-MA010120220800456161": {
    name: "에덴바이크", road: "경기도 오산시 청학로 56", phone: "031-377-8761",
    source: "지엘앤코 대리점 안내", url: "https://www.glnco.co.kr/store/store_view.html?base_num=MzkwMw%3D%3D", checked: "2026-12-31",
    note: "지엘앤코 자전거 대리점이에요. 방문 전에 영업시간과 재고를 전화로 확인하세요.",
  },
};

export const shopRows: readonly ShopRow[] = rows;
export const nearbyShops: ShopWithHours[] = shopRows.map(row => {
  const candidate = guides[row.id];
  const guide = candidate?.name === row.name && candidate.road === row.road ? candidate : undefined;
  const [source, url, asOf] = guide ? [guide.source, guide.url, guide.checked] : sources[row.evidence as keyof typeof sources];
  const prices = (row.offers ?? []).map(offer => {
    const split = offer.lastIndexOf(" ");
    return { service: offer.slice(0, split), price: offer.slice(split + 1) };
  });
  const designation = prices.length ? "착한가격업소" :
    row.evidence === "bags" ? "종량제봉투 판매소" : undefined;
  const description: string[] = [];
  if (guide) {
    description.push(guide.note);
  } else if (row.evidence === "bags") {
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
    const label = guide || row.evidence === "bags" || row.evidence === "optical" ? " 확인" : " 기준";
    description.push(source + " · " + asOf + label);
  }
  return {
    id: row.id, kind: "place", title: row.name, place: row.name,
    category: row.category, address: guide?.floor ? row.road + ", " + guide.floor : row.address ?? row.road, dong: row.dong,
    phone: guide?.phone ?? row.phone ?? "", lat: row.lat, lon: row.lon,
    source, url, extra_url: guide?.feature?.url ?? (url === market ? null : market), checked_at: guide?.checked ?? "2026-12-31",
    ...(guide?.hours && { hours: guide.hours, breaks: guide.breaks }),
    summary: description.join("\n"), profile: { category: row.category, designation, asOf, prices, description },
    traits: designation ? [row.category, designation] : [row.category],
    hours_text: guide?.hoursText ?? null, child_ok: null, start: null, end: null, deadline: null,
    affected: "", comment_how: null, positions: [],
  };
});

// Include a guide only while the ID, name and public road address still match.
const activeGuides = nearbyShops.flatMap(shop => {
  const guide = guides[shop.id];
  return guide && shop.url === guide.url ? [guide] : [];
});

// The partner locator is shared by several stores. Keep a single link with all matched names.
export const shopReferences = [...new Set(activeGuides.map(guide => guide.url))].flatMap(url => {
  const matches = activeGuides.filter(guide => guide.url === url);
  const first = matches[0];
  return [
    { title: matches.map(g => g.name).join("·") + " · " + first.source, url, checked_at: first.checked },
    ...matches.flatMap(g => g.feature ? [{ title: g.name + " " + g.feature.title, url: g.feature.url, checked_at: g.checked }] : []),
  ];
});
