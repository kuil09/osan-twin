// Compact projection of data/osan_life.json.waste_rules. Tests check the full snapshot.
export const wasteSources = {
  disposal: "https://www.osan.go.kr/depart/contents.do?mId=0602010000",
  food: "https://www.osan.go.kr/depart/contents.do?mId=0602020000",
  sorting: "https://www.osan.go.kr/depart/contents.do?mId=0602030000",
  placement: "https://www.osan.go.kr/depart/contents.do?mId=0602040200",
  bulkyGuide: "https://www.osan.go.kr/depart/contents.do?mId=0601010000",
  collectors: "https://www.osan.go.kr/depart/contents.do?mId=0601050000",
  bulkyCollectors: "https://www.data.go.kr/data/15097809/fileData.do?recommendDataYn=Y",
  fees: "https://www.osuc.or.kr/brd/board/339/L/menu/211",
  sellers: "https://www.osuc.or.kr/brd/board/340/L/menu/214",
  recycling: "https://www.wasteguide.or.kr/front/dischargeMethod/dictionaryView.do?niIdx=633",
  bulky: "https://www.bbegi.com/",
  appliances: "https://www.15990903.or.kr/portal/reserve/reserve.do",
};

export const wasteCheckedAt = "2026-12-31";

export const wastePhones = {
  food: "031-8036-6711",
  cancel: "031-8036-6736",
  appliances: "1599-0903",
};

export const bagPrices: Record<string, Record<string, number>> = {
  일반용_분홍색: { "3L": 100, "5L": 140, "10L": 260, "20L": 480, "30L": 720, "50L": 1200, "75L": 2000 },
  재사용용_연그린색: { "5L": 140, "10L": 260, "20L": 480 },
  음식물_황색: { "1L": 40, "2L": 80, "3L": 130, "5L": 220, "10L": 440, "20L": 880 },
  소량폐기물마대_동행정복지센터판매: { "30L": 1500, "50L": 2000 },
};

export const stickerValues = [1000, 2000, 5000, 10000];

export const collectors = [
  { name: "신일(주)", phone: "031-374-2767", areas: ["원동", "부산동", "두곡동", "벌음동", "탑동"] },
  { name: "진흥환경(주)", phone: "031-374-5577", areas: ["오산동", "갈곶동", "고현동", "청호동"] },
  { name: "(주)이알에스", phone: "031-374-9466", areas: ["금암동", "서랑동", "세교동", "양산동", "지곶동", "외삼미동"] },
  { name: "대성에코(주)", phone: "031-375-2454", areas: ["내삼미동", "가장동", "서동", "수청동", "누읍동"] },
  { name: "바른기업(주)", phone: "031-378-1680", areas: ["가수동", "궐동", "청학동", "은계동"] },
];

// The administrative dong may span multiple routes. Only accept a lot address
// or the legal dong in a road address, never a building name or street prefix.
export function wasteDistrict(address = "") {
  const local = address.trim().replace(/^(?:경기(?:도)?\s+)?오산시\s+/, "");
  const lot = local.match(/^([가-힣]+동)(?=$|\s+산?\s*\d)/)?.[1];
  const road = local.match(/^[^\s]+(?:로|길)\s+\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*\s*\(\s*([가-힣]+동)\s*[,)]/)?.[1];
  const dong = lot ?? road;
  if (!dong || !collectors.some(company => company.areas.includes(dong))) return;
  const names = local.split(/[\s(),]+/);
  if (collectors.some(company => company.areas.some(area => area !== dong && names.includes(area)))) return;
  return dong;
}

export function wasteContacts(address = "") {
  const dong = wasteDistrict(address);
  const first = dong && collectors.find(company => company.areas.includes(dong));
  return { dong, companies: first ? [first, ...collectors.filter(c => c !== first)] : collectors };
}
