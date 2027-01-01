import { daisoStores } from "./daiso";
import { workSites } from "./works";
import { municipalSites } from "./municipal-sites";
import { landmarks, stationLostProperty } from "./site-directory";
import { parks, peacePark } from "./parks";
import { osaek } from "./osaek";
import groceries from "./local-groceries.json";
import branches from "./branches.json";
import vets from "./vets.json";
import type { HoursMap } from "../live/hours";
import marts from "./marts.json";

export type Site = {
  id: string;
  model: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  note: string;
  url: string;
  coordSource: string;
  hours?: string | null;
  daiso?: { floors:string; services:string[]; hostId?:string };
  aliases?: string[];
  checkedAt?: string;
  referenceDate?: string;
  coordDate?: string;
  hoursSource?: string;
  alternateHoursSource?: string;
  hoursCaution?: string;
  breakHours?: string;
  weeklyHours?: HoursMap;
  closedHolidays?: string[];
  closedWednesdays?: number[];
  /** A partial, third-party notice does not define any other day. */
  reportedClosures?: string[];
  /** Complete published list of closed days for each YYYY-MM (KST). */
  closureCalendar?: Record<string, number[] | undefined>;
  /** Explicit holiday openings or shortened hours, keyed by YYYY-MM-DD. */
  hoursByDate?: Record<string, string | undefined>;
  yearRound?: boolean;
  phone?: string;
  phoneLabel?: string;
  category: string;
};

// Parks use representative points. A seasonal schedule or a building with
// multiple counters cannot be accurately represented by one daily time range.
export const campsite: Site = {
  id: "malgeumteo-camping", name: "맑음터공원 캠핑장", model: "camping", category: "캠핑장",
  address: "경기도 오산시 오산천로 52", phone: "031-8036-6891",
  // Representative interior point at the campsite's public restroom, not the car park.
  lat: 37.136722, lon: 127.0629601, coordDate: "2020-03-10", checkedAt: "2026-12-31",
  url: "https://www.osan.go.kr/camping/contents.do?mId=0302000000",
  coordSource: "https://www.data.go.kr/data/15012892/standard.do", note: "",
};

export const sites: Site[] = [
  campsite, osaek,
  {
    id: "mulhyanggi-arboretum", checkedAt: "2026-12-31", model: "arboretum", category: "수목원",
    name: "물향기수목원", address: "경기도 오산시 청학로 211",
    lat: 37.16663, lon: 127.05755, phone: "031-378-1261", phoneLabel: "방문자센터",
    note: "물방울 온실과 습지생태원을 무료로 둘러볼 수 있어요. 3~10월은 09~18시, 11~2월은 09~17시 운영하며 입장은 폐장 1시간 전에 마감해요. 월요일과 1월 1일, 설날은 쉬어요. 월요일이 공휴일이나 연휴와 겹치면 다음 평일에 쉬어요.",
    url: "https://forest.gg.go.kr/forest/10320",
    coordSource: "https://mapcarta.com/W43549099",
  },
  peacePark, ...parks, ...landmarks,
  {
    id: "osan-art-museum", checkedAt: "2026-12-31", model: "museum", category: "미술관",
    name: "오산시립미술관", address: "경기도 오산시 현충로 100",
    lat: 37.16022346, lon: 127.0770823,
    note: "화요일부터 일요일까지 10~18시에 관람할 수 있어요. 월요일과 1월 1일, 설·추석 당일은 쉬어요. 전시 교체 기간에는 관람이 제한될 수 있어요.",
    url: "https://www.osan.go.kr/arts/main.do", phone: "031-379-9990",
    coordSource: "https://kor.clubrichtour.co.kr/bbs/board.php?bo_table=public_museum_artgr&wr_id=876",
  },
  // Public office coordinates from data/events.json verified_services.public_offices.
  {
    id: "osan-city-hall", checkedAt: "2026-12-31", model: "city_hall", category: "공공기관",
    name: "오산시청", address: "경기도 오산시 성호대로 141",
    lat: 37.149856, lon: 127.077485, phone: "031-8036-8036", phoneLabel: "오산시 대표",
    note: "시청 민원 업무를 보러 가기 전에 담당 부서와 필요한 서류를 확인해 주세요.",
    url: "https://www.osanedu.go.kr/sto/sto0101/viewLocation.do",
    coordSource: "https://www.openstreetmap.org/?mlat=37.149856&mlon=127.077485#map=18/37.149856/127.077485",
  },
  {
    id: "osan-health-center", checkedAt: "2026-12-31", model: "health", category: "보건소",
    name: "오산시보건소", address: "경기도 오산시 경기동로 59 (오산동)",
    lat: 37.15938, lon: 127.077822, phone: "031-8036-6064", phoneLabel: "보건소 진료 문의",
    note: "예방접종이나 검사를 받으려면 대상과 예약 여부를 미리 확인해 주세요.",
    url: "https://www.data.go.kr/data/15000736/openapi.do",
    coordSource: "https://www.data.go.kr/data/15051059/fileData.do", coordDate: "2026-09-30",
  },
  {
    id: "osan-post-office", checkedAt: "2026-12-31", model: "post", category: "우체국",
    name: "오산우체국", address: "경기도 오산시 성호대로 85",
    lat: 37.149105, lon: 127.070874, phone: "031-374-2001",
    note: "우편과 금융 창구의 마감 시간이 달라요. 당일 발송이 필요하면 접수 마감 시간을 확인해 주세요.",
    url: "https://kphi.koreapost.go.kr/447/subIndex/2816.do",
    coordSource: "https://www.openstreetmap.org/?mlat=37.149105&mlon=127.070874#map=18/37.149105/127.070874",
  },
  {
    id: "hwaseong-osan-education", checkedAt: "2026-12-31", model: "education", category: "교육기관",
    name: "화성오산교육지원청", address: "경기도 오산시 북삼미로 119",
    lat: 37.185873, lon: 127.06188, phone: "031-371-0600", phoneLabel: "교육지원청 대표",
    note: "전학이나 학교 배정에 관해 상담할 때는 학생의 학교급과 거주지를 알려 주세요.",
    url: "https://www.goehs.kr/goehs/cm/cntnts/cntntsView.do?cntntsId=2172&mi=18193",
    coordSource: "https://www.data.go.kr/data/15013115/standard.do",
  },
  {
    id: "osan-sports-center", checkedAt: "2026-12-31", model: "sports", category: "체육시설",
    name: "오산스포츠센터", address: "경기도 오산시 경기동로 33 (오산동)",
    lat: 37.1586949, lon: 127.07565514, phone: "031-371-1717", phoneLabel: "시설 문의",
    note: "강습과 자유 이용 시간이 달라요. 방문 전에 종목별 시간표와 접수 일정을 확인해 주세요.",
    url: "https://www.osansports.or.kr/fmcs/7",
    coordSource: "https://www.osuc.or.kr/cms/content/view/281",
  },
  {
    id: "osan-station", checkedAt: "2026-12-31", model: "station", name: "오산역", address: "경기도 오산시 역광장로 59",
    category: "전철·일반열차·버스 환승", lat: 37.14547, lon: 127.06671,
    phone: "031-374-7788", phoneLabel: "역 유실물 문의",
    note: "", url: stationLostProperty, coordSource: "https://k-raildex.com/stations/stn-osan/",
  },
  ...municipalSites, ...marts, ...branches, ...groceries, ...vets, ...daisoStores, ...workSites,
];
