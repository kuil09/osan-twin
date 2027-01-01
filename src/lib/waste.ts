import { DAY_MS, holidayDates, seoulDay } from "./service-day";

// Compact projection of data/osan_life.json.waste_rules. Tests check the full snapshot.
export const wasteSources = {
  bagPrices: "https://www.data.go.kr/data/15025538/standard.do",
  standard: "https://www.data.go.kr/data/15025450/standard.do",
  regionalFile: "https://file.localdata.go.kr/file/household_waste_info/info",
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

export const bagPriceReferenceDate = "2026-08-25";
export const wasteCheckedAt = "2026-12-31";

export const wastePhones = {
  schedule: "031-8036-6715",
  food: "031-8036-6711",
  cancel: "031-8036-6736",
  appliances: "1599-0903",
};

export const wasteReferenceDate = "2026-11-27";
export const regularWindows = "일~금요일 20:00부터 다음 날 05:00까지";

// Day of week identifies the evening that starts a doorstep disposal window.
// A holiday affects collection, not necessarily either adjacent evening.
export function wasteSchedule(at: Date) {
  const now = seoulDay(at);
  const midnight = Date.parse(now.date + "T00:00:00+09:00");
  const hour = 3_600_000;
  const refreshAt = midnight + (now.minute < 300 ? 5 : now.minute < 1200 ? 20 : 24) * hour;
  const early = now.minute < 300 && now.weekday !== 7;
  const offset = early ? -1 : now.weekday === 6 ? 1 : 0;
  const start = seoulDay(new Date(midnight + offset * DAY_MS));
  const end = seoulDay(new Date(midnight + (offset + 1) * DAY_MS));
  const active = early || (offset === 0 && now.minute >= 1200);
  const holiday = [now, start, end].find(day => day.holiday === "설날" || day.holiday === "추석");
  const notice = holiday
    ? holiday.month + "월 " + holiday.dayOfMonth + "일 " + holiday.holiday + "은 수거하지 않아요. 배출 전 연휴 안내를 확인하세요."
    : "";
  const label = early ? "오늘 새벽 05:00까지"
    : offset === 1 ? "내일 일요일 20:00 ~ 월요일 05:00"
    : "오늘 20:00 ~ 내일 05:00";
  const covered = start.date >= wasteReferenceDate && holidayDates.has(end.date.slice(0, 4) + "-01-01");
  const prefix = notice || !covered ? "평소 배출 시간" : active ? "지금은 문전 배출 시간" : "다음 문전 배출";
  return { label, prefix, notice, refreshAt };
}

export const bagPrices: Record<string, Record<string, number>> = {
  일반용_분홍색: { "3L": 100, "5L": 140, "10L": 260, "20L": 480, "30L": 720, "50L": 1200, "75L": 2000 },
  재사용용_연그린색: { "5L": 140, "10L": 260, "20L": 480 },
  음식물_황색: { "1L": 40, "2L": 80, "3L": 130, "5L": 220, "10L": 440, "20L": 880 },
  소량폐기물마대_동행정복지센터판매: { "20L": 1500, "50L": 2000 },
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
