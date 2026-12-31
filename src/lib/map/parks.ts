import type { Site } from "./sites";

// 경기도_오산시_도시공원정보, 2026-12-15 기준 110곳 중 1 ha 이상 31곳.
// 관리번호를 기준으로 구분하며 세교 숲길은 원문과 같이 하나의 공원으로 집계한다.
export const parkSource = "https://www.data.go.kr/data/15012890/standard.do";
export const parkCsv = "https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007806344&fileDetailSn=1";
const office = "https://www.osan.go.kr/branch/contents.do?mId=0110010700";
// 환경사업소 공통 공지사항. 개별 공원의 공지 전용 게시판은 아니다.
const notices = "https://www.osan.go.kr/branch/contents.do?mId=0110020000";
const guide = "https://www.osan.go.kr/depart/contents.do?mId=0907060000";

export type ParkSite = Site & {
  areaM2: number;
  areaSource: string;
  managementId: string;
  manager: string;
  managerUrl: string;
  noticeUrl: string;
  amenities: string[];
  sourceName: string;
  sourceLat: number;
  sourceLon: number;
  coordDate: string;
  phone: string;
};

type ParkRow = [
  number: string, officialName: string, category: string, address: string, lat: number,
  lon: number, areaM2: number, facilities: string[], phone: string,
];

