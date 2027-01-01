import layout from "../../../lib/map/osaek-layout.json";
import directory from "../../../lib/map/osaek-shops.json";
import parking from "../../../lib/map/parking.json";

export type Point = { x: number; y: number };
export type Location = { lat: number; lon: number };
export type Shop = { name: string; item: string; group: string; unit?: string };
export type Building = Location & Point & { address: string; shops: Shop[]; lane: string; id: string };

// Straighten the slight skew in Osan-ro. Stretch the two small central
// blocks on the diagram so their junctions stay usable on a phone.
// Never use these drawing units for external directions.
const parallels = [
  [37.15365, 40], [37.15280, 116], [37.15179, 210],
  [37.15116, 302], [37.14899, 444],
];

export function project({ lat, lon }: Location): Point {
  const north = lat + .025 * (lon - 127.0686);
  const i = parallels.findIndex(([value], index) => index > 0 && value <= north);
  const row = i < 0 ? parallels.length - 1 : i;
  const [a, y] = parallels[row - 1], [b, bottom] = parallels[row];
  return {
    x: 48 + (lon - 127.06859 - .04 * (lat - 37.15113)) * 113600,
    y: y + (bottom - y) * (a - north) / (a - b),
  };
}

// The same ground axes place the raised clay streets and their tap targets.
function route(id: keyof typeof layout.paths) {
  const { color, segments } = layout.paths[id];
  return { id, color, path: segments.map(([x,y,a,b])=>`M${x} ${y}L${a} ${b}`).join("") };
}

export const lanes = [
  { name: "빨강길", road: "시장길", tone: "#b83840", ...route("red"),
    theme: "옷·신발·생활잡화", note: "성호대로에서 시장 안으로 길게 이어져요. 오산로에 가까운 쪽이 빨강길이에요.",
    x: 114, y: 383 },
  { name: "녹색길", road: "성호새싹길", tone: "#12664a", ...route("green"),
    theme: "채소·과일·생선", note: "성호초등학교 옆길을 따라 올라가면 미소거리와 아름거리, 맘스거리를 차례로 만나요.",
    x: 240, y: 383 },
  { name: "미소거리", road: "오산로272번길", tone: "#885900", ...route("miso"),
    theme: "방앗간·참기름·떡", note: "오산로에서 빨강길을 지나 녹색길을 건너면 고객지원센터가 있어요.",
    x: 177, y: 302 },
  { name: "아름거리", road: "오산로278번길", tone: "#a6400b", ...route("areum"),
    theme: "국수·순대국·전", note: "제1주차장 북쪽을 지나가요. 빨강길과 녹색길 사이에서 맘스거리 쪽으로 먹거리 골목이 갈라져요.",
    x: 306, y: 210 },
  { name: "맘스거리", road: "오산로290번길", tone: "#704098", ...route("moms"),
    theme: "보양식·인삼·약초", note: "시장 북쪽에서 빨강길과 녹색길을 잇는 골목이에요. 녹색길을 따라 더 올라가면 제2주차장이 나와요.",
    x: 306, y: 116 },
];
export const edge = {
  id: "edge", name: "시장 둘레", road: "오산로·성호대로·오산로300번길", tone: "#45657b",
  theme: "큰길과 시장 입구 주변", note: "시장 서쪽 오산로, 남쪽 성호대로, 북쪽 오산로300번길에 있는 가게예요.",
};
export const areas = [...lanes, edge];
export const shopGroups = ["장보기", "먹거리", "옷·잡화", "생활"];
export const asOf = directory.asOf.replaceAll("-", ".");
export const buildings: Building[] = directory.buildings.map(b => {
  const [street, number] = b.address.split(" ");
  const lane = lanes.find(l => l.road === street)?.id ?? edge.id;
  return { ...b, ...project(b), lane, id: street + "-" + number };
});
export const shopCount = (list: Building[]) => list.reduce((n, b) => n + b.shops.length, 0);

