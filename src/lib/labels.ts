export const DONGS = [
  "중앙동",
  "대원1동",
  "대원2동",
  "남촌동",
  "신장1동",
  "신장2동",
  "세마동",
  "초평동",
] as const;

export type DongName = (typeof DONGS)[number];

export function facilityDate(date?: string) {
  return date ? date + " 기준" : "";
}

export const FACILITY_TYPES: Record<string, string> = {
  apartment_complex: "아파트 단지",
  bus_stop_molit: "버스정류장(국토부)",
  cctv_official: "방범·교통 CCTV",
  childcare: "어린이집",
  ev_charger: "전기차충전소",
  factory: "공장·제조시설",
  goodprice_store: "착한가격업소",
  heat_shelter: "무더위쉼터",
  hospital_clinic: "병·의원",
  indoor_air_facility: "실내공기질 관리시설",
  indoor_playground: "어린이놀이시설(실내)",
  iot_repeater: "IoT 중계기",
  kindergarten: "유치원",
  knowledge_center: "지식산업센터",
  library: "공공도서관",
  parking_lot: "공영·민영 주차장",
  pharmacy: "약국",
  protected_tree: "보호수",
  public_toilet: "공중화장실",
  rail_station: "철도·전철역",
  realtor: "공인중개사",
  school_official: "학교(초·중·고)",
  school_zone: "어린이보호구역",
  sports_facility: "체육시설",
  urban_park: "도시공원",
  welfare_facility: "복지시설",
};

export const BUILDING_CLASSES: Record<string, string> = {
  apartments: "아파트·공동주택",
  church: "교회·종교시설",
  civic: "공공·행정시설",
  commercial: "상업·근린생활",
  dormitory: "기숙사",
  entertainment: "문화·여가시설",
  garage: "차고·부속건물",
  greenhouse: "비닐하우스·온실",
  hospital: "병원·의료",
  hotel: "숙박시설",
  house: "단독주택",
  industrial: "산업·공장",
  kindergarten: "유치원·어린이집",
  library: "도서관",
  medical: "의료시설",
  office: "업무·오피스",
  post_office: "우체국",
  public: "공공청사",
  religious: "종교시설",
  residential: "주거(단독·다세대)",
  retail: "소매·상가",
  roof: "지붕·캐노피",
  school: "학교·교육",
  train_station: "철도·전철역",
  transportation: "교통시설",
  university: "대학교",
  warehouse: "창고·물류",
  yes: "일반 건축물",
};

export const HEIGHT_SOURCES: Record<string, string> = {
  overture_measured: "Overture/OSM 기재 높이",
  bldrgst_height: "건축물대장 기재 높이",
  bldrgst_floors: "건축물대장 층수로 계산",
  floors_derived: "Overture 층수로 계산",
  floors_derived_local: "주변 상가·거래 층수로 추정한 하한",
  estimated_default: "용도 기본값",
};

export function buildingFacts(record: {
  h: number; hs: string; fl: number | null; rg_fl: number | null;
}) {
  const estimated = record.hs !== "overture_measured" && record.hs !== "bldrgst_height";
  const tag = estimated ? "추정 높이" : undefined;
  const height = (tag ?? "높이") + " " + record.h + " m · " + labelOf(HEIGHT_SOURCES, record.hs);
  const floors = record.rg_fl != null ? "건축물대장 지상 " + record.rg_fl + "층"
    : record.fl ? "Overture " + record.fl + "층" : "층수 정보 없음";
  return { tag, height, floors };
}

export const COORD_PRECISIONS: Record<string, string> = {
  address_point: "도로명주소 대표점",
  complex_center: "아파트 단지 대표 위치",
  exact: "확인된 위치",
  interpolated: "추정 위치",
  low_precision_centroid: "대략 위치",
};

export const EVENT_CATEGORIES: Record<string, string> = {
  notice_policy: "공지·정책",
  urban_development: "도시개발",
  job_education: "채용·교육",
  safety_health: "안전·보건",
  council_news: "시의회",
  traffic_road: "교통·도로",
  welfare_subsidy: "복지·지원",
  event_festival: "행사·문화",
};

export const LANDUSE_LABELS: Record<string, string> = {
  landuse_residential: "주거",
  landuse_village_green: "마을 녹지",
  landuse_park: "공원",
  landuse_farmland: "농지",
  natural_wood: "수목",
  landuse_industrial: "공업",
  landuse_commercial: "상업",
  landuse_construction: "공사 중",
  landuse_grass: "초지",
  landuse_cemetery: "묘지",
  landuse_forest: "산림",
  landuse_farmyard: "농가",
  landuse_railway: "철도 용지",
  landuse_religious: "종교",
  landuse_retail: "소매",
  landuse_brownfield: "이전적지",
  landuse_education: "교육",
  landuse_greenhouse_horticulture: "원예 온실",
  landuse_military: "군사",
  landuse_yes: "기타 토지이용",
};

export const ROAD_CLASS_LABELS: Record<string, string> = {
  motorway: "고속도로",
  trunk: "간선",
  primary: "주요 도로",
  secondary: "보조 간선",
  tertiary: "집산 도로",
  residential: "주거 도로",
  living_street: "생활 도로",
  unclassified: "미분류 도로",
  service: "이면·서비스 도로",
  pedestrian: "보행자 도로",
  footway: "보도",
  path: "오솔길",
  cycleway: "자전거도로",
  track: "농로·임도",
  steps: "계단",
  standard_gauge: "철도",
  unknown: "기타",
};

export function labelOf(map: Record<string, string>, key: string | null | undefined, fallback = "정보 없음") {
  if (!key) return fallback;
  return map[key] ?? key;
}

export function weatherLabel(code: number | null | undefined) {
  if (code == null) return "";
  if (code === 0) return "맑음";
  if (code === 1) return "대체로 맑음";
  if (code === 2) return "구름 조금";
  if (code === 3) return "흐림";
  if (code === 45 || code === 48) return "안개";
  if (code >= 51 && code <= 57) return "이슬비";
  if (code >= 61 && code <= 67) return "비";
  if (code >= 71 && code <= 77) return "눈";
  if (code >= 80 && code <= 82) return "소나기";
  if (code >= 85 && code <= 86) return "눈 소나기";
  if ([95,96,99].includes(code)) return "뇌우";
  return "";
}