const rows: ParkRow[] = [
  ["41370-00125", "세교2근린공원1호(삼남,미리내,비움,그린케어,마중,파밍,건강숲길,그늘숲공원)", "근린공원", "경기도 오산시 궐동 749 일원", 37.14843597, 127.050332, 463106, ["화장실"], "031-8036-6472"],
  ["41370-00147", "죽미령유엔역사공원", "역사공원", "경기도 오산시 내삼미동 산70-3번지", 37.1836867, 127.0517534, 211486, ["조합놀이대", "모래놀이터"], "031-8036-6482"],
  ["41370-00051", "문헌근린공원", "근린공원", "경기도 오산시 내삼미동 879 일원", 37.17424935, 127.053446, 96411, ["풋살장", "농구대", "화장실"], "031-8036-6483"],
  ["41370-00049", "고인돌역사공원", "역사공원", "경기도 오산시 금암동 520", 37.172348, 127.0489504, 94292, ["화장실", "야외무대"], "031-8036-6483"],
  ["41370-00144", "맑음터공원", "문화공원", "경기도 오산시 오산동 750-1 일원", 37.14126173, 127.0639341, 89215, ["농구장", "배드민턴장", "인라인장", "족구장", "조합놀이대", "모래놀이터", "화장실", "야외무대", "전망대", "벽천", "폭포", "바닥분수"], "031-8036-6475"],
  ["41370-00055", "은빛개울공원-2", "수변공원", "경기도 오산시 금암동 511", 37.177558, 127.046336, 81552, ["농구장", "음악분수", "화장실"], "031-8036-6483"],
  ["41370-00046", "죽미근린공원", "근린공원", "경기도 오산시 세교동 620", 37.18260022, 127.0460473, 73088, ["조합놀이대", "화장실"], "031-8036-6482"],
  ["41370-00048", "여계근린공원", "근린공원", "경기도 오산시 금암동 514", 37.173118, 127.0421033, 65574, [], "031-8036-6483"],
  ["41370-00057", "죽미체육공원-1", "체육공원", "경기도 오산시 세교동 627 일원", 37.17940588, 127.0421266, 41642, ["배드민턴장", "테니스장", "배구장", "농구장", "이동식 화장실"], "031-8036-6483"],
  ["41370-00047", "느티근린공원", "근린공원", "경기도 오산시 금암동 497", 37.17697616, 127.0501797, 38604, ["배드민턴장", "화장실"], "031-8036-6483"],
  ["41370-00126", "세교근린공원2호(지혜,마을,리기다,또래숲)", "근린공원", "경기도 오산시 벌음동 산38", 37.1370982527, 127.0426713273, 38018, [], "031-8036-6472"],
  ["41370-00002", "수청근린공원", "근린공원", "경기도 오산시 수청동 산32-1", 37.1628991117, 127.0683947246, 35213, ["화장실", "폭포"], "031-8036-6484"],
  ["41370-00115", "가장제2근린공원", "근린공원", "경기도 오산시 가장동 385-1 일원", 37.1679741, 127.0311398, 28181, [], "031-8036-6472"],
  ["41370-00054", "은빛개울공원-1", "수변공원", "경기도 오산시 세교동 622-2일원", 37.18667489, 127.0404288, 28158, ["화장실", "실개울"], "031-8036-6483"],
  ["41370-00085", "꽃다리근린공원", "근린공원", "경기도 오산시 금암동 484 일원", 37.17987143, 127.047792, 26088, [], "031-8036-6483"],
  ["41370-00157", "죽담체육공원", "체육공원", "경기도 오산시 궐동 산45-3일원", 37.163352, 127.0484592, 23134, ["모래놀이터", "화장실"], "031-8036-6472"],
  ["41370-00050", "금바위근린공원", "근린공원", "경기도 오산시 금암동 541 일원", 37.170219, 127.0470934, 20855, ["모래놀이터"], "031-8036-6483"],
  ["41370-00053", "아래뜰근린공원", "근린공원", "경기도 오산시 수청동 623-1", 37.16834437, 127.064641, 17847, ["화장실", "바닥분수"], "031-8036-6484"],
  ["41370-00058", "죽미체육공원-2", "체육공원", "경기도 오산시 세교동 619", 37.180621, 127.0452717, 17831, ["농구장", "배구장", "배드민턴장", "축구장", "다목적운동장", "화장실"], "031-8036-6483"],
  ["41370-00154", "달빛호수공원", "수변공원", "경기도 오산시 원동 715-8일원", 37.140907, 127.091507, 17692, ["실개울", "바닥분수"], "031-8036-6475"],
  ["41370-00056", "안삼미근린공원", "근린공원", "경기도 오산시 내삼미동 895-1", 37.17410177, 127.0621819, 15510, ["농구장", "실개울"], "031-8036-6484"],
  ["41370-00052", "도원근린공원", "근린공원", "경기도 오산시 수청동 624", 37.1709508, 127.066873, 14644, ["조합놀이대", "화장실", "벽천", "실개울", "방지연못"], "031-8036-6484"],
  ["41370-00128", "누읍개울공원", "수변공원", "경기도 오산시 누읍동 695-1 일원", 37.13994518, 127.045527, 14213, [], "031-8036-6472"],
  ["41370-00081", "양산제1근린공원", "근린공원", "경기도 오산시 양산동 667-5", 37.195742, 127.0316402, 13989, ["조합놀이대", "모래놀이터", "화장실", "야외무대", "바닥분수"], "031-8036-6482"],
  ["41370-00127", "궐동개울공원", "수변공원", "경기도 오산시 궐동 802", 37.16089839, 127.0499202, 12759, [], "031-8036-6472"],
  ["41370-00145", "가장동체육공원", "체육공원", "경기도 오산시 가장동 382-4", 37.164782, 127.041189, 11856, [], "031-8036-6472"],
  ["41370-00078", "외삼미근린공원", "근린공원", "경기도 오산시 외삼미동 645번지 일원", 37.193834, 127.0621908, 11549, ["야외헬스기구", "조합놀이대", "화장실", "파고라", "등의자", "바닥분수"], "031-8036-6482"],
  ["41370-00025", "운암제2근린공원", "근린공원", "경기도 오산시 원동 814-1", 37.14821037, 127.0771323, 11008, ["배드민턴장", "농구장", "조합놀이대", "모래놀이터", "화장실"], "031-8036-6475"],
  ["41370-00086", "필봉근린공원", "근린공원", "경기도 오산시 내삼미동 899-3", 37.173543, 127.0682011, 10443, ["풋살장", "화장실"], "031-8036-6484"],
  ["41370-00076", "가장근린공원", "근린공원", "경기도 오산시 가장동 375-7", 37.161734, 127.0401851, 10031, ["다목적구장", "화장실"], "031-8036-6472"],
  ["41370-00024", "운암제1근린공원", "근린공원", "경기도 오산시 오산동 920-1", 37.156014, 127.076412, 10021, ["농구장", "조합놀이대", "화장실"], "031-8036-6466"],
];

