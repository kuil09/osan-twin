import { DAY_MS, seoulDay } from "@/lib/service-day";

export const terminal = {
  checkedAt: "2026-12-31",
  booking: "https://www.bustago.or.kr/newweb/kr/ticket/ticket.do",
  routes: "https://www.gbis.go.kr/service/busInfo/outBus.action?cmd=outBusList2",
  phone: "1688-0689",
  directory: "https://transportation.asamaru.net/시외버스/터미널/오산역환승센터/",
  platform: "https://algota.kr/bus-terminal/osan/",
};

// These are published examples at Osan, never live departures. Route and
// boarding point are cross-checked against the GBIS stop sequences in data/.
export const transfers = [
  {
    destination: "동서울", routes: ["8135"], origin: "오산역", via: "가천대 → 장지역 → 가락시장역 → 잠실역 → 동서울터미널",
    asOf: "2026-12-13", source: "오산 출발 조회표",
    url: "https://allnosun.com/terminal/6vvgY/intercity/6o1wX",
    times: ["06:00","06:50","10:50","11:40","16:00","17:00"],
    caution: "경기버스정보의 막차 시각과 예매 자료가 달라요. 늦은 오후에 출발한다면 예매처에서 마지막 편을 확인하세요.",
    contact: "환승센터", phone: terminal.phone,
  },
  {
    destination: "김포공항", routes: ["8848"], origin: "오산역", via: "오산대역 후문 → 김포공항 국제선 → 국내선",
    asOf: "2025-07-01", source: "대원고속 시간표",
    url: "https://www.buspia.co.kr/subpage/bus/air_info.php?route=24",
    // The operator's older 05:10 conflicts with the 05:00 reservation listing.
    // Do not show either as a guaranteed departure or count them as two buses.
    times: ["11:00","17:00"],
    caution: "새벽 첫차는 예매 자료에 05:00, 운수사 표에 05:10으로 나와요. 승차권의 출발 시각을 확인하세요.",
    alternate: "https://algota.kr/bus-terminal/osan/intercity/",
    contact: "신동탄영업소", phone: "070-4117-1217",
  },
  {
    destination: "인천공항", routes: ["8834","8834-1"], origin: "안성", via: "안성 → 공도 → 오산역 → 인천공항 T1 → T2",
    asOf: "2026-10-08", source: "대원고속 시간표",
    url: "https://www.buspia.co.kr/subpage/bus/air_info.php?route=18",
    // Operator timetable, 오산 column. A filled 세마역 column marks 8834-1.
    times: ["05:10","05:50","06:30","07:10","07:50","08:50","10:10","12:00","12:40",
      "13:30","15:00","16:00","17:10","18:20","19:10","19:50","20:40"],
    sema: ["07:10","07:50","08:50","10:10","15:00","16:00","17:10","18:20"],
    caution: "안성에서 출발해 오산에 들러요. 오산 통과 시각은 도로 상황에 따라 달라질 수 있어요.",
    contact: "안성영업소", phone: "031-675-5483",
  },
];

export function transferDate(now: number, tomorrow: boolean) {
  const day = seoulDay(new Date(now + (tomorrow ? DAY_MS : 0)));
  const label = day.holiday || (day.weekday === 7 ? "일요일" : day.weekday === 6 ? "토요일" : "평일");
  return { ...day, label };
}