// Give visitors a reference visible on the signs even when the focused
// building fills the map. Use the block, not a guessed entrance or path.
export function streetHint(b: Building) {
  const road = areas.find(a=>a.id===b.lane)!;
  const vertical = b.lane==="red" || b.lane==="green" ||
    (b.lane==="areum" && b.address.includes(" 9-")) ||
    b.address.startsWith("오산로 ");
  const blocks: [number,string][] = vertical
    ? [[40,"오산로300번길"],[116,"맘스거리"],[210,"아름거리"],[302,"미소거리"],[444,"성호대로"]]
    : [[48,"오산로"],[114,"빨강길"],[240,"녹색길"]];
  const coordinate = vertical ? b.y : b.x;
  const near = blocks.find(([at])=>Math.abs(at-coordinate)<13);
  const end = blocks.findIndex(([at])=>coordinate<at);
  const area = road.id==="edge" ? b.address.split(" ")[0] : road.name;
  if (vertical && b.lane==="areum") return "아름거리 · 맘스거리로 이어지는 안쪽 골목";
  if (near && area!==near[1]) return area+" · "+near[1]+" 쪽";
  if (end<0) return area+" · 녹색길 동쪽";
  if (end===0) return area+" · "+blocks[0][1]+" 쪽";
  return area+" · "+blocks[end-1][1]+"~"+blocks[end][1]+" 사이";
}

export type Facility = Location & {
  id: string; symbol: string; name: string; address: string; description: string;
  access: string; phone?: string; toilet?: string;
};
const lot = (n: number) => {
  const p = parking.rows.find(row => row.name === `오색시장 제${n}공영주차장`)!;
  return {
    id: "p" + n, symbol: "P" + n, name: `제${n}공영주차장`,
    lat: p.lat, lon: p.lon, address: p.address.replace("경기도 오산시 ", ""),
    description: `${p.hours} 운영 · 처음 90분 무료. 이후 입차 3시간까지 10분당 200원, 3시간을 넘기면 10분당 300원이에요.`,
  };
};
export const facilities: Facility[] = [
  { id: "center", symbol: "안내", name: "고객지원센터", lat: 37.15095, lon: 127.07083,
    address: "오산로272번길 22", access: "미소거리와 녹색길이 만나는 곳에서 성호초 쪽",
    description: "수유실과 쉼터가 있어요. 카트나 휠체어 대여는 센터에 문의하세요.",
    phone: "031-376-4141", toilet: "오색뜰화장실 08:00~18:00 · 장애인 화장실은 24시간" },
  { ...lot(1), access: "미소거리와 아름거리 사이" },
  { ...lot(2), access: "녹색길 북쪽 끝, 오산로300번길 쪽",
    toilet: "제2공영주차장 화장실 24시간 · 장애인 화장실 있음" },
  { id: "bus-south", symbol: "24119", name: "오색시장 정류장", lat: 37.1524, lon: 127.068533,
    address: "24119 · 중원사거리 방면", access: "오산로 건너편",
    description: "오산역 쪽으로 가는 33번을 타는 곳이에요. 버스 앞면의 행선지를 확인하세요." },
  { id: "bus-north", symbol: "24179", name: "오색시장 정류장", lat: 37.151383, lon: 127.068633,
    address: "24179 · 재래시장앞 방면", access: "미소거리 입구 쪽",
    description: "오산역에서 출발한 33번이 시장 쪽에 서요. 중원사거리를 지나 내리세요." },
];

// Human-readable hashes can be shared without an account or a location.
export function readView(hash: string) {
  let key = "";
  try { key = decodeURIComponent(hash.replace(/^#/, "")); } catch { /* invalid fragment */ }
  const [id, ...name] = key.split("/");
  const building = buildings.find(b => b.id === id);
  const shop = building?.shops.find(u => u.name === name.join("/"))?.name;
  const facility = facilities.find(f => f.id === key);
  const area = areas.find(a => a.id === key || a.id === building?.lane);
  const tab = facility || key === "visit" ? "visit" : key === "shops" ? "shops" : "lanes";
  return { building, shop, facility, area, tab };
}