// The city register locates these two sites outside their mapped park polygons.
// Keep the municipal coordinates for auditing. Display the area-weighted polygon
// centroids in WGS84, distinct from the campsite and from individual entrances.
const details: Record<string, Partial<ParkSite>> = {
  "41370-00049": {
    id: "goindol-park", name: "고인돌공원", aliases: ["세교고인돌공원", "금암리 지석묘군"],
    lat: 37.1739603, lon: 127.0494807,
    coordSource: "https://www.openstreetmap.org/way/468587337", coordDate: "2026-02-21",
    url: "https://gnews.gg.go.kr/news/news_detail.do?number=202405021406102502C094&s_code=CALL",
    note: "산책로를 따라 금암리 고인돌과 잔디광장을 둘러볼 수 있어요. 유아숲체험원과 야외무대가 있어요.",
  },
  "41370-00144": {
    id: "malgeumteo-park", name: "맑음터공원", aliases: ["맑음터 공원", "오산 맑음터공원", "오산에코리움"],
    address: "경기도 오산시 오산천로 52", lat: 37.1370771, lon: 127.0639703,
    coordSource: "https://www.openstreetmap.org/way/1317056367", coordDate: "2026-05-21",
    url: "https://www.gg.go.kr/myggd/vol186/vol186_2_5.php",
    note: "생태 전시관 에코리움과 인라인장, 모래놀이터가 있어요. 캠핑장 예약과 입장은 별도로 확인해 주세요.",
  },
  "41370-00147": {
    id: "jukmiryeong-peace-park", name: "죽미령평화공원", model: "memorial",
    address: "경기도 오산시 경기대로 742", aliases: ["오산죽미령평화공원"],
    url: "https://osan.go.kr/osanunm/main.do",
    note: "유엔군 초전기념관과 스미스 평화관, 평화놀이터가 있어요. 전시관 이용시간은 별도로 확인해 주세요.",
  },
  "41370-00051": {
    url: "https://gnews.gg.go.kr/briefing/brief_sigun_view.do?BS_CODE=s017&number=93360",
    note: "생태복원 숲과 풋살장, 농구대가 있어요.",
  },
  "41370-00057": { url: "https://www.osuc.or.kr/cms/content/view/239" },
  "41370-00058": { url: "https://www.osuc.or.kr/cms/content/view/239" },
  "41370-00157": { url: "https://www.osuc.or.kr/cms/content/view/248", aliases: ["세교2지구 체육공원"] },
  "41370-00125": { aliases: ["세교2지구 제1호 근린공원", "마중숲 공원"] },
  "41370-00126": { aliases: ["세교2지구 제2호 근린공원"] },
  "41370-00002": { aliases: ["수청공원", "수청근린공원 현충탑"] },
  "41370-00050": { aliases: ["금바위공원"] },
  "41370-00085": { aliases: ["꽃다리공원"] },
};

function toPark(row: ParkRow): ParkSite {
  const [managementId, sourceName, category, address, sourceLat, sourceLon, areaM2, amenities, phone] = row;
  const info = details[managementId] ?? {};
  const name = info.name ?? sourceName.split("(")[0].replace(/-(\d)$/, " $1");
  const aliases = [...new Set([sourceName, ...(info.aliases ?? [])])].filter(alias => alias !== name);
  const description = info.note ?? (amenities.length ? "주요 시설은 " + amenities.join(", ") + "입니다." : "");
  return {
    id: "park-" + managementId, model: "park", category, name, managementId, sourceName,
    manager: "오산시 환경사업소 도시공원과", managerUrl: office, noticeUrl: notices,
    address, phone, amenities, areaM2, areaSource: parkSource, url: guide,
    sourceLat, sourceLon, lat: sourceLat, lon: sourceLon, coordSource: parkSource,
    referenceDate: "2026-12-15", coordDate: "2026-12-15", checkedAt: "2026-12-31",
    ...info, aliases,
    note: [`면적 ${areaM2.toLocaleString("ko-KR")}㎡`, description].filter(Boolean).join(" · "),
  };
}

const largeParks = rows.map(toPark);
// The memorial is already registered in sites.ts. Keep its ID and do not add a second marker.
export const peacePark = largeParks.find(site => site.id === "jukmiryeong-peace-park")!;
export const parks = largeParks.filter(site => site !== peacePark);
