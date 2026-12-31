import type { Feature } from "@/lib/map/neighborhood-points";
import { landmarks } from "@/lib/map/site-directory";
import { civicPlaces } from "@/lib/map/civic-places";
import parking from "@/lib/map/parking.json";
import welfare from "@/lib/map/municipal-welfare.json";
import culture from "@/lib/map/municipal-culture.json";
import marts from "@/lib/map/marts.json";

type Anchor = { address?: string; lat?: number; lon?: number };
const offices = civicPlaces.filter(([kind]) => kind === "community_center")
  .map(([, name, address, lon, lat]) => ({name, address, lat, lon}));

// Destination = a separately verified building, never a claim that the
// entrance, individual charger or restroom is exactly at this coordinate.
export function verifiedServices(libraries: (Anchor & {name: string})[]): Feature[] {
  const result: Feature[] = [];
  function add(t: "public_toilet" | "ev_charger", n: string, road: string, anchor: Anchor | undefined, note: string) {
    const { address, lon, lat } = anchor ?? {};
    const street = address?.split("(")[0].replace(/\s/g, "");
    if (lon == null || lat == null || street !== ("경기도 오산시 " + road).replace(/\s/g, "")) return;
    result.push({
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { t, n, addr: "경기도 오산시 " + road, prec: "representative", representative: "시설 대표점", note },
    });
  }

  // 경기도 물정보시스템 공중화장실 목록 772, 782, 786쪽, 2026-12-31 열람.
  // The legacy 청학로 65 record contradicts the library's move to 청학로 80.
  add("public_toilet", "꿈두레도서관 화장실", "세마역로 20", libraries.find(x => x.name === "오산시 꿈두레도서관"),
    "09:00~18:00 · 도서관이 쉬는 날은 개방 여부를 확인하세요.");
  add("public_toilet", "오산남부종합사회복지관 화장실", "오산로132번길 28-5", welfare.find(x => x.name === "오산남부종합사회복지관"),
    "09:00~18:00 · 복지관 휴관일에는 이용이 어려울 수 있어요.");
  add("public_toilet", "오색문화체육센터 화장실", "오산천로 271", culture.find(x => x.name === "오산오색문화체육센터"),
    "06:00~21:30 · 센터 휴관일에는 이용이 어려울 수 있어요.");
  add("public_toilet", "오산대역 화장실", "청학로 236", landmarks.find(x => x.name === "오산대역"),
    "평일 04:35~다음 날 00:24 · 주말과 공휴일 04:35~다음 날 00:14");

  // 무공해차 통합누리집 → 충전소 찾기 → 다운로드, 2026-12-31 11시.
  // Independently checked unrestricted entries at known sites. No live state.
  const office = (dong: string) => offices.find(x => x.name === dong + " 행정복지센터");
  add("ev_charger", "중앙동 행정복지센터", "경기대로 307", office("중앙동"), "에버온 · 24시간");
  add("ev_charger", "대원1동 행정복지센터", "오산로132번길 28", office("대원1동"), "에버온 · 평일 09:00~18:00");
  add("ev_charger", "세마동 행정복지센터", "독산성로 419", office("세마동"), "에버온 · 평일 09:00~18:00");
  add("ev_charger", "신장1동 행정복지센터", "문헌공로 45", office("신장1동"),
    "한국자동차환경협회 24시간 · 에버온 평일 09:00~18:00");
  add("ev_charger", "오산시청 부설주차장", "성호대로 141", parking.rows.find(x => x.name === "오산시청 부설주차장"),
    "야외 현대엔지니어링 24시간 · 한국전력공사 09:00~18:00");
  add("ev_charger", "롯데마트 오산점", "경기대로 271", marts.find(x => x.name === "롯데마트 오산점"),
    "4층 주차장 이브이시스 · 10:00~23:00 · 매장 휴무일 확인");
  add("ev_charger", "이마트 오산점", "경기대로 181", marts.find(x => x.name === "이마트 오산점"),
    "5층 주차장 SK일렉링크 · 10:00~22:00 · 매장 휴무일 확인");
  return result;
}
