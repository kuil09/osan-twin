import { legacyServiceLayers } from "@/lib/map/legacy-layers";
import libraries from "./municipal-libraries.json";
import welfare from "./municipal-welfare.json";
import { parks, peacePark } from "./parks";

export type Feature = {
  geometry: { type: string; coordinates: number[] };
  properties: {
    n: string; t: string; addr?: string; hd?: string; prec: string; reference_date?: string;
    representative?: string; note?: string; cs?: string; source_id?: string;
  };
};
type Library = { name: string; address: string; lat: number; lon: number };
export type Events = { verified_services: { libraries: Library[] } };

const normalize = (text?: string | null) => (text ?? "").replace(/\s/g, "");
const key = (name: string, address?: string) => normalize(name) + "|" + normalize(address?.split("(")[0]);
const parkKey = (name: string) => normalize(name).replace(/-/g, "");
// Names in the older standard data. Require the original matching site too.
const formerNames: Record<string, string> = {
  "수변공원154호": "달빛호수공원",
  "세교2지구제2호수변공원": "누읍개울공원",
  "양산동근린공원": "양산제1근린공원",
  "세교2지구제1호수변공원": "궐동개울공원",
};
// The older dataset used different parcels within these named parks.
// Only replace rows matching both a listed name/alias and the old address.
const legacyParcels: Record<string, string> = {
  "41370-00125": "경기도 오산시 청학동 273",
  "41370-00126": "경기도 오산시 벌음동 산33-7",
  "41370-00051": "경기도 오산시 내삼미동 879",
  "41370-00002": "경기도 오산시 수청동 87-16",
  "41370-00157": "경기도 오산시 궐동 828",
};
const miniature = welfare.find(item => item.name === "오산미니어처빌리지")!;
const family = welfare.find(item => item.name === "오산시가족센터")!;
const complex = "남촌동복합청사 대표점";

export function neighborhoodPoints(features: Feature[], events: Events): Feature[] {
  const branches = new Map(events.verified_services.libraries.map(l => [key(l.name, l.address), l]));
  const parkNames = new Map([...parks, peacePark].flatMap(p =>
    [p.name, p.sourceName, ...p.aliases ?? []].map(n => [parkKey(n), p] as const)));
  const result: Feature[] = [];
  const seen = new Set<string>();
  function add(properties: Feature["properties"], lon: number, lat: number) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    // Different occupants can share a point; branches can share a name.
    const id = JSON.stringify([properties.t, normalize(properties.n), normalize(properties.addr), lon, lat]);
    if (seen.has(id)) return;
    seen.add(id);
    result.push({ properties, geometry: { type: "Point", coordinates: [lon, lat] } });
  }
  for (const { geometry, properties: p } of features) {
    if (legacyServiceLayers.has(p.t)) continue;
    if (geometry.type !== "Point" || !p.n) continue;
    const [lon, lat] = geometry.coordinates;
    // Two out-of-city disclosure coordinates were replaced with the verified
    // apartment address. Keep estimates separate from exact destinations.
    if (p.t === "childcare" && p.prec === "complex_center" && p.cs === "apt_profiles" &&
        p.source_id === "childcare_84" && p.addr && p.reference_date) {
      add({ ...p, representative: "아파트 단지 대표점",
        note: "단지 안에서 어린이집의 동과 출입구를 따로 확인하세요." }, lon, lat);
      continue;
    }
    if (p.prec === "address_point" && p.cs === "address_book" && p.addr && p.representative) {
      add(p, lon, lat);
      continue;
    }
    if (p.prec !== "exact") continue;
    if (p.t === "library") {
      const branch = branches.get(key(p.n, p.addr));
      if (branch) {
        const cheonghak = branch.name === "오산시 청학도서관";
        add({ ...p, representative: cheonghak ? complex : "도서관 대표점",
          note: cheonghak ? "청학도서관은 청사 B동에 있어요." : undefined }, branch.lon, branch.lat);
        continue;
      }
    }
    if (p.t === "indoor_playground" && p.n === "오산시 가족센터 실내놀이시설" &&
        key("", p.addr) === key("", family.address?.split(" 남촌동")[0]) && family.lon && family.lat) {
      add({ ...p, representative: complex, note: "가족센터는 2층입니다. 놀이시설 위치와 이용 조건은 센터에 문의하세요." },
        family.lon, family.lat);
      continue;
    }
    if (p.t === "indoor_playground" && ["오신미니어처빌리지", "오산미니어처빌리지"].includes(normalize(p.n))
        && key("", p.addr) === key("", miniature.address) && miniature.lon && miniature.lat) {
      add({ ...p, n: miniature.name, addr: miniature.address, representative: "전시관 대표점",
        reference_date: miniature.referenceDate, note: "놀이시설은 상설전시와 별도입니다. 방문 전 이용 조건을 확인하세요." },
        miniature.lon, miniature.lat);
      continue;
    }
    if (p.t === "urban_park") {
      const name = parkKey(p.n);
      const park = parkNames.get(formerNames[name] ?? name);
      if (park && ((Math.abs(park.sourceLon - lon) < 0.00002 && Math.abs(park.sourceLat - lat) < 0.00002)
          || (p.addr && legacyParcels[park.managementId] === p.addr.trim()))) {
        add({ ...p, n: park.name, addr: park.address, representative: "공원 대표점",
          reference_date: park.coordDate }, park.lon, park.lat);
        continue;
      }
    }
    add(p, lon, lat);
  }
  for (const l of libraries) {
    if (!l.lat || !l.lon || !l.address || result.some(f =>
      f.properties.t === "library" && key(f.properties.n, f.properties.addr) === key(l.name, l.address))) continue;
    add({ n: l.name, t: "library", addr: l.address, prec: "representative",
      representative: "시설 대표점", note: "방문 전 출입 조건과 운영 시간을 도서관에 확인하세요." }, l.lon, l.lat);
  }
  return result;
}
