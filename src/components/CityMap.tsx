"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBaseRequest, loadJson, type BaseRequest } from "@/lib/map/initial-files";
import type { FloodData } from "./FloodGuide";
import type { FeatureCollection } from "geojson";
import { destinationHref } from "@/lib/format";
import { SharePlace } from "./SharePlace";
import { nearbyShare, civicShare } from "@/lib/share-visit";
import type { CardPlace } from "@/lib/share";
import { localGround,type LocalPoint } from "@/lib/map/local-points";
import { markerCaption, markerDetail, officialMapUrl } from "@/lib/map/city-markers";
import { municipalEntries } from "@/lib/map/municipal";
import { civicPlaces } from "@/lib/map/civic-places";
import { seoulDay } from "@/lib/service-day";
import { facilityCount } from "./FacilityDetails";
import { sites, type Site } from "@/lib/map/sites";
import { daisoTenants } from "@/lib/map/daiso";
import { workAt, isWorkSite } from "@/lib/map/works";
import { useTraffic, type RoadFeed } from "./Traffic";
import { RoadMapLegend } from "./TrafficControls";
import { isTrafficFresh } from "@/lib/map/traffic-lines";
import { pollJson } from "@/lib/live/client-cache";
import { isMedicalPlace, mergeMedicalBatch, type MedicalBatch } from "@/lib/home-health";
import { atLocalMinute, DIRECTORY_PERIOD, onScheduleMinute } from "@/lib/live/schedule-clock";
import { GBIS_SEARCH, positionView, selectedVehicle, type MapVehicle, type PositionFeed, type RouteInfo } from "@/lib/live/bus-positions";
export type { MapVehicle } from "@/lib/live/bus-positions";
import { siteActivity } from "@/lib/map/site-status";
import { createDistrictFloor } from "@/lib/map/district-floor";
import { buildInSlices, yieldMapTask } from "@/lib/map/build-tasks";
import { platformNumber, stopLabelLimit, stopRadius, stopView } from "@/lib/map/stop-view";
import { VenueVideos } from "./PlaceVideos";
import { compactHeadline, focusedPost, postIdle, postRadius, postSlot, type MapPost, type PlaceVideo } from "@/lib/map/post-label";
export type { MapPost } from "@/lib/map/post-label";
import "./map-post.css";
import { hostBuildingMask } from "@/lib/map/host-buildings";
import { handleMapKey, homeViewOffset, fitMartCamera, placeMapCamera, trafficCameraView } from "@/lib/map/camera";
import { clearStopCentres, layoutFacilities } from "@/lib/map/facility-layout";
import { hoursBasis, type Activity, type HoursMap } from "@/lib/live/hours";
import type { NearbyPlace } from "@/lib/nearby";
import { type ClayIcon } from "@/lib/clay-icons";
import * as THREE from "three";
import { groundBuses, roadSurface } from "@/lib/map/bus-ground";
import { busGeometry, pinGeometry, facilityGeometry } from "@/lib/map/miniatures";
import { clay } from "claymation/kit";
import { drapeFacilities, miniatureScene } from "@/lib/map/landmarks";
import type { MapWeather } from "@/lib/weather-status";
import { isPrecipitating, surfaceAmounts, weatherSurface } from "@/lib/map/precipitation";
import { createTiltShift } from "@/lib/map/tilt-shift";
import {
  BUILDING_CLASSES,
  COORD_PRECISIONS,
  FACILITY_TYPES,
  facilityDate,
  buildingFacts,
  labelOf,
} from "@/lib/labels";
import {
  buildingClay,
  buildingSteps,
  buildDongs,
  buildFlood,
  buildLanduse,
  roadSteps,
  type buildRoads,
  buildTerrain,
  buildWater,
  createProjector,
  dongAt,
  markersFromPoints,
  type BuildingRecord,
  type DongRecord,
  type MarkerRecord,
} from "@/lib/map/meshes";
import { clipLine, sampleTerrain, type LonLat, type TerrainGrid } from "@/lib/map/project";
import { formatClock } from "@/lib/format";
import { GAUGE_NAME, observation, observationKst } from "@/lib/live/water-reading";
import { watchWater, WaterLinks, WaterReading, type WaterView } from "./WaterLevelPanel";

const FloodGuide = lazy(() => import("./FloodGuide"));

type GaugePayload = { lat: number; lon: number; level: string; observedAt: string; stale: boolean };

function waterDetail(gauge: GaugePayload): Detail {
  return {
    title: "오산천 수위", layer:"water",
    lines: [
      GAUGE_NAME,
      (gauge.stale ? "오래된 관측 · 당시 " : "수위 ") + gauge.level + " m",
      `${observationKst(gauge.observedAt)} 관측`,
      "지점 수위로 통행 가능 여부를 판단할 수 없어요.",
    ].filter(Boolean),
  };
}

type Detail = {
  share?: (CardPlace & {lat:number|null;lon:number|null})[];
  title: string; lines: string[]; tag?: string; href?: string;
  layer?: LayerKey; routeId?: string; retryRoute?: boolean; vehicleRoute?: string; vehicleId?: string; retryLayer?: LayerKey; placeId?: string; activityText?: string; tel?: string;
};

function vehicleLines(bus?:MapVehicle) {
  if (!bus) return ["이 차량의 최근 위치를 확인할 수 없어요."];
  return [bus.next_stop && "경로상 다음 정류장 · " + bus.next_stop, formatClock(bus.collected_at) + " 위치 기준"].filter(Boolean);
}

type OpenPlace = {
  shareable?:false;
  source: string;
  checked_at: string;
  activity: Activity;
  open: boolean | null;
  hours?: HoursMap;
  breaks?: HoursMap;
  id: string;
  kind: "pharmacy" | "clinic" | "library";
  name: string;
  addr: string;
  tel: string;
  lat: number;
  lon: number;
  category: string;
  closing_soon: boolean;
  closes_at: string | null;
};

function placeShare(place:Pick<NearbyPlace,"shareable"|"kind"|"id"|"name"|"addr"|"lat"|"lon"|"checked_at"|"tel"|"breaks"|"hours"|"profile"|"child_ok">) {
  if(place.shareable===false)return;
  return [{kind:place.kind,id:place.id,name:place.name,address:place.addr,lat:place.lat,lon:place.lon,...nearbyShare(place)}];
}

function livePlaceDetail(place: OpenPlace): Detail {
  return {
    placeId:place.id,
    share:placeShare(place),
    layer: place.kind === "library" ? "libraries" : place.kind === "pharmacy" ? "pharmacies" : "clinics",
    href: place.kind === "library" ? officialMapUrl(municipalEntries(place.name).main?.homepage) : undefined,
    title:place.name,
    lines:[...new Set([place.category,place.addr,place.hours ? hoursBasis(place.checked_at) : ""].filter(Boolean))],
    tel:place.tel,
    activityText:place.activity?.text,
    tag:place.closing_soon && place.open ? "곧 마감" : undefined,
  };
}

// Keep the selected model on the map when a public link opens before
// the first directory response or when that response fails. This temporary
// geometry never enters the nearby feed and cannot duplicate a live model.
function selectedModel(marker?:HomeMarker):OpenPlace[] {
  const place=marker?.place;
  if(!place || place.kind==="shop" || place.lat==null || place.lon==null) return [];
  return [{...place,kind:place.kind,lat:place.lat,lon:place.lon,tel:place.tel ?? "",category:"",
    activity:place.activity ?? {tone:"unknown",text:""}}];
}

type RouteStop = { gbis_station_id?: string; lat: number; lon: number; name: string; in_osan?: boolean };
type RouteShape = {
  id: string;
  route_no: string;
  is_village: boolean;
  start?: string | null;
  end?: string | null;
  headway_min?: { peak?: number | null; off_peak?: number | null } | null;
  first_last?: {
    up_first?: string | null;
    up_last?: string | null;
    down_first?: string | null;
    down_last?: string | null;
  } | null;
  geometry?: { coordinates?: LonLat[] } | null;
  stops: RouteStop[];
};

function scheduleLines(route: RouteShape) {
  const lines: string[] = [];
  if (route.start || route.end) lines.push(`${route.start ?? ""} → ${route.end ?? ""}`);
  const peak = route.headway_min?.peak;
  const off = route.headway_min?.off_peak;
  if (peak && off && peak !== off) lines.push(`평일 배차 ${peak}–${off}분`);
  else if (peak || off) lines.push(`평일 배차 ${peak || off}분`);
  const first = route.first_last;
  if (first?.up_first || first?.up_last) lines.push(`기점 ${first.up_first ?? "—"}–${first.up_last ?? "—"}`);
  if (first?.down_first || first?.down_last) lines.push(`회차 ${first.down_first ?? "—"}–${first.down_last ?? "—"}`);
  lines.push(`오산 정류장 ${route.stops.filter((stop) => stop.in_osan).length}곳`);
  return lines;
}

export type HomeMarker = {
  service?:string;
  gritPair?:"A"|"B";
  roadAngle?:number;
  id: string;
  kind: "home" | "pharmacy" | "clinic" | "library" | "shop" | "bus" | "stop" | "event" | "life";
  lat: number;
  lon: number;
  label: string;
  image: string;
  newsCount?: number;
  activity?: Activity;
  place?: NearbyPlace;
  vehicle?: MapVehicle;
  venue?: boolean;
  modelId?: string;
  open?: boolean;
  closingSoon?: boolean;
  lines?: string[];
  href?: string;
};
const placeIcons = {
  pharmacies: "pharmacy",
  clinics: "clinic",
  libraries: "library",
} as const;
type PlaceLayer = keyof typeof placeIcons;
const placeLayers = Object.keys(placeIcons) as PlaceLayer[];

type LayerKey =
  | PlaceLayer
  | "buildings"
  | "roads"
  | "water"
  | "landuse"
  | "dong"
  | "civic"
  | "facilities"
  | "stores"
  | "accidents"
  | "flood"
  | "buses";

const LAYER_LABELS: Array<[LayerKey, string]> = [
  ["buses", "버스"],
  ["pharmacies", "약국"],
  ["clinics", "병의원"],
  ["libraries", "도서관"],
  ["buildings", "건물"],
  ["roads", "도로·철도"],
  ["water", "하천·수면"],
  ["landuse", "토지이용"],
  ["dong", "행정동 경계"],
  ["civic", "학교·주민센터"],
  ["facilities", "기타 시설"],
  ["stores", "생활 상가"],
  ["accidents", "사고다발지역"],
  ["flood", "침수 취약 지형 추정"],
];

function clayMat(
  color: number,
  opts: { shine?: number; detail?: number; scale?: number; mobile?: boolean } = {},
) {
  return clay(color, {
    detail: opts.detail ?? 0.7,
    prints: opts.mobile ? 0.08 : 0.28,
    scale: opts.scale ?? 0.08,
    boil: 0,
    shine: opts.shine ?? 0.28,
    tint: 0.45,
    wax: 0.85,
    grip: 0.25,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
}

const markerDummy = new THREE.Object3D();
const tint = { closed:new THREE.Color(0x555969), later:new THREE.Color(0xa6b7ca), normal:new THREE.Color(0xffffff) };
const drawX = (r:MarkerRecord) => Number(r.props.drawX ?? r.x);
const drawY = (r:MarkerRecord) => Number(r.props.drawY ?? r.y);
const drawZ = (r:MarkerRecord) => Number(r.props.drawZ ?? r.z);
const sizeOf = (r:MarkerRecord) => Number(r.props.layoutScale ?? 1);

function addTimeLabel(node: HTMLElement, name: string, text: string, tone: string) {
  node.classList.add("time-label");
  node.dataset.tone = tone;
  node.setAttribute("aria-label", name+" · "+text);
  const title = document.createElement("strong");
  title.textContent = name;
  const status = document.createElement("small");
  status.textContent = text;
  node.replaceChildren(title,status);
}

// Two counters at one address share a single roof and one label slot.
// Keep separate focus and tap targets, even when their hours are different.
function sharedShopButton(site:Site, x:number, y:number, open:(id:string)=>void) {
  const button=document.createElement("button");
  button.type="button";
  button.className="map-sign civic shared-shop";
  button.dataset.name=site.name;
  button.dataset.selection="site:"+site.id;
  button.style.left=x+"px";
  button.style.top=y+"px";
  button.onclick=()=>open(site.id);
  const name=site.daiso ? "다이소" : site.name.replace(" 오산점","");
  const status=siteActivity(site);
  if (status.text) addTimeLabel(button,name,status.text.replace(/^영업 /,"").replace(" 영업 시작"," 시작").replace(/^오늘 /,"").replace("정기휴무 예정","휴무 예정"),status.tone);
  else button.textContent=name;
  button.setAttribute("aria-label",[site.name,status.text].filter(Boolean).join(" · "));
  return button;
}

function writeInstances(mesh: THREE.InstancedMesh, records: MarkerRecord[], scale: number) {
  records.forEach((record, index) => {
    markerDummy.position.set(drawX(record), drawY(record), drawZ(record));
    markerDummy.rotation.y = Number(record.props.heading ?? 0);
    markerDummy.scale.setScalar(scale * sizeOf(record));
    if (record.props.tone != null) {
      const {tone}=record.props;
      mesh.setColorAt(index,tone==="closed"?tint.closed:tone==="later"?tint.later:tint.normal);
    }
    markerDummy.updateMatrix();
    mesh.setMatrixAt(index, markerDummy.matrix);
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = records.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.boundingSphere = null;
}

function markerMesh(records: MarkerRecord[], color: number, radius: number, mobile: boolean, scale = 1, category?: string) {
  const kind = category ?? String(records[0]?.props.kind ?? (color === 0x8d3a32 ? "accident" : "pin"));
  const model = category && (placeIcons[category as PlaceLayer] ?? category);
  const geometry = model ? facilityGeometry(model,mobile) : pinGeometry(color, mobile, kind);
  geometry.scale(radius, radius, radius);
  if (model && color === 0xc45c4a) {
    const colors = geometry.getAttribute("color");
    for (let i=0;i<colors.count;i++) colors.setXYZ(i,colors.getX(i),colors.getY(i)*0.56,colors.getZ(i)*0.35);
  }
  const material = clay(0xffffff, {
    vertexColors: true,
    detail: 0.4,
    prints: 0,
    scale: 0.4,
    boil: 0,
    shine: 0.4,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, records.length));
  writeInstances(mesh, records, scale);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// Three r181 sets the same DFG lookup texture on every physical material.
// Uploading that singleton registers a dispose listener for each renderer,
// retaining its canvas after navigation. Give this map one local texture
// handle with the same pixels. Never dispose the shared original.
function mapLightingTexture(root: THREE.Group, surface: {value:THREE.Vector2}) {
  let local: THREE.Texture | undefined;
  const prepared = new WeakSet<THREE.Material>();
  const prepare = (material: THREE.Material) => {
    if (!(material instanceof THREE.MeshStandardMaterial) || prepared.has(material)) return;
    prepared.add(material);
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => cacheKey + "-weather";
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      weatherSurface(shader,surface,material.userData.snowCover ?? 1);
      if (!shader.uniforms.dfgLUT) return;
      // WebGLRenderer supplies the LUT *after* onBeforeCompile, on each draw.
      shader.uniforms.dfgLUT = {
        get value() { return local; },
        set value(shared: THREE.Texture | undefined) { if (shared) local ??= shared.clone(); },
      };
    };
  };
  // Watch additions, including asynchronous layers, without walking the
  // full scene every frame. Only map-owned objects are instrumented.
  function attach(object: THREE.Object3D) {
    object.addEventListener("childadded", added);
    if (object instanceof THREE.Mesh) {
      if (Array.isArray(object.material)) object.material.forEach(prepare);
      else prepare(object.material);
    }
  }
  function added(event: { child: THREE.Object3D }) {
    event.child.traverse(attach);
  }
  attach(root);
  return () => {
    root.removeEventListener("childadded", added);
    local?.dispose();
  };
}

// Only pass map-owned subtrees. Instance buffers live on the mesh, not
// on its geometry. A building and its cutaway can share the same material.
function disposeMapMeshes(branch: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  branch.removeFromParent();
  branch.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object instanceof THREE.InstancedMesh) object.dispose();
    geometries.add(object.geometry);
    if (Array.isArray(object.material)) object.material.forEach(m => materials.add(m));
    else materials.add(object.material);
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

export function CityMap({
  baseRequest, onMapState,
  variant = "city",
  focus = null,
  weather = "clear", weatherStrength = .5, windMs = 0,
  busMode = "city",
  nearbyRoutes = [],
  markers = [],
  activeId,
  roadFeed,
  onCenterChange,
  onHomeFocus, recenter, preview, registrationPick,
  onMarker, onMedical, onVehicles, localPosts, placeVideos, onPost,
}: {
  baseRequest?: BaseRequest;
  onMapState?: (status:"loading"|"ready"|"failed")=>void;
  variant?: "city" | "home" | "register";
  focus?: { lat: number; lon: number } | null;
  weather?: MapWeather["weather"];
  weatherStrength?: number;
  windMs?: number;
  busMode?: "city" | "nearby" | "off";
  nearbyRoutes?: string[];
  markers?: HomeMarker[];
  localPosts?: MapPost[];
  placeVideos?: PlaceVideo[]|null;
  onPost?: (post:MapPost)=>void;
  activeId?: string;
  roadFeed?: RoadFeed|null;
  onHomeFocus?: (near: boolean) => void;
  recenter?: number;
  registrationPick?: {lat:number;lon:number};
  preview?: {lat:number; lon:number; serviceRadius?:number; service?:string};
  onCenterChange?: (point: { lat: number; lon: number }) => void;
  onMarker?: (marker: HomeMarker) => void;
  onVehicles?: (vehicles: MapVehicle[]) => void;
  onMedical?: (batch:MedicalBatch|null) => void;
} = {}) {
  const cityFeed = useTraffic(roadFeed === undefined);
  const roadsFeed = roadFeed === undefined ? cityFeed : roadFeed;
  const roadFeedRef = useRef<RoadFeed | null>(roadsFeed);
  const trafficMeshRef = useRef<ReturnType<typeof buildRoads>["traffic"] | null>(null);
  const vehiclesRef = useRef(onVehicles);
  vehiclesRef.current = onVehicles;
  const medicalRef = useRef(onMedical);
  medicalRef.current = onMedical;
  const homeFocusRef = useRef(onHomeFocus);
  homeFocusRef.current = onHomeFocus;
  useEffect(() => {
    roadFeedRef.current = roadsFeed;
    trafficMeshRef.current?.update(roadsFeed);
    apiRef.current?.redraw();
  }, [roadsFeed]);
  useEffect(() => {
    if (!recenter) return;
    setDetail(null);
    apiRef.current?.reset();
  }, [recenter]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const registrationPickRef = useRef(registrationPick);
  registrationPickRef.current = registrationPick;
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const variantRef = useRef(variant);
  variantRef.current = variant;
  const onCenterChangeRef = useRef(onCenterChange);
  onCenterChangeRef.current = onCenterChange;
  const weatherRef = useRef<MapWeather>({weather,weatherStrength,windMs});
  weatherRef.current = {weather,weatherStrength,windMs};
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const postsRef = useRef(localPosts);
  postsRef.current = localPosts;
  const onPostRef = useRef(onPost);
  onPostRef.current = onPost;
  const markersRef = useRef(markers);
  // HomeApp also renders for unrelated sheet and weather changes. Keep
  // the complete JSON marker payload (including detail text and hours) so
  // a changed click target or status always invalidates the previous batch.
  if (markersRef.current !== markers && (markersRef.current.length !== markers.length ||
      markers.some((row,i)=>row!==markersRef.current[i] && JSON.stringify(row)!==JSON.stringify(markersRef.current[i])))) {
    markersRef.current = markers;
  }
  const sceneMarkers = markersRef.current;
  const onMarkerRef = useRef(onMarker);
  onMarkerRef.current = onMarker;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState("지도를 불러오는 중");
  useEffect(()=>{
    onMapState?.(failed ? "failed" : status ? "loading" : "ready");
  },[status,failed,onMapState]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [floodData, setFloodData] = useState<FloodData | null>(null);
  const [toolsOpen, setToolsOpen] = useState(() => variant==="city" && (typeof window==="undefined" || window.innerWidth>=860));
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    buildings: true,
    roads: true,
    water: true,
    landuse: true,
    dong: true,
    civic: true,
    facilities: false,
    stores: false,
    accidents: false,
    flood: false,
    buses: true,
    pharmacies: true,
    clinics: true,
    libraries: true,
  });
  const [villageOpen, setVillageOpen] = useState(false);
  const [villageOnly, setVillageOnly] = useState(false);
  const [compactUi, setCompactUi] = useState(false);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [selectedRoute, setSelectedRoute] = useState("");
  const [feedTime, setFeedTime] = useState("");
  const [noPositions, setNoPositions] = useState(false);
  const selectedTago = !!selectedRoute && routes.some(route => route.id === selectedRoute && route.tago);
  const detailRef = useRef<Detail | null>(null);
  detailRef.current = detail;
  const villageOnlyRef = useRef(false);
  villageOnlyRef.current = villageOnly;
  const selectedRouteRef = useRef("");
  selectedRouteRef.current = selectedRoute;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const livePayloadRef = useRef<{ buses: MapVehicle[]; places: OpenPlace[] } | null>(null);
  const selection = activeId ? sceneMarkers.find(marker=>marker.id===activeId) : undefined;
  const model=useMemo(()=>selectedModel(selection),[selection]);
  const fallbackModel=useRef(model);
  fallbackModel.current=model;
  const [waterView, setWaterView] = useState<WaterView>();
  const gaugePayloadRef = useRef<GaugePayload | null>(null);
  const apiRef = useRef<{
    setLayers: (next: Record<LayerKey, boolean>) => void;
    loadStores: () => void;
    reset: () => void;
    preview: (point?: {lat: number; lon: number; serviceRadius?:number; service?:string}) => void;
    setLive: (payload: { buses: MapVehicle[]; places: OpenPlace[] }) => void;
    setGauge: (payload: GaugePayload | null) => void;
    focusRoute: (routeId: string) => void;
    zoomBy: (factor: number) => void;
    lookAt: (lat: number, lon: number, selected:boolean) => void;
    redraw: () => void;
    redrawLabels: () => void;
  } | null>(null);

  const clearBusSelection = useCallback((resetFilters: boolean) => {
    if (selectedRouteRef.current || villageOnlyRef.current) setFeedTime("");
    selectedRouteRef.current = "";
    setSelectedRoute("");
    setDetail(previous => previous?.layer === "buses" ? null : previous);
    if (resetFilters) {
      setVillageOnly(false);
      setVillageOpen(false);
    }
    apiRef.current?.focusRoute("");
  }, []);

  const chooseRoute = (id: string) => {
    if (!id) return clearBusSelection(false);
    const route = routes.find(r => r.id === id);
    if (selectedRouteRef.current !== id) setFeedTime("");
    selectedRouteRef.current = id;
    setSelectedRoute(id);
    setLayers(current => current.buses ? current : {...current,buses:true});
    if (!route?.is_village) setVillageOnly(false);
    setDetail({
      title: route ? route.route_no + (route.is_village ? " 마을버스" : "") : "버스",
      tag:"노선", layer:"buses", routeId:id, lines:["경로를 불러오는 중입니다."],
    });
    apiRef.current?.focusRoute(id);
  };

  const redrawGuide = useCallback(() => apiRef.current?.redrawLabels(), []);

  useEffect(() => {
    const compact = window.innerWidth < 860;
    setCompactUi(compact);
    if (compact) setToolsOpen(false);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const labelHost = labelRef.current;
    if (!container || !labelHost) return;

    const mobile = window.innerWidth < 860;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = motion.matches;
    let renderer:THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !mobile || window.devicePixelRatio <= 1,
        alpha: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: mobile,
      });
    } catch {
      // WebGL can be blocked, or unavailable after exhausting the GPU.
      // Keep public panels and retry usable instead of crashing the page.
      const report=window.setTimeout(()=>{
        setFailed(true);
        setStatus("3D 지도를 시작하지 못했어요.");
      },0);
      return ()=>window.clearTimeout(report);
    }
    // Bound the extra GPU frame retained during precipitation to the same
    // area as the lens target. CSS sizes the canvas independently of DPR.
    const pixelRatio = (width:number,height:number) => Math.min(
      window.devicePixelRatio || 1, mobile ? 1.25 : 1.7,
      isPrecipitating(weatherRef.current.weather)
        ? Math.sqrt((mobile ? 1_600_000 : 4_000_000) / (width * height)) : Infinity,
      renderer.capabilities.maxTextureSize / Math.max(width, height),
    );
    const w=Math.max(1, container.clientWidth), h=Math.max(1, container.clientHeight);
    renderer.setDrawingBufferSize(w,h,pixelRatio(w,h));
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.className = "map-canvas";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.cursor = "grab";
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("role", "application");
    renderer.domElement.setAttribute("aria-label", "오산 지도");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3dcc6);
    const camera = new THREE.PerspectiveCamera(38, container.clientWidth / Math.max(1, container.clientHeight), 2, 40000);
    const target = new THREE.Vector3(0, 40, 0);
    const orbit = { theta: -0.42, phi: mobile ? 0.9 : 0.98, radius: mobile ? 4100 : 5400 };

    const key = new THREE.DirectionalLight(0xffefdb, 2.38);
    key.position.set(-4200, 6200, 2800);
    key.castShadow = false;
    const shadowSpan = 7200;
    key.shadow.camera.left = -shadowSpan;
    key.shadow.camera.right = shadowSpan;
    key.shadow.camera.top = shadowSpan;
    key.shadow.camera.bottom = -shadowSpan;
    key.shadow.camera.near = 200;
    key.shadow.camera.far = 18000;
    key.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    key.shadow.bias = -0.00025;
    key.shadow.normalBias = 1.6;
    const fill = new THREE.HemisphereLight(0xfff8ec, 0xc79d8b, 0.85);
    const rim = new THREE.DirectionalLight(0xffedd7, 0.52);
    rim.position.set(3600, 2400, -4200);
    scene.add(key, fill, rim);
    // Weather belongs to the existing lights. Applying CSS to both nested
    // .map-canvas elements used to square the rain filter and dim road colours.
    // KST is a visual day/night cue, not an inferred sunrise or live sky model.
    const surfaceWeather={value:new THREE.Vector2()};
    const air=new THREE.Fog(0xd8e9f3,50000,60000);
    scene.fog=air;
    let lightMinute = -1, lightSky = weatherRef.current.weather, lightStrength = -1;
    const updateLight = () => {
      const {weather:sky,weatherStrength:strength}=weatherRef.current;
      const minute = Math.floor(Date.now() / 60000);
      const precip = isPrecipitating(sky);
      air.near=sky==="clear" ? 50000 : orbit.radius*(precip ? 1.01 : 1.18);
      air.far=sky==="clear" ? 60000 : orbit.radius*(precip ? 2.77-strength*.58 : 3.9);
      if (lightMinute === minute && lightSky === sky && lightStrength===strength) return;
      lightMinute = minute;
      lightSky = sky;
      lightStrength=strength;
      surfaceAmounts(weatherRef.current,surfaceWeather.value);
      const hour = ((minute + 540) % 1440) / 60;
      const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 20));
      const cover = (sky === "rain" ? 1 : sky==="sleet" ? .85 : sky === "cloud" ? .63 : sky === "snow" ? .54 : 0)*(.62+.52*strength);
      air.color.setHex(sky==="snow" ? 0xf2faff : sky==="rain" ? 0x9fb5cb : 0xd4e2f3).multiplyScalar(.6+.4*day);
      if (scene.background instanceof THREE.Color) {
        if (sky==="clear") scene.background.setHex(0xf3dcc6);
        else scene.background.copy(air.color);
      }
      // Soften the directional light under clouds; let the hemisphere
      // illuminate shaded walls without flattening the whole scene.
      key.intensity = 1.57 + day * (.83 - .61 * cover);
      fill.intensity = .86 + day * (.10 + .28 * cover);
      rim.intensity = .43 + day * (.11 - .13 * cover);
      key.color.setHex(0xffefdb).lerp(coolKey, .89 - day * (.89 - .49 * cover));
      fill.color.setHex(0xfff8ec).lerp(coolFill, .89 - day * (.89 - .47 * cover));
      renderer.toneMappingExposure = .89 + day * .03;
    };
    const coolKey = new THREE.Color(0xcad9ff), coolFill = new THREE.Color(0xc9e6ff);

    const root = new THREE.Group();
    scene.add(root);
    const releaseLightingTexture = mapLightingTexture(root,surfaceWeather);

    const makeLens = () => createTiltShift(renderer, scene, camera, {mobile, reduced:motion.matches});
    let lens = makeLens();
    const focusProjection = new THREE.Vector3();
    let navigationTimer = 0;
    let previouslyNear: boolean | undefined;
    const neighborhoodRadius = mobile ? 1420 : 1840;
    const inNeighborhood = () => orbit.radius < neighborhoodRadius;

    const groups: Partial<Record<LayerKey | "rail" | "terrain", THREE.Object3D>> = {};
    let buildings: THREE.Mesh | null = null;
    let buildingPick = new Uint32Array();
    let buildingRecords: BuildingRecord[] = [];
    let dongRecords: DongRecord[] = [];
    let districtFloor: ReturnType<typeof createDistrictFloor> | undefined;
    let civicRecords: MarkerRecord[] = [];
    let facilityRecords: MarkerRecord[] = [];
    let accidentRecords: MarkerRecord[] = [];
    let storeRecords: MarkerRecord[] = [];
    let busRecords: MarkerRecord[] = [];
    let surface: ReturnType<typeof roadSurface> | undefined;
    const placeRecords: Record<PlaceLayer, MarkerRecord[]> = {
      pharmacies: [],
      clinics: [],
      libraries: [],
    };
    let pendingLive: { buses: MapVehicle[]; places: OpenPlace[] } | null = null;
    let routeLine: THREE.Object3D | null = null;
    let terrainGrid: TerrainGrid | null = null;
    let projector: ReturnType<typeof createProjector> | null = null;
    let gaugeMesh: THREE.InstancedMesh | null = null;
    let gaugePoint: { x: number; y: number; z: number } | null = null;
    let gaugeDetail: GaugePayload | null = null;
    let pendingGauge: GaugePayload | null = null;
    let disposed = false;
    let sceneReady = false;
    const stopped = () => disposed;
    let storesRequested = false;
    let lastLifeScale = "";
    let selectedMark = "";
    let routeRequest = 0;
    let busAnimUntil = 0;
    const busMotion = new Map<string, { fromLat: number; fromLon: number; toLat: number; toLon: number; started: number }>();
    const routeShapes = new Map<string, RouteShape>();

    const placeCamera = () => placeMapCamera(camera, target, orbit, terrainGrid, projector);

    const applyLayers = (next: Record<LayerKey, boolean>) => {
      (Object.keys(next) as LayerKey[]).forEach((keyName) => {
        const object = groups[keyName];
        if (object) object.visible = next[keyName] &&
          ((keyName !== "clinics" && keyName !== "pharmacies") || inNeighborhood());
      });
      districtFloor?.setVisible(next.dong);
      if (scenery?.libraryMesh) scenery.libraryMesh.visible = next.libraries;
      if (groups.rail) groups.rail.visible = next.roads;
      if (gaugeMesh) gaugeMesh.visible = next.water;
      requestPresent(1);
    };

    const lifeScale = () => {
      if (!mobile) return { bus: 1, place: 1 };
      const worldPerPx = (2 * orbit.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, container.clientHeight);
      return {
        bus: THREE.MathUtils.clamp((22 * worldPerPx) / 44, 0.78, 1.45),
        place: 1,
      };
    };

    const vehicleMesh = (records: MarkerRecord[], color: number, scale: number, village: boolean) => {
      const geometry = busGeometry(color, mobile, village);
      const material = clay(0xffffff, { vertexColors: true, detail: 0.35, prints: 0, scale: 0.5, boil: 0, shine: 0.35 });
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, records.length));
      writeInstances(mesh, records, scale);
      mesh.frustumCulled = false;
      return mesh;
    };

    const replaceMesh = (key: LayerKey, mesh: THREE.Object3D) => {
      const previous = groups[key];
      if (previous) disposeMapMeshes(previous);
      mesh.visible = layersRef.current[key];
      groups[key] = mesh;
      root.add(mesh);
    };

    const placeGauge = () => {
      if (!sceneReady || !pendingGauge || !terrainGrid || !projector) return;
      if (!Number.isFinite(pendingGauge.lon) || !Number.isFinite(pendingGauge.lat)) return;
      if (sampleTerrain(terrainGrid, pendingGauge.lon, pendingGauge.lat) == null) return;
      const records = markersFromPoints(
        [{ lon: pendingGauge.lon, lat: pendingGauge.lat, props: { kind: "gauge" } }],
        terrainGrid,
        projector,
        16,
      );
      if (!records.length) return;
      if (gaugeMesh) {
        writeInstances(gaugeMesh, records, 1);
      } else {
        gaugeMesh = markerMesh(records, 0x2f6f8c, mobile ? 22 : 18, mobile);
        root.add(gaugeMesh);
      }
      gaugePoint = { x: records[0].x, y: records[0].y, z: records[0].z };
      gaugeMesh.visible = layersRef.current.water;
      gaugeDetail = pendingGauge;
      const nextDetail = waterDetail(pendingGauge);
      setDetail((current) => current?.title === nextDetail.title ? nextDetail : current);
      requestPresent(1);
    };

    let drawnPlaces: OpenPlace[] | undefined;
    let liveLabels: HomeMarker[] = [];
    const drawLive = (interpolating=false) => {
      if (!sceneReady || !pendingLive || !terrainGrid || !projector) return;
      const now = performance.now();
      const buses = pendingLive.buses.flatMap((bus) => {
        if (villageOnlyRef.current && !bus.is_village) return [];
        if (variantRef.current === "city" && selectedRouteRef.current && bus.route_id !== selectedRouteRef.current) return [];
        if (sampleTerrain(terrainGrid!, bus.lon, bus.lat) == null) return [];
        const previous = busMotion.get(bus.id);
        if (!previous || previous.toLat !== bus.lat || previous.toLon !== bus.lon) {
          busMotion.set(bus.id, {
            fromLat: previous?.toLat ?? bus.lat,
            fromLon: previous?.toLon ?? bus.lon,
            toLat: bus.lat,
            toLon: bus.lon,
            started: previous ? now : now - 1400,
          });
        }
        const motion = busMotion.get(bus.id)!;
        const t = Math.min(1, Math.max(0, (now - motion.started) / 1400));
        if (t < 1) busAnimUntil = Math.max(busAnimUntil, motion.started + 1400);
        const eased = t * t * (3 - 2 * t);
        const from = projector!.xz(motion.fromLon, motion.fromLat);
        const to = projector!.xz(motion.toLon, motion.toLat);
        return [{
          ...bus,
          heading: Math.atan2(from.z - to.z, to.x - from.x),
          lat: motion.fromLat + (motion.toLat - motion.fromLat) * eased,
          lon: motion.fromLon + (motion.toLon - motion.fromLon) * eased,
        }];
      });
      busRecords = markersFromPoints(
        buses.map((bus) => ({
          lon: bus.lon,
          lat: bus.lat,
          props: {
            kind: "bus",
            heading: bus.heading,
            id: bus.id,
            route_id: bus.route_id,
            route_no: bus.route_no,
            village: bus.is_village ? 1 : 0,
            next_stop: bus.next_stop,
            collected_at: bus.collected_at,
          },
        })),
        terrainGrid,
        projector,
        0,
      );
      const city = busRecords.filter((record) => record.props.village !== 1);
      const village = busRecords.filter((record) => record.props.village === 1);
      busRecords = [...city, ...village];
      const scale = lifeScale();
      groundBuses(busRecords,scale.bus,mobile,layersRef.current.roads ? surface : undefined);
      // Keep instance buffers while buses interpolate. Picking depends on
      // stable city/village and open/closing child order.
      const updatePair = (kind: LayerKey, batches: MarkerRecord[][], size: number,
        create: (items: MarkerRecord[], index: number) => THREE.InstancedMesh) => {
        const group = groups[kind] ?? new THREE.Group();
        batches.forEach((items, index) => {
          const mesh = group.children[index] as THREE.InstancedMesh | undefined;
          if (mesh && mesh.instanceMatrix.count >= items.length) {
            writeInstances(mesh, items, size);
          } else {
            if (mesh) disposeMapMeshes(mesh);
            const next = create(items, index);
            group.add(next);
            if (index === 0 && group.children.length === 2) group.children.reverse();
          }
        });
        if (!groups[kind]) replaceMesh(kind, group);
      };
      updatePair("buses", [city, village], scale.bus, (items, index) =>
        vehicleMesh(items, index ? 0x329b78 : 0xe9704f, scale.bus, index === 1));
      const displayPlaces = pendingLive.places.length ? pendingLive.places : fallbackModel.current;
      if (drawnPlaces === displayPlaces) {
        if (!interpolating) requestPresent(1);
        return;
      }
      drawnPlaces = displayPlaces;
      // The entire city already has meshes. Keep the corresponding labels in
      // the same snapshot, independent of the short home recommendations.
      liveLabels = drawnPlaces.filter(p => p.name !== "오산시보건소").map(p => ({
        id:p.id, label:p.name, kind:p.kind, lat:p.lat, lon:p.lon,
        open: Boolean(p.open), closingSoon:p.closing_soon, image:"", activity:p.activity,
        place:{...p, dist_m:null},
      }));
      const placeColor = { pharmacies: mobile ? 0xe0a03a : 0xd7a15a, clinics: 0xa34a38, libraries: 0x4f8eaa } as const;
      placeLayers.forEach((kind) => {
        const source = displayPlaces.filter((place) => place.kind === placeIcons[kind] && place.name !== "오산시보건소");
        const records = markersFromPoints(
          source.map((place) => ({
            lon: place.lon,
            lat: place.lat,
            props: {
              kind, radius:kind==="libraries"?19:13,
              id: place.id,
              name: place.name,
              addr: place.addr,
              tel: place.tel,
              category: place.category,
              closing: place.closing_soon ? 1 : 0,
              tone: place.activity?.tone ?? "unknown",
              status: place.activity?.text ?? "",
              closes_at: place.closes_at ?? "",
            },
          })),
          terrainGrid!,
          projector!,
          1,
        );
        const open = records.filter((record) => record.props.closing !== 1);
        const closing = records.filter((record) => record.props.closing === 1);
        placeRecords[kind] = [...open, ...closing];
        updatePair(kind, [open, closing], scale.place, (items, index) =>
          markerMesh(items, index ? 0xc45c4a : placeColor[kind],
            kind === "libraries" ? 19 : 13, mobile, scale.place, kind));
      });
      lastLifeScale = "";
      if (!interpolating) requestPresent(1);
    };

    const clearRoute = () => {
      if (!routeLine) return;
      disposeMapMeshes(routeLine);
      routeLine = null;
    };
    const drawRoute = (route: RouteShape) => {
      if (!terrainGrid || !projector) {
        requestPresent(1);
        return;
      }
      const bounds = terrainGrid.bounds;
      const visibleStops = route.stops.filter((stop) => stop.in_osan && sampleTerrain(terrainGrid!, stop.lon, stop.lat) != null);
      const parts = clipLine((route.geometry?.coordinates ?? []) as LonLat[], bounds);
      const group = new THREE.Group();
      const segments: THREE.Matrix4[] = [];
      const segment = new THREE.Object3D();
      const lineMaterial = clay(route.is_village ? 0x16856b : 0xe65736, { detail: 0.2, prints: 0, scale: 0.4, boil: 0, shine: 0.3 });
      const addSegment = (startLon: number, startLat: number, endLon: number, endLat: number) => {
        const inset = (lon: number, lat: number): LonLat => {
          const bounds = terrainGrid!.bounds;
          const padLon = (bounds.east - bounds.west) * 0.0002;
          const padLat = (bounds.north - bounds.south) * 0.0002;
          return [
            Math.min(bounds.east - padLon, Math.max(bounds.west + padLon, lon)),
            Math.min(bounds.north - padLat, Math.max(bounds.south + padLat, lat)),
          ];
        };
        const [safeStartLon, safeStartLat] = inset(startLon, startLat);
        const [safeEndLon, safeEndLat] = inset(endLon, endLat);
        const startSample = sampleTerrain(terrainGrid!, safeStartLon, safeStartLat);
        const endSample = sampleTerrain(terrainGrid!, safeEndLon, safeEndLat);
        if (startSample == null || endSample == null) return;
        startLon = safeStartLon;
        startLat = safeStartLat;
        endLon = safeEndLon;
        endLat = safeEndLat;
        const start = projector!.xz(startLon, startLat);
        const end = projector!.xz(endLon, endLat);
        const from = new THREE.Vector3(start.x, startSample + 8, start.z);
        const to = new THREE.Vector3(end.x, endSample + 8, end.z);
        const direction = new THREE.Vector3().subVectors(to, from);
        const length = direction.length();
        if (length < 1) return;
        segment.scale.set(1, length + 1, 1);
        segment.position.copy(from).add(to).multiplyScalar(0.5);
        segment.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
        segment.updateMatrix();
        segments.push(segment.matrix.clone());
      };
      for (const part of parts) {
        for (let index = 1; index < part.length; index += 1) {
          addSegment(part[index - 1][0], part[index - 1][1], part[index][0], part[index][1]);
        }
      }
      if (!parts.length && visibleStops.length > 1) {
        for (let index = 1; index < visibleStops.length; index += 1) {
          addSegment(visibleStops[index - 1].lon, visibleStops[index - 1].lat, visibleStops[index].lon, visibleStops[index].lat);
        }
      }
      const width = mobile ? 6 : 4;
      const cord = new THREE.InstancedMesh(new THREE.CylinderGeometry(width, width, 1, 10), lineMaterial, segments.length);
      segments.forEach((matrix, i) => cord.setMatrixAt(i, matrix));
      group.add(cord);
      const stops = markerMesh(
        markersFromPoints(
          visibleStops.map((stop) => ({ lon: stop.lon, lat: stop.lat, props: { name: stop.name } })),
          terrainGrid,
          projector,
          12,
        ),
        0xc47a45,
        mobile ? 11 : 8,
        mobile,
      );
      stops.userData.routeStops = visibleStops;
      stops.userData.routeNo = route.route_no;
      stops.userData.routeId = route.id;
      group.add(stops);
      routeLine = group;
      root.add(group);
      const focus = visibleStops.length ? visibleStops : route.stops.filter((stop) => stop.in_osan && sampleTerrain(terrainGrid!, stop.lon, stop.lat) != null);
      if (focus.length) {
        const lats = focus.map((stop) => stop.lat);
        const lons = focus.map((stop) => stop.lon);
        const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
        const midLon = (Math.min(...lons) + Math.max(...lons)) / 2;
        const center = projector.xz(midLon, midLat);
        target.x = center.x;
        target.z = center.z;
        clampTarget();
        const span = Math.max(
          (Math.max(...lats) - Math.min(...lats)) * 111320,
          (Math.max(...lons) - Math.min(...lons)) * 111320 * Math.cos((midLat * Math.PI) / 180),
        );
        orbit.radius = THREE.MathUtils.clamp(Math.max(span * 1.25, 900), 900, mobile ? 2800 : 2600);
      }
      setDetail(previous => previous?.routeId === route.id ? {
        ...previous, lines: scheduleLines(route), retryRoute:false,
      } : previous);
      requestPresent(1);
    };

    const showRoute = (routeId: string) => {
      const request = ++routeRequest;
      clearRoute();
      requestPresent(1);
      if (!routeId || !sceneReady) return;
      const cached = routeShapes.get(routeId);
      if (cached) {
        drawRoute(cached);
        return;
      }
      const current = () => !disposed && request === routeRequest && selectedRouteRef.current === routeId;
      void fetch(`/api/bus-route?id=${encodeURIComponent(routeId)}`)
        .then((response) => (response.ok ? response.json() as Promise<RouteShape> : null))
        .then((route) => {
          if (!current()) return;
          if (!route || route.id !== routeId || !Array.isArray(route.stops)) throw new Error("route unavailable");
          drawRoute(route);
          routeShapes.set(routeId, route);
        })
        .catch(() => {
          if (!current()) return;
          clearRoute();
          requestPresent();
          setDetail(previous => previous?.routeId === routeId ? {
            ...previous, retryRoute:true, lines:["이 노선의 경로와 시간표를 불러오지 못했습니다."],
          } : previous);
        });
    };

    const extras = new Map<string,THREE.InstancedMesh>();
    let otherLabels: HomeMarker[] = [];
    let localLayer:THREE.Group | undefined;
    let streetPads:THREE.Group | undefined;
    let loadingPads=false;
    // At street scale, pads are road furniture. Only the directory view
    // adds captions and a selection rim. Do not load it for a city overview.
    function syncStreetPads() {
      const visible = !!surface && layersRef.current.roads && orbit.radius<1050 &&
        variantRef.current!=="city" && !onCenterChangeRef.current && !markersRef.current[0]?.service;
      if (streetPads) {streetPads.visible=visible;return}
      if (!visible || loadingPads || !terrainGrid || !projector) return;
      loadingPads=true;
      void import("@/lib/local-services/street.json").then(({default:data})=>{
        if (disposed || !terrainGrid || !projector || !surface) return;
        const points=data.yellow.map(p=>({
          id:p.id,label:p.name,service:"yellow",kind:"life" as const,venue:true,
          image:"",lat:p.lat,lon:p.lon,roadAngle:p.roadAngle,
        }));
        streetPads=localGround(points,undefined,terrainGrid,projector,surface);
        streetPads.visible=false;
        root.add(streetPads);
        requestPresent();
      },()=>{ /* Optional street detail. Opening the directory can retry independently. */ });
    }
    let lastLocalId:string | undefined;
    const localTops=new Map<string,number>();
    let lastSurface:typeof surface;
    const stopIds = new Set<string>();
    let lastMarkers: HomeMarker[] | undefined;
    let lastPlaces: OpenPlace[] | undefined;
    let lastVariant = "";
    let lastLayers: typeof layers | undefined;
    const facilityById = new Map<string,MarkerRecord>();
    let maskHosts: ReturnType<typeof hostBuildingMask> | undefined;
    let lastSiteMinute = -1;
    let badgeDay = "";
    const counts = new Map<string, number>();
    const siteByName = new Map(sites.map(site=>[site.name,site]));
    let lastLayoutNear: boolean | undefined;
    // Either data request may resolve first. Keep the independent MOLIT
    // inventory, suppressing only IDs that have their own clay shelter.
    function syncFacilityStops(mesh: THREE.InstancedMesh) {
      const all: MarkerRecord[]=mesh.userData.allFacilities;
      const filtered=all.filter(r=>r.props.t!=="bus_stop_molit" ||
        !(stopIds.has("stop:"+r.props.sid) || stopIds.has("stop:GGB"+r.props.sid)));
      if (filtered.length===facilityRecords.length && filtered.every((r,i)=>r===facilityRecords[i])) return;
      facilityRecords=filtered;
      writeInstances(mesh,filtered,1);
    }
    function syncExtras(near: boolean) {
      // Layout, host masking and raycasting must see the same visible groups.
      for (const kind of ["clinics", "pharmacies"] as const) {
        const group = groups[kind];
        if (group) group.visible = near && layersRef.current[kind];
      }
      if (!terrainGrid || !projector || !scenery) return;
      const current = markersRef.current;
      const selectedId=current[0]?.service ? activeRef.current : undefined;
      const roadLevel=layersRef.current.roads ? surface : undefined;
      const layoutChanged=lastLayoutNear !== near || lastMarkers !== current || lastPlaces !== drawnPlaces ||
        lastVariant !== variantRef.current || lastLayers !== layersRef.current;
      const minute = Math.floor(Date.now()/60000);
      if (minute !== lastSiteMinute) {
        lastSiteMinute = minute;
        scenery.syncSites(new Date());
      }
      if (layoutChanged) {
        lastLayoutNear = near;
        lastVariant = variantRef.current;
        lastPlaces = drawnPlaces;
        lastLayers = layersRef.current;
        lastMarkers = current;
        const batches = new Map<string,HomeMarker[]>();
        otherLabels = current.filter(m=>m.kind!=="stop");
        stopIds.clear();
        for (const marker of current) {
          if (variantRef.current==="city" && marker.kind!=="stop") continue;
          if (!Number.isFinite(marker.lon) || !Number.isFinite(marker.lat)) continue;
          // The saved home has a single anchored icon. Keep the 3D preview
          // only while choosing a home in registration mode.
          if (marker.kind === "home" || marker.id.startsWith("camera:")) continue;
          if (marker.venue || marker.id.startsWith("civic:") || ["pharmacy","clinic","library","bus"].includes(marker.kind)) continue;
          if (/\/(school|community_center|library|market|pharmacy|clinic)\.png$/.test(marker.image)) continue;
          if (marker.kind === "shop" && marker.activity) continue;
          const kind = marker.kind === "life" ? "event" : marker.kind;
          const batch = batches.get(kind) ?? [];
          if (kind==="stop") {
            if (stopIds.has(marker.id)) continue;
            stopIds.add(marker.id);
            batch.push(marker);
          } else if (!batch.some(item=>item.lat===marker.lat && item.lon===marker.lon)) batch.push(marker);
          batches.set(kind,batch);
        }
        if (groups.facilities instanceof THREE.InstancedMesh) syncFacilityStops(groups.facilities);
        for (const mesh of extras.values()) mesh.visible=false;
        const extraRecords: MarkerRecord[] = [];
        for (const [kind,batch] of batches) {
          const records = markersFromPoints(batch.map(m=>({lat:m.lat,lon:m.lon,props:{kind,id:m.id,...(kind==="stop" ? {radius:stopRadius} : {})}})),terrainGrid,projector,1);
          let mesh = extras.get(kind);
          if (!mesh || mesh.instanceMatrix.count < batch.length) {
            if (mesh) disposeMapMeshes(mesh);
            mesh = markerMesh(records,0xffffff,kind==="stop"?stopRadius:21,mobile,1,kind);
            if (kind==="stop") mesh.userData.updateStops=stopView<HomeMarker>(mesh);
            extras.set(kind,mesh);
            root.add(mesh);
          }
          mesh.visible=true;
          if (kind==="stop") mesh.userData.platforms=batch;
          else mesh.userData.markers=batch;
          mesh.userData.records=records;
          extraRecords.push(...records);
        }
        const records = [
          ...(layersRef.current.civic ? civicRecords : []),
          ...scenery.siteRecords.filter(r => !r.props.retired && (r.props.kind === "small_library"
            ? layersRef.current.libraries : layersRef.current.buildings)),
          ...placeLayers.flatMap(kind => groups[kind]?.visible ? placeRecords[kind] : []),
          ...extraRecords,
        ];
        layoutFacilities(records);
        if (maskHosts?.coversPoint && stopIds.size) clearStopCentres(records,maskHosts.coversPoint);
        drapeFacilities(records, terrainGrid, projector);
        if (layersRef.current.roads && surface) {
          for (const r of extraRecords) if (r.props.kind==="stop") {
            r.props.drawY=surface(drawX(r),drawZ(r),drawY(r)-1)+.55;
          }
        }
        maskHosts?.(records);
        scenery.reserveGroves(records);
        facilityById.clear();
        for (const r of records) {
          facilityById.set(String(r.props.id), r);
          if (r.props.name) facilityById.set(String(r.props.name),r);
          if (r.props.kind==="school" || r.props.kind==="community_center")
            facilityById.set(`civic:${r.props.kind}:${r.props.name}`,r);
        }
        scenery.syncSites(new Date());
        for (const mesh of [...extras.values(), ...(groups.civic?.children ?? [])]) {
          if (mesh instanceof THREE.InstancedMesh && mesh.visible && mesh.userData.records && !mesh.userData.updateStops)
            writeInstances(mesh,mesh.userData.records,1);
        }
        for (const kind of placeLayers) {
          groups[kind]?.children.forEach((mesh,index)=>{
            if (mesh instanceof THREE.InstancedMesh)
              writeInstances(mesh,placeRecords[kind].filter(r=>Number(r.props.closing)===index),1);
          });
        }
      }
      // Sampling must follow host masking, public model positioning and live
      // facility transforms, so the ring and its label sit on the same surface.
      if (current[0]?.service || localLayer) {
        if (!layoutChanged && lastLocalId===selectedId && lastSurface===roadLevel) return;
        if(localLayer)disposeMapMeshes(localLayer);
        localLayer=undefined;
        localTops.clear();
        lastLocalId=selectedId;
        lastSurface=roadLevel;
        if (!current[0]?.service) return;
        const layers=layersRef.current;
        const roomMeshes=[groups.civic,...placeLayers.map(k=>groups[k])]
          .flatMap(g=>g?.visible ? g.children.filter(m=>m.visible) : []);
        const scene=scenery;
        const roofAt=(x:number,z:number)=>{
          const ray=new THREE.Raycaster(new THREE.Vector3(x,5000,z),new THREE.Vector3(0,-1,0));
          const top=Math.max(
            layers.buildings ? maskHosts?.roofAt(x,z) ?? -Infinity : -Infinity,
            scene.siteRoof(x,z,layers.buildings,layers.libraries),
            ray.intersectObjects(roomMeshes,false)[0]?.point.y ?? -Infinity,
          );
          return Number.isFinite(top) ? top : undefined;
        };
        const points=current.filter((p):p is HomeMarker & LocalPoint=>!!p.service);
        localLayer=localGround(points,selectedId,terrainGrid,projector,roadLevel,roofAt);
        const matrix=new THREE.Matrix4();
        for (const mesh of localLayer.children) if(mesh instanceof THREE.InstancedMesh) {
          mesh.userData.markers.forEach((marker:LocalPoint,i:number)=>{
            mesh.getMatrixAt(i,matrix);
            localTops.set(marker.id,matrix.elements[13]);
          });
        }
        root.add(localLayer);
      }
    }
    // A post is a transient label only. No mesh, picking target or extra feed.
    const postIdleView=postIdle(()=>{
      if(!disposed && !frame && !document.hidden)drawLabels();
    });
    let postButton:HTMLButtonElement|undefined;
    let lastPost:MapPost|undefined;
    let lastLayout="", postBlocked=false;
    const resetPost=()=>{
      postIdleView.reset();
      lastLayout="";
      postButton?.remove();
      postButton=undefined;
      lastPost=undefined;
    };
    const postLabel=(nodes:HTMLElement[],controls?:DOMRect[])=>{
      const posts=postsRef.current;
      if(!posts?.length || !onPostRef.current ||
        activeRef.current || detailRef.current || previousView || document.hidden ||
        orbit.radius>postRadius || navigationTimer || pointers.size || !projector || !terrainGrid) {
        resetPost();
        return;
      }
      const w=container.clientWidth,h=container.clientHeight;
      const view=[target.x,target.z,orbit.theta,orbit.phi,orbit.radius,w,h].join("/");
      if(!postIdleView.settled(view)){
        lastLayout="";
        return;
      }
      const post=focusedPost(posts,target,orbit.radius,projector.xz,seoulDay(new Date()).date);
      if(!post)return;
      const page=container.closest(".map-page");
      if(page?.querySelector(".site-panel,.detail-sheet"))return;
      const layout=facilityById.get(post.name);
      const {x,z}=projector.xz(post.lon,post.lat);
      const ground=sampleTerrain(terrainGrid,post.lon,post.lat);
      if(ground==null)return;
      const poi=new THREE.Vector3(layout?drawX(layout):x,(layout?drawY(layout):ground)+18,layout?drawZ(layout):z);
      const screen=poi.clone().project(camera);
      if(Math.abs(screen.z)>1)return;
      // Only probe the building geometry once per settled viewpoint and
      // location. The last few metres may be the facility's own roof.
      const key=[poi.x,poi.y,poi.z,layersRef.current.buildings].join("/");
      if(lastLayout!==key){
        lastLayout=key;
        postBlocked=false;
        if(buildings?.visible && layersRef.current.buildings){
          const ray=new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(screen.x,screen.y),camera);
          ray.far=Math.max(0,camera.position.distanceTo(poi)-20);
          postBlocked=!!ray.intersectObject(buildings,false).length;
          const remainder=buildings.userData.remainder;
          if(!postBlocked && remainder?.visible)postBlocked=!!ray.intersectObject(remainder,false).length;
        }
      }
      if(postBlocked)return;
      // Text and badges are mounted first. Read the actual hit rectangles
      // only for a visible, settled venue, before writing the bubble itself.
      const origin=container.getBoundingClientRect();
      const relative=(box:DOMRect)=>({
        left:box.left-origin.left,right:box.right-origin.left,
        top:box.top-origin.top,bottom:box.bottom-origin.top,
      });
      const blocked=nodes.map(node=>relative(node.getBoundingClientRect()));
      if(homeButton && !homeButton.hidden){
        const x=parseFloat(homeButton.style.left),y=parseFloat(homeButton.style.top);
        blocked.push({left:x-35,right:x+35,top:y-91,bottom:y+7});
      }
      page?.querySelectorAll(".daily-brief,.home-chip,.home-dock,.traffic-controls,.register-bar,.register-sheet,.map-status,.map-tools,.map-detail").forEach(el=>{
        const b=el.getBoundingClientRect();
        if(b.width && b.height)blocked.push(relative(b));
      });
      for(const box of controls ?? [])blocked.push(relative(box));
      const signIndex=post.video ? nodes.findIndex(node=>
        (node.dataset.name ?? node.getAttribute("aria-label")?.split(" · ")[0])===post.name) : -1;
      const slot=postSlot((screen.x+1)*w/2,(1-screen.y)*h/2,w,h,blocked,
        post.video ? {sign:blocked[signIndex]} : undefined);
      if(!slot)return;
      if(!postButton || lastPost!==post || postButton.classList.contains("compact")!==slot.compact ||
        postButton.classList.contains("beside")!==!!slot.side){
        lastPost=post;
        const button=document.createElement("button");
        button.type="button";
        button.dataset.post=post.id;
        button.setAttribute("aria-label",[post.name,post.video && "YouTube 영상",post.title,post.date,post.time,post.source].filter(Boolean).join(" · "));
        const meta=document.createElement("small");
        meta.textContent=post.video ? "YouTube · "+post.name+" ›" : post.date.slice(5).replace("-",".")+" · "+post.name+" ›";
        const title=document.createElement("strong");
        title.textContent=post.video ? post.video.caption ?? post.title : slot.compact ? compactHeadline(post) : post.title;
        if(slot.side)button.textContent="YouTube ›";
        else button.append(meta,title);
        button.onclick=event=>{
          event.stopPropagation();
          // A short touch can redraw the labels before the canvas dispatches
          // the tap. Use the current record only if this same post still exists.
          const item=postsRef.current?.find(p=>p.id===post.id && p.url===post.url &&
            p.lat===post.lat && p.lon===post.lon && p.title===post.title);
          if(item && !activeRef.current && !detailRef.current && !previousView && !document.hidden &&
             !page?.querySelector(".site-panel,.detail-sheet"))onPostRef.current?.(item);
        };
        postButton=button;
      }
      const resized=postButton.style.width!==slot.width+"px";
      postButton.className="map-post"+(post.video?" video-post":"")+(slot.below?" below":"")+(slot.compact?" compact":"")+
        (slot.side?" beside beside-"+slot.side:"");
      Object.assign(postButton.style,{left:slot.left+"px",top:slot.top+"px",width:slot.width+"px"});
      postButton.style.setProperty("--tip",slot.tail+"px");
      textLabels.append(postButton);
      // Preserve a cancellation if the title actually overflows. Measure it
      // only when this card is first shown or the available width changes.
      if (resized && !post.video) {
        const status=post.title.match(/취소|연기|중단|정정/)?.[0];
        const headline=postButton.querySelector("strong");
        const meta=postButton.querySelector("small");
        if (status && headline && meta) {
          const clipped=headline.scrollHeight>headline.clientHeight+1;
          meta.textContent=(clipped ? status+" · " : "")+post.date.slice(5).replace("-",".")+" · "+post.name+" ›";
        }
      }
    };
    // A site with news can have a badge label instead of its regular sign.
    // Both labels should open the site's own panel, which includes the news.
    const markerSite = (marker:HomeMarker) => {
      if (marker.service || marker.id.startsWith("pay:")) return;
      if (!marker.venue && marker.kind!=="shop" && marker.label!=="오산시보건소") return;
      const site=siteByName.get(marker.label);
      if (site && Math.abs(marker.lat-site.lat)<.001 && Math.abs(marker.lon-site.lon)<.001) return site;
    };
    const selectSite = (id:string) => { location.href="/#site-"+id; };
    const selectMarker = (marker:HomeMarker) => {
      if (variantRef.current!=="city" || marker.kind==="stop") {
        const site=markerSite(marker);
        if (site) selectSite(site.id);
        else onMarkerRef.current?.(marker);
        return;
      }
      if (marker.place && isMedicalPlace(marker.place) && pendingLive?.places.length) {
        const current=pendingLive.places.find(p=>p.kind===marker.kind && p.id===marker.id);
        setDetail(current ? livePlaceDetail(current) : null);
        return;
      }
      setDetail({
        ...markerDetail(marker),
        share:marker.place ? placeShare(marker.place) :
          marker.kind==="shop" && marker.lines?.[0] ? [{kind:"shop",id:marker.id,name:marker.label,address:marker.lines[0],lat:marker.lat,lon:marker.lon}] : undefined,
        layer:marker.kind==="library" ? "libraries" : marker.kind==="shop" ? "stores" : undefined,
      });
    };
    const isActive = (marker:HomeMarker) => activeRef.current===marker.id ||
      (!!activeRef.current && activeRef.current===marker.label && !!markerSite(marker));
    const markerButtons = new WeakMap<HomeMarker, HTMLButtonElement>();
    const setTextLabels = (nodes: HTMLElement[],controls?:DOMRect[]) => {
      const focused=document.activeElement;
      const key=focused instanceof HTMLButtonElement && textLabels.contains(focused)
        ? focused.dataset.selection : undefined;
      textLabels.replaceChildren(...nodes);
      postLabel(nodes,controls);
      // Bus animation and live updates may replace a button between Tab
      // and Enter. Restore focus by identity, including same-name stops.
      if (key) nodes.find(node=>node.dataset.selection===key)?.focus({preventScroll:true});
      else if (focused instanceof HTMLButtonElement && textLabels.contains(focused)) focused.focus({preventScroll:true});
    };
    // Replacing the animated node restarts its CSS timeline on every bus
    // frame. Keep it mounted while rebuilding the surrounding text labels.
    const textLabels = document.createElement("div");
    textLabels.style.display = "contents";
    labelHost.replaceChildren(textLabels);
    let homeButton: HTMLButtonElement | undefined;
    let scenery: ReturnType<typeof miniatureScene> | undefined;
    let homePanels:{left:number;top:number;right:number;bottom:number}[]=[];
    const drawLabels = () => {
      if (!detailRef.current) selectedMark = "";
      const width = container.clientWidth;
      const height = container.clientHeight;
      const nodes: HTMLElement[] = [];
      let homeVisible = false;
      // The home button is anchored to the address, including its caption.
      // Reserve the 54 × 68 px button plus the upward bounce of its icon.
      let homeAnchor: {rawX:number;rawY:number} | undefined;
      const coversHome = (x:number,top:number,bottom:number) => homeAnchor &&
        Math.abs(x-homeAnchor.rawX) < 106 && top < homeAnchor.rawY+4 && bottom > homeAnchor.rawY-(reduced ? 72 : 89);
      const displayedNames = new Set<string>();
      const occupied: Array<{ x: number; y: number; timeBottom?:number; home?:boolean }> = [];
      const picking=variantRef.current==="register" && !!onCenterChangeRef.current;
      // The registration map ends above the card on phones and beside
      // it in landscape. Only a floating desktop card covers the canvas.
      const registerBottom=width>=820 && height>=480 ? 246 : 76;
      const minTop = picking ? 94 : mobile ? 132 : 34;
      const today = seoulDay(new Date()).date;
      if (today !== badgeDay) { counts.clear(); badgeDay = today; }
      const selected = activeRef.current ? siteByName.get(activeRef.current) : undefined;
      const shopName = selectedMart();
      const reserved = shopName && scenery?.martBounds(shopName,camera,width,height);
      const panels = reserved ? [reserved] : !previousView && variantRef.current!=="city" ? homePanels : [];
      const obstructed=(x:number, half:number, top:number, bottom:number)=>
        panels.some(box=>x+half>box.left && x-half<box.right && top<box.bottom && bottom>box.top);
      const serviceMode=!!markersRef.current[0]?.service;
      const drawSigns = (stationsOnly = false, priority = false, selectedOnly = false) => {
        if (!scenery || serviceMode) return;
        const variant = variantRef.current;
        const bottom = stationSpace ? stationSpace.height-20 : height - (variant === "home" ? 102 : variant === "register" ? registerBottom : 42);
        const displayed = new Set<string>();
        for (const pin of scenery.pins) {
          if (stationsOnly !== (pin.kind === "station")) continue;
          const building = siteByName.get(pin.name);
          const tenant = building && daisoTenants.get(building.id);
          const site = tenant && tenant === selected ? tenant : building;
          if (selectedOnly && site !== selected) continue;
          const work = site && workAt(site.name,today);
          if (site && isWorkSite(site) && !work) continue;
          // Stations share the building batch, not the railway track mesh.
          const layer = site?.model === "small_library" ? "libraries" :
            pin.kind === "station" || pin.kind === "civic" ? "buildings" : "roads";
          if (!layersRef.current[layer]) continue;
          if (displayed.has(pin.name) || displayedNames.has(pin.name) || (pin.kind === "avenue" && orbit.radius > 5600)) continue;
          const v = pin.point.clone().project(camera);
          if (Math.abs(v.z) > 1) continue;
          const x = (1 + v.x) * width / 2;
          if (x < 18 || x > width-18) continue;
          const store = building?.model === "mart" && (pin.name === shopName ? reserved :
            scenery.martBounds(pin.name,camera,width,height));
          // A shared pair is only 36px tall. Leave the narrow space between
          // the home brief and the cart available for those two tap targets.
          const shared = tenant && building && selected !== site;
          const clearance = shared ? 20 : 26;
          const y = store ? store.top - (shared ? 22 : 31) : (1 - v.y) * height / 2 - 13;
          if (site?.model === "vet" && !inNeighborhood()) continue;
          if (priority && !tenant && (!site || ["vet","grocery","post","education"].includes(site.model))) continue;
          const stationFocus = stationSpace && pin.kind === "station" && pin.name === activeRef.current;
          const ceiling = stationFocus ? 19 : previousView ? 24 : variant === "home" ? 26 : minTop;
          if (stationSpace && x+65 > stationSpace.width) continue;
          if (y < ceiling-42 || y > bottom+10) continue;
          const signX = THREE.MathUtils.clamp(x, 70, width-70);
          const anchorY = store ? y : stationFocus ? Math.max(ceiling,y-25) : work || tenant || site?.daiso ? y-18 : y;
          const choices = store ? [0,-25,-47,-64] : [0,-25,-47,23];
          const signY = choices.map(delta=>anchorY+delta).find(cy=>cy>=ceiling && cy<=bottom && !coversHome(signX,cy-23,cy+23) &&
            !obstructed(signX,81,cy-clearance,cy+clearance) &&
            !occupied.some(o=>Math.abs(o.x-signX)<138 && Math.abs(o.y-cy)<52));
          if (signY == null) continue;
          if (shared) {
            nodes.push(sharedShopButton(building,signX-34,signY,selectSite), sharedShopButton(tenant,signX+34,signY,selectSite));
            occupied.push({x:signX,y:signY});
            displayedNames.add(building.name);
            displayedNames.add(tenant.name);
            continue;
          }
          const name = site?.name ?? pin.name;
          const sign = document.createElement(site ? "button" : "span");
          sign.className = `map-sign ${pin.kind}`;
          if (site) {
            sign.setAttribute("type","button");
            sign.dataset.selection = "site:"+site.id;
            sign.onclick = () => selectSite(site.id);
            if (activeRef.current===site.name) {
              sign.classList.add("selected-place");
              sign.setAttribute("aria-current","true");
            }
          }
          sign.dataset.name = name;
          const status = site && siteActivity(site);
          if (work) addTimeLabel(sign, name, work.label, work.planned?"planned":"work");
          else if (status?.text) addTimeLabel(sign, name, status.text, status.tone);
          else sign.textContent = name;
          if (site) {
            if (!counts.has(pin.name)) counts.set(pin.name,facilityCount(pin.name, today));
            const count = counts.get(pin.name);
            if (count) {
              const badge = document.createElement("b");
              badge.className = "news-badge";
              badge.textContent = String(count);
              badge.setAttribute("aria-label", "공지 " + count + "건");
              if (sign.classList.contains("time-label")) {
                sign.classList.add("news-count");
                sign.setAttribute("aria-label",sign.getAttribute("aria-label")+" · 공지 "+count+"건");
              }
              sign.insertBefore(badge,sign.querySelector("small"));
            }
          }
          sign.style.left = signX+"px";
          sign.style.top = signY+"px";
          nodes.push(sign);
          occupied.push({x:signX,y:signY});
          displayedNames.add(pin.name);
          displayedNames.add(name);
          displayed.add(pin.name);
        }
      };
      const padX = Math.min(72, width * 0.18);
      // Reserve the selected shop before nearby landmarks can use its slot.
      if (selected && (shopName || selected.daiso || daisoTenants.has(selected.id))) drawSigns(false,false,true);
      if (variantRef.current === "city") drawSigns(true);
      if (variantRef.current !== "city" || markersRef.current.length) {
        if (!projector || !terrainGrid) {
          if (variantRef.current !== "city") {
            textLabels.replaceChildren();
            if (homeButton) homeButton.hidden = true;
            return;
          }
        } else {
          const rank = (marker: HomeMarker) => {
            if (isActive(marker)) return -4;
            if (marker.service || marker.id.startsWith("pay:")) return -2;
            if (marker.kind === "home" || marker.id.startsWith("camera:")) return -3;
            if (marker.newsCount || workAt(marker.label,today)) return -1;
            if (marker.kind === "stop") return 2;
            if (marker.kind === "bus") return 1;
            if (marker.id.startsWith("civic:")) return 1;
            if (marker.open || marker.kind === "pharmacy" || marker.kind === "clinic") return 2;
            return 3;
          };
          const projected = [];
          const stops = extras.get("stop");
          const stopLimit = stopLabelLimit(orbit.radius,width*height,mobile);
          const visibleStops: HomeMarker[] = stops?.visible ? stops.userData.markers : [];
          const labels = otherLabels.concat(stopLimit ? visibleStops : visibleStops.filter(m=>m.id===activeRef.current));
          const homeIds = new Set(labels.map(item => item.id));
          const candidates = serviceMode || variantRef.current === "city" || labels[0]?.id.startsWith("camera:") ? labels :
            labels.concat(liveLabels.filter(item => !homeIds.has(item.id) && (item.activity?.text ||
              item.id === activeRef.current || orbit.radius < 1050)));
          for (const marker of candidates) {
            if (variantRef.current === "city" && marker.kind === "shop" && !layersRef.current.stores) continue;
            if (!layersRef.current.libraries && (marker.kind === "library" || siteByName.get(marker.label)?.model === "small_library")) continue;
            if (!inNeighborhood() && (marker.kind === "clinic" || marker.kind === "pharmacy")) continue;
            if (previousView && marker.kind === "home") continue;
            const ground = sampleTerrain(terrainGrid, marker.lon, marker.lat);
            if (ground == null) continue;
            const xz = projector.xz(marker.lon, marker.lat);
            // Merchant locations are address-level, and branches can share a name.
            const layout = marker.service ? undefined : marker.id.startsWith("pay:") ? marker.modelId && facilityById.get(marker.modelId) :
              facilityById.get(marker.id) ?? facilityById.get(marker.label);
            const lift = marker.service==="yellow" ? 0 : marker.service ? 13 : marker.kind === "home" ? 1 : marker.id.startsWith("camera:") ? 6 : layout
              ? Number(layout.props.radius ?? (layout.props.kind === "school" ? 50 : 22))*sizeOf(layout)*1.85+5
              : marker.newsCount || marker.kind === "life" ? 78 : 42;
            const point = new THREE.Vector3(layout ? drawX(layout) : xz.x, (layout ? drawY(layout) : localTops.get(marker.id) ?? ground) + lift, layout ? drawZ(layout) : xz.z).project(camera);
            if (point.z < -1 || point.z > 1) continue;
            const rawX = (point.x * 0.5 + 0.5) * width;
            // Keep the caption above the full selected rim even when looking straight down.
            const padGap = marker.service==="yellow"
              ? Math.max(22, Math.ceil(5 * height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * orbit.radius)) + 8) : 0;
            const rawY = (-point.y * 0.5 + 0.5) * height - padGap;
            if (rawX < 0 || rawX > width || rawY < (isActive(marker) ? 18 : 64) || rawY > height - 18) continue;
            projected.push({ marker, rawX, rawY, distance: Math.hypot(xz.x - target.x, xz.z - target.z) });
          }
          homeAnchor = picking ? {rawX:width/2, rawY:height/2} : projected.find(item => item.marker.kind === "home");
          projected.sort((a, b) => rank(a.marker) - rank(b.marker) || a.distance - b.distance);
          const top = previousView || previouslyNear === false || variantRef.current === "home" ? 46 : variantRef.current === "register" ? 125 : minTop + 36;
          const bottom = stationSpace?.height ?? cameraSpace?.height ?? height - (variantRef.current === "home" ? 92 : variantRef.current === "register" ? registerBottom : 18);
          const offsets = [[0, 0], [0, -26], [-35, 0], [35, 0], [0, 28], [0,-52], [-48,-32], [48,-32], [-48,32], [48,32]];
          let liveCount = 0, stopCount = 0, landmarksPlaced = false;
          const addImportantSites = () => {
            if (landmarksPlaced || variantRef.current === "city") return;
            drawSigns(true);
            drawSigns(false,true);
            landmarksPlaced = true;
          };
          const labelLimit = Math.max(mobile ? 4 : 6, Math.floor(width*height / (orbit.radius < 680 ? 41400 : orbit.radius < 1300 ? 73000 : 107000)));
          for (const { marker, rawX, rawY } of projected) {
            const isHome = marker.kind === "home";
            const active = isActive(marker);
            if (rank(marker) >= 0) addImportantSites();
            if (marker.kind==="stop" && !active && stopCount>=stopLimit) continue;
            const medical = marker.kind === "pharmacy" || marker.kind === "clinic" || marker.kind === "library";
            const pair = marker.gritPair;
            const label = pair ? pair+" · "+marker.label.replace(" 도로 옆 ", " ") : markerCaption(marker);
            const number = marker.kind==="stop" ? platformNumber(marker.lines?.[0],orbit.radius) : undefined;
            if (displayedNames.has(label) && !isHome && !active && !number) continue;
            if (!active && medical && liveCount >= labelLimit) continue;
            const work=marker.service || marker.id.startsWith("pay:") ? undefined : workAt(marker.label,today);
            const activity=work ? {text:work.label,tone:work.planned?"planned":"work"} : marker.activity;
            const inset = marker.service==="yellow" ? 89 : marker.service ? 71 : marker.newsCount ? 79 : activity?.text ? 73 : marker.kind === "stop" ? 65 : marker.label ? 52 : 22;
            const clampX = (x: number) => THREE.MathUtils.clamp(x, inset, Math.max(inset, width - inset));
            // Allow a two-line status to sit just above the animated house.
            // Keep the ground point, the facility model and other labels fixed.
            const dyHome = homeAnchor ? homeAnchor.rawY - (reduced ? 73 : 89) - rawY : 0;
            let choices = activity?.text && Math.abs(rawX-(homeAnchor?.rawX ?? 0)) < 106 &&
              dyHome < 0 && dyHome >= -64 ? offsets.concat([[0,dyHome],[20,dyHome],[-20,dyHome]]) : offsets;
            // A short screen can leave a narrow gap between home and the traffic
            // button. Try the panel edge too, within the usual vertical drift.
            if (marker.newsCount && !previousView && variantRef.current === "home") {
              const edges = homePanels.map(box => [0, box.top - 4 - rawY])
                .filter(([,dy]) => dy < 0 && dy >= -52);
              if (edges.length) choices = choices.concat(edges);
            }
            // Offer a full touch target on each side. Stack near an edge when
            // there is no room for both captions next to the registered points.
            if (pair) {
              const dx = pair==="A" ? -76 : 76;
              choices = [[dx,0],[dx,-32],[dx,32],[0,0],[0,-60],[0,60]];
            }
            const compactBadge = marker.newsCount && !activity?.text && !number && variantRef.current === "home";
            const placement = isHome ? offsets[0] : choices.find(([dx, dy]) => {
              if (marker.service==="yellow" && dy>0) return false;
              const x = clampX(rawX + dx);
              const y = rawY + dy;
              if (stationSpace && (x+inset > stationSpace.width || y+5 > stationSpace.height)) return false;
              if (cameraSpace && marker.id.startsWith("camera:") &&
                (x+58 > cameraSpace.width || y+4 > cameraSpace.height)) return false;
              if (y < top || y > bottom || Math.abs(x - rawX) > (pair ? 77 : 52) || coversHome(x,y-(activity?.text || number ? 43 : compactBadge ? 28 : 29),y)) return false;
              if (variantRef.current === "register" && !previousView && Math.abs(x - width / 2) < 72 && Math.abs(y - height / 2) < 65) return false;
              // A clipped two-line label can leave just a time, without the place name.
              if (obstructed(x,inset,y-(activity?.text || number || marker.kind==="stop" ? 49 : 34),y+3)) return false;
              return !occupied.some(other => {
                // coversHome already reserves the entire jump. Don't reserve a
                // second, taller text label below the house for a 27px badge.
                if (other.home && compactBadge) return false;
                if (activity?.text && other.timeBottom != null) {
                  return Math.abs(other.x-x) < 145 && Math.abs(other.timeBottom-y) < 43;
                }
                return Math.abs(other.x-x) < (activity?.text ? 135 : 137) &&
                  Math.abs(other.y-(y-23)) < (activity?.text ? 49 : 53);
              });
            });
            if (!placement) continue;
            if (medical) liveCount++;
            if (marker.kind==="stop") stopCount++;
            const drawX = isHome ? rawX : clampX(rawX + placement[0]);
            const drawY = rawY + placement[1];
            occupied.push({ x: drawX, y: drawY - 28, timeBottom:activity?.text ? drawY : undefined, home:isHome });
            let button = isHome ? homeButton : markerButtons.get(marker);
            if (!button || button.dataset.work !== (work?.label ?? "") || button.dataset.gritPair !== pair) {
              button = document.createElement("button");
              button.dataset.work=work?.label ?? "";
              button.type = "button";
              button.className = `home-clay-marker ${marker.kind}${marker.open ? " open" : ""}${marker.closingSoon ? " closing-soon" : ""}`;
              if (marker.id.startsWith("camera:")) button.classList.add("camera-label");
              if (marker.id.startsWith("pay:")) button.classList.add("pay-label");
              if (marker.service) button.dataset.service=marker.service;
              button.setAttribute("aria-label", marker.kind==="stop"
                ? [label,...(marker.lines ?? [])].filter(Boolean).join(" · ") : marker.id.startsWith("pay:") ? "오색전 · "+label : label || "우리 집");
              if (pair) {
                button.dataset.gritPair=pair;
                button.style.minHeight="44px";
                button.setAttribute("aria-label",marker.label+" · 등록 지점 "+pair);
              }
              if (marker.kind==="stop") {
                button.dataset.stop=marker.id;
                button.title=[label,...(marker.lines ?? [])].filter(Boolean).join(" · ");
              }
              button.style.zIndex = marker.open || marker.kind === "stop" || marker.kind === "bus" ? "3" : "2";
              if (isHome) {
                const icon = new Image(46, 46);
                icon.alt = "";
                icon.draggable = false;
                icon.src = marker.image;
                button.style.zIndex = "4";
                button.setAttribute("aria-label", "우리집 고정 장소 열기");
                button.append(icon);
                homeButton = button;
                labelHost.append(button);
              }
              if (marker.label || marker.kind === "home") {
                const caption = document.createElement("span");
                caption.textContent = label || "우리집";
                if (marker.kind === "stop") caption.style.maxWidth = "126px";
                button.append(caption);
              }
              if (activity?.text) addTimeLabel(button,marker.label,activity.text,activity.tone);
              if (marker.newsCount) {
                button.classList.add("news-count");
                button.setAttribute("aria-label", [marker.label,activity?.text,"소식 "+marker.newsCount+"건"].filter(Boolean).join(" · "));
                const badge = document.createElement("b");
                badge.className = "news-badge";
                badge.textContent = String(marker.newsCount);
                button.insertBefore(badge,button.querySelector("small"));
              }
              button.addEventListener("click", (event) => {
                event.stopPropagation();
                selectMarker(marker);
              });
              button.dataset.selection = "marker:"+marker.id;
              markerButtons.set(marker, button);
            }
            if (marker.kind==="stop") {
              const description=button.querySelector("span");
              if(description) {
                const name=number?marker.label:label;
                if(description.textContent!==name)description.textContent=name;
              }
              button.classList.toggle("numbered",!!number);
              let code=button.querySelector("small");
              if (number && !code) {
                code=document.createElement("small");
                code.textContent="정류장 "+number;
                button.append(code);
              }
              if (code) code.hidden=!number;
            }
            if (button.classList.contains("selected-place")!==active) {
              button.classList.toggle("selected-place",active);
              if (active) button.setAttribute("aria-current","true");
              else button.removeAttribute("aria-current");
            }
            button.style.left = `${drawX}px`;
            button.style.top = `${drawY}px`;
            if (marker.label && marker.kind !== "home") displayedNames.add(label);
            if (isHome) homeVisible = true;
            else nodes.push(button);
          }
          if (homeButton) homeButton.hidden = !homeVisible;
          if (variantRef.current !== "city") {
            addImportantSites();
            drawSigns();
            setTextLabels(nodes);
            return;
          }
        }
      }
      drawSigns();
      const placeLabel = (el: HTMLElement, rawX: number, rawY: number) => {
        el.style.left = `${THREE.MathUtils.clamp(rawX, padX, Math.max(padX, width - padX))}px`;
        el.style.top = `${THREE.MathUtils.clamp(rawY, minTop, Math.max(minTop, height - 18))}px`;
      };
      if (dongRecords.length && layersRef.current.dong) {
        const projected: Array<{ el: HTMLElement; x: number; y: number; dist: number }> = [];
        for (const dong of dongRecords) {
          const point = new THREE.Vector3(dong.center.x, dong.centerY, dong.center.z).project(camera);
          if (point.z < -1 || point.z > 1) continue;
          const rawX = (point.x * 0.5 + 0.5) * width;
          const rawY = (-point.y * 0.5 + 0.5) * height;
          if (rawX < -40 || rawX > width + 40 || rawY < -40 || rawY > height + 40) continue;
          const el = document.createElement("button");
          el.type = "button";
          el.className = "map-label";
          el.dataset.selection = "dong:"+dong.name;
          el.onclick = () => selectDistrict(dong,dong.center.x,dong.center.z);
          el.dataset.dong = dong.name;
          el.textContent = dong.name;
          placeLabel(el, rawX, rawY);
          projected.push({
            el,
            x: parseFloat(el.style.left),
            y: parseFloat(el.style.top) - 17,
            dist: Math.hypot(rawX - width / 2, rawY - height / 2),
          });
        }
        projected.sort((a, b) => a.dist - b.dist);
        const keptDong: typeof projected = [];
        for (const item of projected) {
          // A district sign is a tap target. Its centre is 70% of the
          // label height above the projected point (translateY -120%).
          if (keptDong.some(other=>Math.abs(other.x-item.x)<79 && Math.abs(other.y-item.y)<31)) continue;
          if (occupied.some(p => Math.abs(p.x - item.x) < 111 && Math.abs(p.y - item.y) < 43)) continue;
          occupied.push(item);
          keptDong.push(item);
          nodes.push(item.el);
        }
      }
      if (gaugePoint && layersRef.current.water) {
        const point = new THREE.Vector3(gaugePoint.x, gaugePoint.y, gaugePoint.z).project(camera);
        if (point.z >= -1 && point.z <= 1) {
          const rawX = (point.x * 0.5 + 0.5) * width;
          const rawY = (-point.y * 0.5 + 0.5) * height;
          if (rawX >= -40 && rawX <= width + 40 && rawY >= -40 && rawY <= height + 40) {
            const el = document.createElement("button");
            el.type = "button";
            el.className = "map-label";
            el.dataset.selection = "gauge:osan-cheon";
            el.onclick = () => { if (gaugeDetail) setDetail(waterDetail(gaugeDetail)); };
            el.dataset.gauge = "osan-cheon";
            el.textContent = gaugeDetail?.stale ? "오산천 수위 · 오래된 값" : "오산천 수위";
            placeLabel(el, rawX, rawY);
            nodes.push(el);
          }
        }
      }
      if (variantRef.current === "city") {
        const life: Array<{ record: MarkerRecord; icon: ClayIcon; x: number; y: number; dist: number; selected: boolean }> = [];
        const addLife = (record: MarkerRecord, icon: ClayIcon) => {
          const point = new THREE.Vector3(drawX(record), drawY(record) + (icon === "school" ? 88 : 40)*sizeOf(record), drawZ(record)).project(camera);
          if (point.z < -1 || point.z > 1) return;
          const x = (point.x * 0.5 + 0.5) * width;
          const y = (-point.y * 0.5 + 0.5) * height;
          if (x < 22 || x > width - 22 || y < minTop + 30 || y > height - 22) return;
          const selected = selectedMark === `${record.props.kind}:${record.props.id}`;
          life.push({ record, icon, x, y, dist: Math.hypot(x - width / 2, y - height / 2), selected });
        };
        if (layersRef.current.buses) {
          for (const record of busRecords) addLife(record, record.props.village === 1 ? "village_bus" : "bus");
        }
        for (const kind of placeLayers) {
          if (groups[kind]?.visible) for (const record of placeRecords[kind]) addLife(record, placeIcons[kind]);
        }
        if (layersRef.current.civic) {
          for (const record of civicRecords) {
            addLife(record, record.props.kind === "school" ? "school" : "community_center");
          }
        }
        life.sort((a, b) => Number(b.selected) - Number(a.selected) || a.dist - b.dist);
        // Give each visible category a chance before one dense cluster fills the map.
        const featured = new Set<ClayIcon>();
        const queue: typeof life = [];
        const remaining: typeof life = [];
        for (const item of life) {
          (featured.has(item.icon) ? remaining : queue).push(item);
          featured.add(item.icon);
        }
        let count = 0;
        const offices: Array<{x:number;y:number}> = [];
        const toolsVisible = container.parentElement?.classList.contains("tools-open");
        // At city scale the calendar, landmarks and dong names often fill
        // every slot before civic labels run. Trade an existing slot for the
        // closest visible office instead of adding an overlapping label.
        const officeSlot = (x:number,y:number) => {
          if (x < 68 || x > width-68 || y < minTop+36 ||
              (mobile && x > width-120 && y < 265) ||
              (!mobile && x < 362 && y < (toolsVisible ? 462 : 96))) return false;
          const replace: number[] = [];
          for (let i=0;i<nodes.length;i++) {
            const node = nodes[i];
            const dx = Math.abs(parseFloat(node.style.left)-x);
            if (dx > 143) continue;
            const sign = node.classList.contains("map-sign");
            const timed = node.classList.contains("time-label");
            const center = parseFloat(node.style.top) - (sign ? 0 : timed ? 22 : 14);
            if (Math.abs(center-(y-15)) > (timed || node.querySelector(".news-badge") ? 52 : 40)) continue;
            if (node.matches(".station,.bus,.village_bus,.stop,.shop,.on,.community_center,[data-gauge],.selected-place")) return false;
            replace.push(i);
          }
          // Don't displace a cluster for one label.
          if (replace.length > 2 || (offices.length && replace.length)) return false;
          for (const index of replace.reverse()) nodes.splice(index,1);
          return true;
        };
        for (const item of queue.concat(remaining)) {
          if (count >= (mobile ? 12 : 24)) break;
          const office = item.icon === "community_center";
          const work=workAt(String(item.record.props.name),today);
          const timed = Boolean(item.record.props.status || work);
          const blocked = occupied.some(p => Math.abs(p.x - item.x) < (timed ? 146 : 125) &&
            Math.abs(p.y - (item.y - (timed ? 21 : 12))) < 54);
          if (office) {
            if (offices.length && blocked) continue;
            const offset = [0,-28,-44].find(dy=>officeSlot(item.x,item.y+dy));
            if (offset == null) continue;
            item.y += offset;
            offices.push(item);
          } else if (!item.selected && (blocked || offices.some(p =>
            Math.abs(p.x - item.x) < 143 && Math.abs(p.y - item.y) < 54))) continue;
          const { props } = item.record;
          const el = document.createElement("button");
          el.type = "button";
          const bus = props.kind === "bus";
          const civic = item.icon === "school" || item.icon === "community_center";
          const statusClass = bus || civic ? "" : props.tone === "soon" ? " closing-soon" : props.tone === "open" ? " open-now" : "";
          el.className = `map-life ${item.icon}${statusClass}${item.selected ? " on" : ""}`;
          el.style.left = `${item.x}px`;
          el.style.top = `${item.y}px`;
          const name = bus ? `${props.route_no} ${props.village === 1 ? "마을버스" : "버스"}` : String(props.name);
          if (displayedNames.has(name)) continue;
          if (work) addTimeLabel(el,name,work.label,work.planned?"planned":"work");
          else if (props.status) addTimeLabel(el,name,String(props.status),String(props.tone));
          else {
            el.setAttribute("aria-label", name);
            const caption = document.createElement("span");
            if (office) {
              caption.style.maxWidth = "126px";
              caption.style.padding = "7px 6px";
            }
            caption.textContent = bus ? `${props.village === 1 ? "마을 " : ""}${props.route_no}` : name;
            el.append(caption);
          }
          el.dataset.selection = `live:${props.kind}:${props.id}`;
          el.onclick = () => showLiveDetail(item.record);
          occupied.push({x:item.x, y:item.y-(timed ? 21 : 12)});
          nodes.push(el);
          count++;
        }
      }
      // Control panels can expand over either side or the bottom of /map.
      // Read their actual size once per layout, before inserting the labels.
      // Omit obstructed buttons from the DOM and tab order together; never
      // move a station to another neighbourhood to avoid a panel.
      const origin = container.getBoundingClientRect();
      const controls = Array.from(container.parentElement?.children ?? [])
        .filter(el=>el!==container && el!==labelHost && !el.classList.contains("map-status"))
        .map(el=>el.getBoundingClientRect()).filter(r=>r.width && r.height);
      const visible = nodes.filter(node=>{
        const sign = node.classList.contains("map-sign");
        const timed = node.classList.contains("time-label");
        const x = origin.left + parseFloat(node.style.left);
        const y = origin.top + parseFloat(node.style.top);
        const upper = y - (sign ? 24 : timed || node.matches(".stop") ? 44 : 35);
        const lower = y + (sign ? 24 : 3);
        return !controls.some(r=>x+81 > r.left && x-81 < r.right && upper < r.bottom && lower > r.top);
      });
      setTextLabels(visible,controls);
    };

    const syncLifeScale = () => {
      if (!groups.buses) return;
      const scale = lifeScale();
      const key = `${scale.bus.toFixed(3)}:${layersRef.current.roads}`;
      if (key === lastLifeScale) return;
      lastLifeScale = key;
      groundBuses(busRecords,scale.bus,mobile,layersRef.current.roads ? surface : undefined);
      const buses = groups.buses;
      const city = busRecords.filter((record) => record.props.village !== 1);
      const village = busRecords.filter((record) => record.props.village === 1);
      const cityMesh = buses.children[0] as THREE.InstancedMesh | undefined;
      const villageMesh = buses.children[1] as THREE.InstancedMesh | undefined;
      if (cityMesh) writeInstances(cityMesh, city, scale.bus);
      if (villageMesh) writeInstances(villageMesh, village, scale.bus);
      placeLayers.forEach((kind) => {
        const group = groups[kind];
        if (!group) return;
        const open = placeRecords[kind].filter((record) => record.props.closing !== 1);
        const closing = placeRecords[kind].filter((record) => record.props.closing === 1);
        const openMesh = group.children[0] as THREE.InstancedMesh | undefined;
        const closingMesh = group.children[1] as THREE.InstancedMesh | undefined;
        if (openMesh) writeInstances(openMesh, open, scale.place);
        if (closingMesh) writeInstances(closingMesh, closing, scale.place);
      });
    };

    const render = (settled:boolean) => {
      updateLight();
      placeCamera();
      const near = inNeighborhood();
      syncExtras(near);
      if (martSpace && scenery) fitMartCamera(camera, orbit, martSpace, scenery.martBounds, placeCamera);
      syncStreetPads();
      const stops=extras.get("stop");
      if (stops?.visible) {
        const data=stops.userData;
        data.updateStops(camera,orbit.radius>2200,data.records,data.platforms);
      }
      scenery?.syncSiteView(camera);
      if (layersRef.current.landuse) scenery?.syncGroves(camera,container.clientHeight,orbit.radius);
      syncLifeScale();
      if (homeFocusRef.current && projector && focusRef.current && variantRef.current === "home") {
        const point = projector.xz(focusRef.current.lon, focusRef.current.lat);
        // Don't flicker between the brief and the map when dragging near the boundary.
        const centered = near && Math.hypot(point.x - target.x, point.z - target.z) <
          Math.min(195, orbit.radius * (previouslyNear ? .21 : .15));
        if (previouslyNear !== centered) homeFocusRef.current(centered);
        previouslyNear = centered;
      }
      const active = activeRef.current && facilityById.get(activeRef.current);
      const point = active && focusProjection.set(drawX(active), drawY(active) + 16, drawZ(active)).project(camera);
      const focusY = point && Math.abs(point.z) <= 1 && Math.abs(point.x) <= 1 ? (1 - point.y) / 2 :
        previousView ? (1 - focusProjection.copy(target).project(camera).y) / 2 : null;
      lens.render({radius: orbit.radius, moving: navigationTimer !== 0, settled, focusY, sky:weatherRef.current});
      drawLabels();
    };

    let frame = 0;
    let presentFrames = 0;
    let contextLost = false;
    let waitingForPaint = true;
    const requestPresent = (frames = 1) => {
      if (!sceneReady) return;
      presentFrames = Math.max(presentFrames, frames);
      if (!frame && !disposed && !contextLost && !document.hidden) frame = requestAnimationFrame(loop);
    };
    function loop() {
      frame = 0;
      if (disposed || contextLost || document.hidden) return;
      // Recompute once beyond the interpolation deadline to hit the exact
      // destination before caching. No per-frame copies while a bus moves.
      if (busAnimUntil) {
        busAnimUntil = 0;
        drawLive(true);
      }
      presentFrames = Math.max(0, presentFrames - 1);
      render(!presentFrames && !busAnimUntil);
      if (waitingForPaint && !renderer.getContext().isContextLost()) {
        waitingForPaint=false;
        setFailed(false);
        setStatus("");
      }
      if (presentFrames || busAnimUntil) requestPresent();
    }

    let lastWidth = 0;
    let lastHeight = 0;
    const resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      const ratio=pixelRatio(width,height);
      if (contextLost || (width === lastWidth && height === lastHeight && ratio === renderer.getPixelRatio())) return;
      lastWidth = width;
      lastHeight = height;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setDrawingBufferSize(width, height, ratio);
      lens?.setSize();
      requestPresent();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    const onViewport = () => resize();
    window.visualViewport?.addEventListener("resize", onViewport);
    window.visualViewport?.addEventListener("scroll", onViewport);
    const onVisible = () => {
      if (document.visibilityState === "visible") requestPresent(3);
      else { lens.pause(); resetPost(); }
    };
    motion.addEventListener("change", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    const onContextLost = (event: Event) => {
      contextLost = true;
      waitingForPaint = true;
      setFailed(true);
      setStatus("지도 화면이 끊겼어요.");
      cancelAnimationFrame(frame);
      frame = 0;
      // Release the old context's targets before Three allocates new GL
      // handles. A resize during suspension must not delete stale textures.
      lens.dispose();
      event.preventDefault();
    };
    const onContextRestored = () => {
      lens = makeLens();
      contextLost = false;
      resize();
      requestPresent(4);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const setPointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const showBuilding = (record: BuildingRecord) => {
      const facts = buildingFacts(record);
      const use = record.rg_use || labelOf(BUILDING_CLASSES, record.c, "건물");
      const location = [record.d, use].filter(Boolean).join(" · ");
      setDetail({
        title: record.n || location, layer:"buildings",
        lines: [
          record.n && location !== record.n ? location : "",
          facts.floors,
          facts.height,
          record.rg_year != null ? record.rg_year + "년 사용 승인" : "",
          Number.isFinite(record.e) ? "지면 해발 고도 " + record.e + "m" : "",
        ].filter(Boolean),
        tag: facts.tag,
      });
    };

    const showLiveDetail = ({ props }: MarkerRecord) => {
      if (props.kind==="bus" && variantRef.current==="home") {
        // A home bus belongs to the selected platform's feed. The route
        // selector and the separate city map inspector are hidden here.
        const vehicle = selectedVehicle(pendingLive?.buses ?? [], {id:String(props.id),route_id:String(props.route_id)});
        if (vehicle) onMarkerRef.current?.({
          id:"vehicle:"+vehicle.id,kind:"bus",vehicle,
          label:vehicle.route_no,lat:vehicle.lat,lon:vehicle.lon,image:"",
        });
        return;
      }
      if (variantRef.current!=="city") {
        const id=props.kind==="school" || props.kind==="community_center"
          ? `civic:${props.kind}:${props.name}` : props.id;
        // Use the same resolved record for a label and its 3D instance.
        const kind=placeIcons[props.kind as PlaceLayer];
        const matches=(m:HomeMarker)=>m.id===id && (!kind || m.kind===kind);
        const marker=markersRef.current.find(matches) ?? liveLabels.find(matches);
        if (marker) selectMarker(marker);
        return;
      }
      selectedMark = `${props.kind}:${props.id}`;
      if (props.kind === "school" || props.kind === "community_center") {
        setDetail({
          title: String(props.name),
          lines: [String(props.addr), String(props.note || "")].filter(Boolean),
          tag: props.kind === "school" ? "학교" : "주민센터",
          share:String(props.name).split(" · ").map(name=>({
            kind:props.kind==="school"?"school":"office",id:name,name,address:String(props.addr),lat:Number(props.lat),lon:Number(props.lon),
            ...civicShare(name,props.kind==="school"),
          })),
          layer:"civic",
          href:officialMapUrl(municipalEntries(String(props.name)).main?.homepage),
        });
      } else if (props.kind === "bus") {
        setDetail({
          layer:"buses", vehicleRoute:props.route_id ? String(props.route_id) : undefined,
          title: `${props.route_no}${props.village === 1 ? " 마을버스" : ""}`,
          vehicleId:String(props.id),
          lines:vehicleLines(selectedVehicle(pendingLive?.buses ?? [], {id:String(props.id),route_id:String(props.route_id)})),
        });
      } else {
        const kind=placeIcons[props.kind as PlaceLayer];
        const current=pendingLive?.places.find(item=>item.id===props.id && item.kind===kind);
        if (current) setDetail(livePlaceDetail(current));
        else if (pendingLive?.places.some(item=>item.kind===kind)) setDetail(null);
        else setDetail({
          title: String(props.name ?? "시설"),
          lines: [String(props.category ?? ""), String(props.addr ?? "")].filter(Boolean),
        });
      }
    };

    const selectDistrict = (dong:DongRecord, x:number, z:number) => {
      if (!projector || !terrainGrid) return;
      selectedMark = "";
      const [lon,lat] = projector.lonLat(x,z);
      setDetail({
        layer: "dong", title: dong.name,
        lines: [
          `인구: ${dong.population.toLocaleString("ko-KR")}명 (2026-11)`,
          `세대: ${dong.households.toLocaleString("ko-KR")}세대`,
          `면적: ${dong.area} km²`,
          `지반고: ${sampleTerrain(terrainGrid, lon, lat)?.toFixed(1) ?? "—"} m`,
        ],
        href: `/dong/${encodeURIComponent(dong.name)}`,
      });
    };

    const pick = (event: PointerEvent) => {
      selectedMark = "";
      setPointer(event);
      raycaster.setFromCamera(pointer, camera);
      const visible = (keyName: LayerKey) => layersRef.current[keyName] && groups[keyName]?.visible;

      // The stock buildings and cutaway fragments must participate in the
      // same depth sort as the models. Never fall through a visible roof.
      const targets: THREE.Object3D[] = [];
      const remainder = buildings?.userData.remainder as THREE.Mesh | undefined;
      if (visible("buildings") && buildings) {
        targets.push(buildings);
        if (remainder) targets.push(remainder);
      }
      if (layersRef.current.buses && routeLine?.visible) {
        for (const child of routeLine.children) if (child.userData.routeStops) targets.push(child);
      }
      if (layersRef.current.water && gaugeMesh && gaugeDetail) targets.push(gaugeMesh);
      if (scenery) for (const mesh of scenery.models) {
        if (mesh === scenery.libraryMesh ? layersRef.current.libraries : visible("buildings")) targets.push(mesh);
      }
      if (localLayer && onMarkerRef.current) targets.push(...localLayer.children);
      if (streetPads?.visible && onMarkerRef.current) targets.push(...streetPads.children);
      if (onMarkerRef.current) for (const [kind,mesh] of extras) {
        if (kind==="stop" || variantRef.current!=="city") targets.push(mesh);
      }
      for (const kind of ["civic", "buses", ...placeLayers] as const) {
        if (visible(kind)) targets.push(...groups[kind]!.children);
      }
      for (const kind of ["stores", "facilities", "accidents"] as const) {
        if (visible(kind)) targets.push(groups[kind]!);
      }
      const enabled = targets.filter(mesh => mesh.visible);
      const hits = raycaster.intersectObjects(enabled, false);
      for (const hit of hits) {
        const { object, instanceId } = hit;
        if ((object === buildings || object === remainder) && hit.faceIndex != null) {
          const record = buildingRecords[(object.userData.buildingPick ?? buildingPick)[hit.faceIndex]];
          if (record) showBuilding(record);
          return;
        }
        if (instanceId != null && object.userData.routeStops?.[instanceId]) {
          const stop = object.userData.routeStops[instanceId] as RouteStop;
          const station = stop.gbis_station_id?.replace(/^GGB/,"");
          const platform = station && extras.get("stop")?.userData.platforms?.find((m:HomeMarker)=>
            m.id==="stop:"+station || m.id==="stop:GGB"+station);
          if (platform && onMarkerRef.current) { onMarkerRef.current(platform); return; }
          setDetail({
            title: stop.name, tag:"정류장", layer:"buses", vehicleRoute:object.userData.routeId,
            lines:[object.userData.routeNo + "번 경유"],
          });
          return;
        }
        if (object === gaugeMesh && gaugeDetail) {
          setDetail(waterDetail(gaugeDetail));
          return;
        }
        const id = object.userData.siteId ?? (instanceId != null && object.userData.siteIds?.[instanceId]);
        if (id) { selectSite(id); return; }
        if (instanceId == null) continue;
        const marker = object.userData.markers?.[instanceId];
        if (marker) { selectMarker(marker); return; }
        if (object.parent === groups.civic) {
          const record = object.userData.records?.[instanceId];
          if (record) { showLiveDetail(record); return; }
        }
        for (const kind of ["buses", ...placeLayers] as const) {
          const group = groups[kind];
          if (!group || object.parent !== group) continue;
          // Child 0 holds city buses / regular places, child 1 the rest.
          const offset = object === group.children[1] ? (group.children[0] as THREE.InstancedMesh).count : 0;
          const record = (kind === "buses" ? busRecords : placeRecords[kind])[offset + instanceId];
          if (record) { showLiveDetail(record); return; }
        }
        if (object === groups.stores && storeRecords[instanceId]) {
          const {props,x,z} = storeRecords[instanceId];
          const sameShop = markersRef.current.find(marker => {
            if (!projector || marker.kind !== "shop" || marker.label !== props.n) return false;
            const point = projector.xz(marker.lon,marker.lat);
            return point.x === x && point.z === z;
          });
          if (sameShop) {
            selectMarker(sameShop);
            return;
          }
          setDetail({
            layer:"stores",
            title: String(props.n ?? "상호 없음"),
            lines: [`업종: ${props.c ?? "정보 없음"}`, `행정동: ${props.d ?? "정보 없음"}`],
          });
          return;
        }
        if (object === groups.facilities && facilityRecords[instanceId]) {
          const props = facilityRecords[instanceId].props;
          const date = facilityDate(String(props.reference_date ?? ""));
          const locationDate = facilityDate(String(props.point_reference ?? ""));
          const representative = props.prec === "address_point";
          const unnamed = props.t === "kindergarten" && props.n === "kindergarten";
          setDetail({
            title: unnamed ? "유치원·어린이집" : String(props.n), layer:"facilities",
            lines: [
              ...(!unnamed ? [labelOf(FACILITY_TYPES, String(props.t ?? ""))] : []),
              ...(date ? [`시설 자료 · ${date}`] : []),
              ...(props.hd ? [`${props.boundary_dong ? "주소 기준 행정동" : "행정동"} · ${props.hd}`] : []),
              ...(props.addr ? [String(props.addr)] : []),
              ...(locationDate ? [`위치 자료 · ${locationDate}`] : []),
              representative ? "도로명주소의 대표점입니다. 출입구와 다를 수 있어요." :
                labelOf(COORD_PRECISIONS, String(props.prec ?? "")),
            ],
            tag: props.prec === "low_precision_centroid" ? "대략 위치" : props.prec === "interpolated" ? "추정" : undefined,
          });
          return;
        }
        if (object === groups.accidents && accidentRecords[instanceId]) {
          const props = accidentRecords[instanceId].props;
          setDetail({
            title: String(props.location ?? "사고다발지역"), layer:"accidents",
            lines: [
              `연도: ${props.year ?? "—"}`,
              `유형: ${props.type ?? "—"}`,
              `사고: ${props.accidents ?? "—"}건`,
              `행정동: ${props.dong ?? "—"}`,
            ],
            tag: "다발지역",
          });
          return;
        }
      }

      if (mobile) {
        const rect = renderer.domElement.getBoundingClientRect();
        const screenOf = (record: MarkerRecord) => {
          const point = new THREE.Vector3(drawX(record), drawY(record), drawZ(record)).project(camera);
          if (point.z < -1 || point.z > 1) return null;
          return {
            x: (point.x * 0.5 + 0.5) * rect.width,
            y: (-point.y * 0.5 + 0.5) * rect.height,
          };
        };
        let bestBus: MarkerRecord | null = null;
        let bestPlace: MarkerRecord | null = null;
        let bestBusDist = 22;
        let bestPlaceDist = 24;
        const tapX = event.clientX - rect.left;
        const tapY = event.clientY - rect.top;
        if (visible("buses")) {
          for (const record of busRecords) {
            const screen = screenOf(record);
            if (!screen) continue;
            const dist = Math.hypot(tapX - screen.x, tapY - screen.y);
            if (dist < bestBusDist) {
              bestBusDist = dist;
              bestBus = record;
            }
          }
        }
        for (const kind of placeLayers) {
          if (!visible(kind)) continue;
          for (const record of placeRecords[kind]) {
            const screen = screenOf(record);
            if (!screen) continue;
            const dist = Math.hypot(tapX - screen.x, tapY - screen.y);
            if (dist < bestPlaceDist) {
              bestPlaceDist = dist;
              bestPlace = record;
            }
          }
        }
        // A shelter has a hollow centre. For a near miss on touch screens,
        // verify that its solid canopy is actually in front. Registration
        // accepts only an exact hit, leaving the house picker untouched.
        const shelter=extras.get("stop");
        if (shelter?.visible && onMarkerRef.current && variantRef.current!=="register") {
          const rows: MarkerRecord[]=shelter.userData.visibleStops;
          const probe=new THREE.Vector3(), ndc=new THREE.Vector2();
          let index=-1, distance=Math.min(16,bestBusDist,bestPlaceDist);
          for (let i=0;i<rows.length;i++) {
            const r=rows[i], scale=stopRadius*sizeOf(r);
            probe.set(drawX(r)-.18*scale,drawY(r)+1.4*scale,drawZ(r)).project(camera);
            if (Math.abs(probe.z)>1 || Math.abs(probe.x)>1 || Math.abs(probe.y)>1) continue;
            const delta=Math.hypot((probe.x-pointer.x)*rect.width/2,(probe.y-pointer.y)*rect.height/2);
            if (delta<distance) {
              index=i;
              distance=delta;
              ndc.set(probe.x,probe.y);
            }
          }
          if (index>=0) {
            const roof=new THREE.Raycaster();
            roof.setFromCamera(ndc,camera);
            const front=roof.intersectObjects(enabled,false)[0];
            if (front?.object===shelter && front.instanceId===index) {
              onMarkerRef.current(shelter.userData.markers[index]);
              return;
            }
          }
        }
        const placeWins = bestPlace && (!bestBus || bestPlaceDist <= bestBusDist + 2);
        const best = placeWins ? bestPlace : bestBus;
        if (best) {
          // Touch padding can extend beyond a rooftop. Only snap to a model
          // if the centre of that exact instance is itself visible.
          const kind = best.props.kind as PlaceLayer | "bus";
          const group = groups[kind === "bus" ? "buses" : kind];
          let index = (kind === "bus" ? busRecords : placeRecords[kind]).indexOf(best);
          for (const mesh of group?.children ?? []) {
            if (!(mesh instanceof THREE.InstancedMesh)) continue;
            if (index >= mesh.count) { index -= mesh.count; continue; }
            if (index < 0 || !mesh.visible) break;
            const matrix = new THREE.Matrix4();
            mesh.getMatrixAt(index, matrix);
            if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
            const center = mesh.geometry.boundingSphere!.center.clone()
              .applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld).project(camera);
            const probe = new THREE.Raycaster();
            probe.setFromCamera(new THREE.Vector2(center.x, center.y), camera);
            const front = probe.intersectObjects(enabled, false)[0];
            if (front?.object === mesh && front.instanceId === index) {
              showLiveDetail(best);
              return;
            }
            break;
          }
        }
      }
      // Prefer visible structures, vehicles and facilities to a ground sample.
      if (visible("flood") && groups.flood instanceof THREE.Mesh) {
        const mesh = groups.flood;
        const hit = raycaster.intersectObject(mesh,false)[0];
        if (hit?.faceIndex != null) {
          const cell = mesh.userData.cells[mesh.geometry.userData.samples[hit.faceIndex]];
          if (cell) {
            const [lat,lon,level,elevation,hand] = cell;
            setDetail({
              layer:"flood", title:"지형 취약성 추정 · " + (level === 2 ? "높음" : "중간"),
              lines:[
                "해발고도 " + elevation + " m · 하천 대비 상대고도 " + hand + " m",
                "지형 높이이며 실제 물의 깊이를 뜻하지 않습니다.",
                "분석 지점 " + lat.toFixed(5) + ", " + lon.toFixed(5),
              ],
            });
            return;
          }
        }
      }
      if (terrainGrid && projector && groups.terrain) {
        const hit = raycaster.intersectObject(groups.terrain, false)[0];
        if (hit) {
          const dong = dongAt(dongRecords, hit.point.x, hit.point.z);
          if (dong && layersRef.current.dong) {
            selectDistrict(dong,hit.point.x,hit.point.z);
            return;
          }
        }
      }
      setDetail(null);
    };

    const pointers = new Map<number, { x: number; y: number }>();
    const gesture = {
      moved: 0,
      marker: null as HTMLButtonElement | null,
      button: 0,
      pointerType: "mouse",
      mode: "pan" as "pan" | "rotate" | "pinch",
      anchor: null as THREE.Vector3 | null,
      pinch: 0,
      angle: 0,
      startMid: null as { x: number; y: number } | null,
      pinchPan: false,
    };
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -target.y);
    const groundHit = new THREE.Vector3();
    const panLimit = { minX: -7200, maxX: 7200, minZ: -7800, maxZ: 7800 };
    const home = { theta: orbit.theta, phi: orbit.phi, radius: orbit.radius, x: 0, y: target.y, z: 0 };

    const clampTarget = () => {
      target.x = THREE.MathUtils.clamp(target.x, panLimit.minX, panLimit.maxX);
      target.z = THREE.MathUtils.clamp(target.z, panLimit.minZ, panLimit.maxZ);
    };

    const publishCenter = () => {
      if (variantRef.current !== "register" || !projector) return;
      const [lon, lat] = projector.lonLat(target.x, target.z);
      onCenterChangeRef.current?.({ lat, lon });
    };

    const groundAt = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      groundPlane.constant = -target.y;
      return raycaster.ray.intersectPlane(groundPlane, groundHit) ? groundHit.clone() : null;
    };

    const panByGrab = (clientX: number, clientY: number) => {
      placeCamera();
      const now = groundAt(clientX, clientY);
      if (gesture.anchor && now) {
        target.x += gesture.anchor.x - now.x;
        target.z += gesture.anchor.z - now.z;
      }
      clampTarget();
    };

    const midpoint = () => {
      const pts = [...pointers.values()];
      return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    };

    let previousView: {x:number; z:number; radius:number; theta:number; phi:number} | undefined;
    let activeSheet: HTMLElement | null = null;
    let autoFramePreview = false;
    const selectedMart = () => {
      if (!activeRef.current || !layersRef.current.buildings) return;
      const site = siteByName.get(activeRef.current);
      const host = site?.daiso?.hostId;
      const building = host ? sites.find(s=>s.id===host) : site;
      return building?.model === "mart" ? building.name : undefined;
    };
    let martSpace: {name:string; width:number; height:number} | undefined;
    let stationSpace: {width:number; height:number} | undefined;
    let cameraSpace: {width:number; height:number; centerY:number; focal:number} | undefined;
    // A sheet covers the lower map on a phone and the right edge on a desktop.
    // Shift the camera frustum, not the facility or its geographic coordinates.
    let homeOffset={dx:0,dy:0};
    const overlaySelector=".daily-brief,.home-chip,.home-dock,.traffic-controls,.register-bar";
    const fitPreview = () => {
      const width = container.clientWidth, height = container.clientHeight;
      cameraSpace = undefined;
      stationSpace = undefined;
      if (width && height && previousView && activeSheet) {
        const hasPlayer = !!activeSheet.querySelector(".camera-panel");
        const station = activeSheet.classList.contains("station-panel");
        const right = hasPlayer || station ? activeSheet.offsetLeft > 0 : width >= 820;
        const dx = !right ? 0 : (hasPlayer || station ? width-activeSheet.offsetLeft :
          Math.min(activeSheet.offsetWidth + 14, width * .47)) / 2;
        const visibleHeight = right ? height : Math.max(1,height-activeSheet.offsetHeight);
        const mart = selectedMart();
        martSpace = mart && (autoFramePreview || martSpace) && visibleHeight>82 ?
          {name:mart, width:width-2*dx, height:visibleHeight} : undefined;
        const dy = right ? 0 : station ? activeSheet.offsetHeight / 2 - Math.min(16,visibleHeight * .08) :
          Math.min(activeSheet.offsetHeight, height * .66) / 2 - 23;
        if (station) {
          stationSpace = {width:width-2*dx, height:visibleHeight};
          // Tall timetables can leave less than a fifth of the map visible.
          // Fit the station roof and platform into that strip, including on rotation.
          if (autoFramePreview) orbit.radius = Math.max(mobile ? 595 : 730, 158 * height / visibleHeight);
        }
        camera.setViewOffset(width, height, dx, dy, width, height);
        if (hasPlayer) {
          cameraSpace = {
            width: width-2*dx,
            height: right ? height : height-activeSheet.offsetHeight,
            centerY: height/2-dy,
            focal: height/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))),
          };
          // On rotation, refit this selection to the new visible region.
          // Preserve a view the visitor has already panned or zoomed.
          const map = projector;
          const selected = autoFramePreview && activeRef.current?.startsWith("camera:") && markersRef.current.find(m=>m.id===activeRef.current);
          if (map && selected) {
            const location = map.xz(selected.lon,selected.lat);
            const others = markersRef.current.filter(m=>m.id.startsWith("camera:") && m.id!==selected.id)
              .map(m=>map.xz(m.lon,m.lat));
            const initial = {...orbit, radius:mobile ? 595 : 730};
            const pair = trafficCameraView(location,others,initial,cameraSpace);
            target.x = pair?.x ?? location.x;
            target.z = pair?.z ?? location.z;
            orbit.radius = pair?.radius ?? initial.radius;
            clampTarget();
          }
        }
      } else if (variantRef.current!=="city" && width && height && !previousView) {
        const host=container.closest(".map-page");
        const brief=host?.querySelector<HTMLElement>(".daily-brief");
        // Retain the projection when a drag hides the brief. Changing it
        // mid-gesture would move the point under the pointer.
        if(host) {
          const origin=container.getBoundingClientRect();
          const controls=host.querySelectorAll(overlaySelector);
          homePanels=Array.from(controls,el=>el.getBoundingClientRect()).filter(r=>r.width && r.height)
            .map(r=>({left:r.left-origin.left,right:r.right-origin.left,top:r.top-origin.top,bottom:r.bottom-origin.top}));
          // Keep the registration crosshair on the exact centre of the map.
          if(variantRef.current==="register") homeOffset={dx:0,dy:0};
          else if(brief?.offsetHeight) homeOffset=homeViewOffset(width,height,homePanels);
        }
        const {dx,dy}=homeOffset;
        if(dx || dy) camera.setViewOffset(width,height,dx,dy,width,height);
        else if(camera.view?.enabled) camera.clearViewOffset();
      } else if (camera.view?.enabled) camera.clearViewOffset();
      requestPresent();
    };
    const previewObserver = new ResizeObserver(fitPreview);
    const observePreview = (open:boolean) => {
      previewObserver.disconnect();
      activeSheet = open ? container.closest(".map-page")?.querySelector<HTMLElement>(".site-panel, .detail-sheet") ?? null : null;
      if (activeSheet) {
        previewObserver.observe(container);
        previewObserver.observe(activeSheet);
      } else if (variantRef.current!=="city") {
        previewObserver.observe(container);
        container.closest(".map-page")?.querySelectorAll(overlaySelector)
          .forEach(el=>previewObserver.observe(el));
      }
      fitPreview();
    };
    const resetView = () => {
      previousView = undefined;
      observePreview(false);
      orbit.theta = home.theta;
      orbit.phi = home.phi;
      orbit.radius = home.radius;
      target.set(home.x, home.y, home.z);
      if (variantRef.current === "city") clearBusSelection(true);
      requestPresent(1);
    };

    const onPointerDown = (event: PointerEvent) => {
      // Capture on the persistent canvas, even when the label under the pointer is redrawn.
      const marker = event.target instanceof Element ? event.target.closest("button") : null;
      if (marker) event.preventDefault();
      renderer.domElement.focus({ preventScroll: true });
      try {
        renderer.domElement.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or already-released pointers cannot be captured.
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        gesture.moved = 0;
        gesture.marker = marker;
        placeCamera();
        gesture.button = event.button;
        gesture.pointerType = event.pointerType || "mouse";
        const rotate = event.button === 2 || event.shiftKey;
        gesture.mode = rotate ? "rotate" : "pan";
        gesture.anchor = rotate ? null : groundAt(event.clientX, event.clientY);
        renderer.domElement.style.cursor = "grabbing";
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        gesture.mode = "pinch";
        gesture.marker = null;
        gesture.moved = Infinity;
        gesture.pinch = Math.hypot(a.x - b.x, a.y - b.y);
        gesture.angle = Math.atan2(b.y - a.y, b.x - a.x);
        const mid = midpoint();
        gesture.anchor = groundAt(mid.x, mid.y);
        gesture.startMid = mid;
        gesture.pinchPan = false;
        renderer.domElement.style.cursor = "grabbing";
      }
    };
    // Capturing a pointer does not mean the camera is still moving. Let
    // rain and snow resume if a finger rests in the middle of a gesture.
    const markMoving = () => {
      autoFramePreview = false;
      window.clearTimeout(navigationTimer);
      navigationTimer = window.setTimeout(() => { navigationTimer = 0; requestPresent(); }, 130);
    };
    const tapSlop = () => gesture.pointerType==="mouse" ? 6 : 16;
    const onPointerMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      const prev = pointers.get(event.pointerId)!;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      if (!dx && !dy) return;
      gesture.moved += Math.hypot(dx, dy);
      // A slight wobble while tapping a name must not shift the home draft.
      if (gesture.marker && gesture.moved<tapSlop()) return;
      markMoving();
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (gesture.pinch > 0 && dist > 0) {
          orbit.radius = THREE.MathUtils.clamp(orbit.radius * (gesture.pinch / dist), 180, 16000);
        }
        let twist = angle - gesture.angle;
        if (twist > Math.PI) twist -= Math.PI * 2;
        if (twist < -Math.PI) twist += Math.PI * 2;
        orbit.theta -= twist;
        gesture.pinch = dist;
        gesture.angle = angle;
        const mid = midpoint();
        if (!gesture.startMid) gesture.startMid = mid;
        if (!gesture.anchor) gesture.anchor = groundAt(mid.x, mid.y);
        if (Math.hypot(mid.x - gesture.startMid.x, mid.y - gesture.startMid.y) > 14) gesture.pinchPan = true;
        if (gesture.pinchPan) {
          martSpace = undefined;
          panByGrab(mid.x, mid.y);
        } else if (!martSpace && gesture.anchor && gesture.startMid) {
          placeCamera();
          const now = groundAt(gesture.startMid.x, gesture.startMid.y);
          if (now) {
            const dx = gesture.anchor.x - now.x;
            const dz = gesture.anchor.z - now.z;
            if (Math.hypot(dx, dz) < orbit.radius * 0.28) {
              target.x += dx;
              target.z += dz;
              clampTarget();
            }
          }
        }
        requestPresent(1);
        return;
      }
      if (gesture.mode === "rotate") {
        orbit.theta -= dx * 0.005;
        orbit.phi = THREE.MathUtils.clamp(orbit.phi + dy * 0.004, 0.28, 1.25);
      } else {
        martSpace = undefined;
        if (gesture.anchor) panByGrab(event.clientX, event.clientY);
        else {
          target.x -= dx * orbit.radius * 0.0012;
          target.z -= dy * orbit.radius * 0.0012;
          clampTarget();
        }
      }
      requestPresent(1);
    };
    let lastTapAt = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    const zoomToward = (clientX: number, clientY: number, factor: number) => {
      placeCamera();
      const before = groundAt(clientX, clientY);
      orbit.radius = THREE.MathUtils.clamp(orbit.radius * factor, 180, 16000);
      placeCamera();
      const after = groundAt(clientX, clientY);
      if (!martSpace && before && after) {
        target.x += before.x - after.x;
        target.z += before.z - after.z;
        clampTarget();
      }
      requestPresent(1);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size === 1) {
        const remaining = [...pointers.values()][0];
        gesture.mode = "pan";
        gesture.anchor = groundAt(remaining.x, remaining.y);
        return;
      }
      if (pointers.size === 0) {
        window.clearTimeout(navigationTimer);
        navigationTimer = 0;
        requestPresent();
        renderer.domElement.style.cursor = "grab";
        const marker = gesture.marker;
        gesture.marker = null;
        const tap = event.type === "pointerup" && gesture.moved < tapSlop() && gesture.button === 0 && gesture.mode !== "rotate";
        if (tap && marker) {
          marker.click();
          lastTapAt = 0;
        } else if (tap) {
          const now = performance.now();
          const doubled = mobile && now - lastTapAt < 280 && Math.hypot(event.clientX - lastTapX, event.clientY - lastTapY) < 28;
          if (doubled) {
            setDetail(null);
            zoomToward(event.clientX, event.clientY, 0.72);
            lastTapAt = 0;
          } else {
            pick(event);
            lastTapAt = now;
            lastTapX = event.clientX;
            lastTapY = event.clientY;
          }
        }
        gesture.anchor = null;
        if (!tap || !marker) publishCenter();
      }
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      markMoving();
      orbit.radius = THREE.MathUtils.clamp(orbit.radius * (event.deltaY > 0 ? 1.08 : 0.92), 180, 16000);
      requestPresent(1);
    };
    const onContext = (event: Event) => event.preventDefault();
    const onKey = (event: KeyboardEvent) => {
      if (!projector) return;
      handleMapKey(event, target, orbit, resetView, () => {
        martSpace = undefined;
        markMoving();
        clampTarget();
        publishCenter();
        requestPresent(1);
      });
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("lostpointercapture", onPointerUp);
    labelHost.addEventListener("pointerdown", onPointerDown);
    labelHost.addEventListener("wheel", onWheel, { passive: false });
    labelHost.addEventListener("contextmenu", onContext);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("contextmenu", onContext);
    renderer.domElement.addEventListener("keydown", onKey);

    const ensureStores = async () => {
      if (storesRequested || !terrainGrid || !projector) return;
      storesRequested = true;
      const stores = await loadJson<{ rows: Array<[string, string, number, number, string]> }>("stores.json");
      if (disposed || !terrainGrid || !projector) return;
      storeRecords = markersFromPoints(
        stores.rows.map((row) => ({
          lon: row[3],
          lat: row[2],
          props: { n: row[0], c: row[1], d: row[4] },
        })),
        terrainGrid,
        projector,
        8,
      );
      const mesh = markerMesh(storeRecords, 0x3f8f78, mobile ? 7 : 6, mobile);
      mesh.visible = layersRef.current.stores;
      groups.stores = mesh;
      root.add(mesh);
      requestPresent(1);
    };

    const pendingLayers = new Set<LayerKey>();
    const loadOptional = async (key: "facilities" | "accidents" | "flood") => {
      const terrain = terrainGrid;
      const projection = projector;
      if (!terrain || !projection || groups[key] || pendingLayers.has(key)) return;
      pendingLayers.add(key);
      try {
        if (key === "facilities") {
          const facilities = await loadJson<FeatureCollection>("facilities.geojson");
          if (disposed) return;
          facilityRecords = markersFromPoints(
            facilities.features.flatMap((feature) => {
              if (feature.geometry.type !== "Point") return [];
              const [lon, lat] = feature.geometry.coordinates;
              const props = feature.properties ?? {};
              // Schools and open medical sites already have dedicated clay layers.
              if (["school_official", "hospital_clinic", "pharmacy"].includes(props.t)) return [];
              return [{
                lon,
                lat,
                props: {
                  n: String(props.n ?? ""),
                  t: String(props.t ?? ""),
                  sid: String(props.sid ?? "").replace(/^GGB/,""),
                  reference_date: String(props.reference_date ?? ""),
                  point_reference: String(props.point_reference ?? ""),
                  boundary_dong: String(props.boundary_dong ?? ""),
                  hd: String(props.hd ?? ""),
                  addr: String(props.addr ?? ""),
                  prec: String(props.prec ?? ""),
                },
              }];
            }),
            terrain,
            projection,
            10,
          );
          const facilityMesh = markerMesh(facilityRecords, 0xc4654a, mobile ? 9 : 8, mobile);
          facilityMesh.userData.allFacilities = facilityRecords;
          syncFacilityStops(facilityMesh);
          facilityMesh.visible = false;
          root.add(facilityMesh);
          groups.facilities = facilityMesh;
        } else if (key === "accidents") {
          const accidents = await loadJson<{ traffic_accidents: { hotspots: { rows: Array<Record<string, string | number>> } } }>("city_stats.json");
          if (disposed) return;
          accidentRecords = markersFromPoints(
            accidents.traffic_accidents.hotspots.rows
              .filter((row) => typeof row.lat === "number" && typeof row.lon === "number")
              .map((row) => ({ lon: Number(row.lon), lat: Number(row.lat), props: row })),
            terrain,
            projection,
            12,
          );
          const accidentMesh = markerMesh(accidentRecords, 0x8d3a32, mobile ? 12 : 11, mobile);
          accidentMesh.visible = false;
          root.add(accidentMesh);
          groups.accidents = accidentMesh;
        } else {
          const flood = await loadJson<FloodData>("scenario_flood.json");
          if (disposed) return;
          const cells = flood.cells_lat_lon_lvl_elev_hand;
          if (flood.is_official_flood_map !== false || !observation(flood.generated_at) ||
              !flood.method?.criteria_high || !flood.method.criteria_medium || !Array.isArray(flood.by_dong) ||
              !Array.isArray(cells) || !cells.length || cells.some(row => !Array.isArray(row) ||
                row.length !== 5 || !row.every(Number.isFinite) || ![1,2].includes(row[2]))) {
            throw new Error("침수 취약 지형 자료의 분석 기준을 확인할 수 없습니다.");
          }
          const floodMesh = new THREE.Mesh(
            buildFlood(cells, terrain, projection),
            new THREE.MeshBasicMaterial({
              vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .86, depthWrite: false,
            }),
          );
          floodMesh.userData.cells = cells;
          setFloodData(flood);
          floodMesh.visible = false;
          root.add(floodMesh);
          groups.flood = floodMesh;
        }
        applyLayers(layersRef.current);
      } catch {
        if (!disposed && layersRef.current[key]) {
          setLayers((current) => ({ ...current, [key]: false }));
          const name = LAYER_LABELS.find(([id]) => id === key)?.[1] ?? "지도";
          setDetail({ title: name + " 자료를 열 수 없어요", retryLayer: key,
            lines: ["다른 지도 정보는 계속 이용할 수 있어요."] });
        }
      } finally {
        pendingLayers.delete(key);
      }
    };

    const ensureLayers = (next: Record<LayerKey, boolean>) => {
      if (next.stores) void ensureStores();
      if (next.facilities) void loadOptional("facilities");
      if (next.accidents) void loadOptional("accidents");
      if (next.flood) void loadOptional("flood");
    };

    apiRef.current = {
      setLayers: (next) => {
        applyLayers(next);
        ensureLayers(next);
      },
      loadStores: () => void ensureStores(),
      reset: resetView,
      preview: point => {
        if (!projector) return;
        if (point) {
          previousView ??= {x:target.x, z:target.z, ...orbit};
          const at = projector.xz(point.lon,point.lat);
          target.x = at.x;
          target.z = at.z;
          orbit.radius = point.serviceRadius ?? (mobile ? 595 : 730);
          orbit.phi = Math.min(point.service==="yellow" ? .39 : .74, previousView.phi);
          clampTarget();
        } else if (previousView) {
          target.x = previousView.x;
          target.z = previousView.z;
          orbit.radius = previousView.radius;
          orbit.phi = previousView.phi;
          orbit.theta = previousView.theta;
          previousView = undefined;
        }
        // A drag or the Home key behind an independent sheet can change
        // the camera without committing a new draft. Restore the draft
        // exactly before enabling input, including after a sheet resize.
        const draft=focusRef.current;
        if (!point && draft && variantRef.current==="register" && onCenterChangeRef.current) {
          const at=projector.xz(draft.lon,draft.lat);
          target.x=at.x;
          target.z=at.z;
        }
        martSpace = undefined;
        autoFramePreview = !!point;
        observePreview(Boolean(point));
        requestPresent(2);
      },
      setLive: (payload) => {
        if (pendingLive?.buses !== payload.buses && busMotion.size) {
          const ids = new Set(payload.buses.map(bus=>bus.id));
          for (const id of busMotion.keys()) if (!ids.has(id)) busMotion.delete(id);
        }
        pendingLive = payload;
        drawLive();
      },
      setGauge: (payload) => {
        pendingGauge = payload;
        if (!payload) {
          if (gaugeMesh) {
            disposeMapMeshes(gaugeMesh);
            gaugeMesh = null;
          }
          gaugePoint = null;
          if (gaugeDetail) setDetail(current => current?.title === "오산천 수위"
            ? {title:current.title, layer:"water", lines:[GAUGE_NAME, "최근 수위를 지도에서 확인할 수 없어요."]} : current);
          gaugeDetail = null;
          requestPresent(1);
          return;
        }
        placeGauge();
      },
      focusRoute: (routeId) => showRoute(routeId),
      zoomBy: (factor) => {
        orbit.radius = THREE.MathUtils.clamp(orbit.radius * factor, 180, 16000);
        requestPresent(2);
      },
      lookAt: (lat, lon, selected) => {
        if (!projector) return;
        const point = projector.xz(lon, lat);
        // A new address or GPS fix can be only metres from the last
        // selection. Always centre it, even if the user zoomed far out.
        const threshold=variantRef.current==="register" ? 0.001 : 8;
        if (!selected && Math.hypot(point.x - target.x, point.z - target.z) < threshold) return;
        if (selected) orbit.radius=home.radius=mobile ? 545 : 760;
        target.x = point.x;
        target.z = point.z;
        home.x = point.x;
        home.z = point.z;
        clampTarget();
        requestPresent(3);
      },
      redraw: () => {
        if (!pendingLive?.places.length && (fallbackModel.current.length || drawnPlaces?.length)) {
          pendingLive ??= {places:[],buses:[]};
          drawLive();
        }
        resize();
        requestPresent();
      },
      redrawLabels: () => {
        if (sceneReady && !frame && !document.hidden && !disposed) drawLabels();
      },
    };

    const initialFiles=baseRequest ?? createBaseRequest();
    (async () => {
      try {
        const [terrain, buildingsJson, roads, water, landuse, dongs] = await initialFiles.take();
        if (disposed) return;
        terrainGrid = terrain;
        projector = createProjector(terrain);
        civicRecords = markersFromPoints(
          civicPlaces.map(([kind, name, addr, lon, lat, note]) => ({
            lon, lat, props: { kind, id: name, name, addr, note, lat, lon, radius:kind==="school"?32:22, primary:1 },
          })),
          terrain, projector, 1,
        );
        const campuses = new THREE.Group();
        for (const kind of ["school", "community_center"]) {
          const records = civicRecords.filter(item => item.props.kind === kind);
          const mesh = markerMesh(records,0xffffff,kind==="school"?32:22,mobile,1,kind);
          mesh.userData.records = records;
          campuses.add(mesh);
        }
        groups.civic = campuses;
        root.add(campuses);
        target.y = (terrain.elevation_stats_m.min + terrain.elevation_stats_m.max) * 0.28;
        home.y = target.y;
        const northWest = projector.xz(terrain.bounds.west, terrain.bounds.north);
        const southEast = projector.xz(terrain.bounds.east, terrain.bounds.south);
        const margin = 1600;
        panLimit.minX = Math.min(northWest.x, southEast.x) - margin;
        panLimit.maxX = Math.max(northWest.x, southEast.x) + margin;
        panLimit.minZ = Math.min(northWest.z, southEast.z) - margin;
        panLimit.maxZ = Math.max(northWest.z, southEast.z) + margin;

        await yieldMapTask();
        if (disposed) return;
        const terrainMeshes = buildTerrain(terrain, projector);
        const terrainMesh = new THREE.Mesh(terrainMeshes.terrain, clayMat(0xffffff, { detail: 1.05, scale: 0.055, mobile, shine: 0.2 }));
        terrainMesh.receiveShadow = true;
        terrainMesh.castShadow = true;
        const slab = new THREE.Mesh(terrainMeshes.slab, clayMat(0xffffff, { detail: 0.5, scale: 0.04, mobile, shine: 0.15 }));
        slab.receiveShadow = true;
        root.add(terrainMesh, slab);
        groups.terrain = terrainMesh;

        const landuseMesh = new THREE.Mesh(buildLanduse(landuse, terrain, projector), clayMat(0xffffff, { detail: 0.45, scale: 0.05, mobile, shine: 0.2 }));
        landuseMesh.receiveShadow = true;
        root.add(landuseMesh);
        groups.landuse = landuseMesh;

        const waterMesh = new THREE.Mesh(buildWater(water, terrain, projector), clayMat(0xffffff, { detail: 0.35, scale: 0.06, mobile, shine: 0.62 }));
        waterMesh.receiveShadow = true;
        waterMesh.material.userData.snowCover=0;
        root.add(waterMesh);
        groups.water = waterMesh;

        await yieldMapTask();
        if (disposed) return;
        const roadMeshes = await buildInSlices(roadSteps(roads, terrain, projector), stopped);
        if (disposed || !roadMeshes) return;
        const roadMesh = new THREE.Mesh(roadMeshes.roads, clayMat(0xffffff, { detail: 0.3, scale: 0.07, mobile, shine: 0.22 }));
        const railMesh = new THREE.Mesh(roadMeshes.rails, clayMat(0xffffff, { detail: 0.3, scale: 0.07, mobile, shine: 0.2 }));
        surface = roadSurface(roadMeshes.roads);
        trafficMeshRef.current = roadMeshes.traffic;
        roadMesh.add(roadMeshes.traffic.mesh);
        roadMeshes.traffic.update(roadFeedRef.current);
        roadMesh.receiveShadow = true;
        railMesh.receiveShadow = true;
        roadMesh.material.userData.snowCover=.20;
        railMesh.material.userData.snowCover=.28;
        root.add(roadMesh, railMesh);
        groups.roads = roadMesh;
        groups.rail = railMesh;
        await yieldMapTask();
        if (disposed) return;
        scenery = miniatureScene(landuse, roads, terrain, projector, mobile);
        railMesh.add(...scenery.props);
        landuseMesh.add(...scenery.groves);

        await yieldMapTask();
        if (disposed) return;
        const built = await buildInSlices(buildingSteps(buildingsJson, terrain, projector), stopped);
        if (disposed || !built) return;
        buildingPick = built.pick;
        maskHosts = hostBuildingMask(built.geometry, built.pick);
        lastLayoutNear = undefined;
        buildingRecords = built.records;
        buildings = new THREE.Mesh(built.geometry, buildingClay(clayMat(0xffffff, { detail: 0.95, scale: 0.32, mobile, shine: 0.38 })));
        const remainder = maskHosts.remainder;
        remainder.material = buildings.material;
        remainder.receiveShadow = remainder.castShadow = true;
        buildings.add(remainder);
        buildings.userData.remainder = remainder;
        buildings.castShadow = true;
        buildings.receiveShadow = true;
        for (const mesh of scenery.models) {
          // Small libraries are static sites, independent of the live library feed.
          (mesh === scenery.libraryMesh ? root : buildings).add(mesh);
        }
        root.add(buildings);
        groups.buildings = buildings;

        await yieldMapTask();
        if (disposed) return;
        const dongBuilt = buildDongs(dongs, terrain, projector);
        dongRecords = dongBuilt.records;
        districtFloor = createDistrictFloor(dongs,terrain,projector,terrainMesh,landuseMesh);
        if (mobile && buildings) {
          const position = buildings.geometry.getAttribute("position");
          let sx = 0;
          let sz = 0;
          let samples = 0;
          for (let index = 0; index < position.count; index += 12) {
            sx += position.getX(index);
            sz += position.getZ(index);
            samples += 1;
          }
          if (samples) {
            target.x = sx / samples;
            target.z = sz / samples;
            home.x = target.x;
            home.z = target.z;
          }
        }
        const focusPoint = focusRef.current;
        if (focusPoint && projector) {
          const point = projector.xz(focusPoint.lon, focusPoint.lat);
          target.x = point.x;
          target.z = point.z;
          home.x = point.x;
          home.z = point.z;
          if (variantRef.current !== "city") home.radius = orbit.radius = registrationPickRef.current ? (mobile ? 545 : 760) : (mobile ? 920 : 1280);
        }

        // Only submit a complete scene. Pending feeds may have arrived
        // between work slices, so consume the latest snapshots here.
        sceneReady = true;
        ensureLayers(layersRef.current);
        applyLayers(layersRef.current);
        if(fallbackModel.current.length) pendingLive ??= {places:[],buses:[]};
        drawLive();
        if (gaugePayloadRef.current) pendingGauge = gaugePayloadRef.current;
        placeGauge();
        if (selectedRouteRef.current) showRoute(selectedRouteRef.current);
        resize();
        // Measure controls before the first labels appear, rather than waiting
        // for the post-paint preview effect to change the home projection.
        if (variantRef.current === "home") fitPreview();
        requestPresent();
      } catch {
        if (!disposed) {
          setStatus("지도를 불러오지 못했어요.");
          setFailed(true);
        }
      }
    })();

    return () => {
      disposed = true;
      resetPost();
      initialFiles.cancel();
      clearRoute();
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", onViewport);
      window.visualViewport?.removeEventListener("scroll", onViewport);
      motion.removeEventListener("change", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("lostpointercapture", onPointerUp);
      labelHost.removeEventListener("pointerdown", onPointerDown);
      labelHost.removeEventListener("wheel", onWheel);
      labelHost.removeEventListener("contextmenu", onContext);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("contextmenu", onContext);
      renderer.domElement.removeEventListener("keydown", onKey);
      previewObserver.disconnect();
      districtFloor?.dispose();
      window.clearTimeout(navigationTimer);
      trafficMeshRef.current?.dispose();
      trafficMeshRef.current = null;
      if (!contextLost) lens.dispose();
      // The district texture, traffic overlay and post-process target have
      // dedicated owners. Release the remaining map batches exactly once.
      disposeMapMeshes(root);
      releaseLightingTexture();
      gaugeMesh = null;
      renderer.dispose();
      renderer.domElement.remove();
      apiRef.current = null;
    };
  }, [clearBusSelection,baseRequest,attempt]);

  useEffect(() => {
    apiRef.current?.setLayers(layers);
    setDetail(previous => (previous?.layer && !layers[previous.layer]) ||
      (previous?.retryLayer && layers[previous.retryLayer]) ? null : previous);
  }, [layers]);

  useEffect(() => {
    apiRef.current?.redraw();
  }, [detail, villageOpen, villageOnly, selectedRoute, sceneMarkers, activeId, variant, weather, weatherStrength, windMs]);

  useEffect(() => {
    apiRef.current?.redrawLabels();
  }, [toolsOpen, feedTime, noPositions, localPosts, onPost]);

  const focusLat = focus?.lat, focusLon = focus?.lon;
  useEffect(() => {
    if (variant === "city" || focusLat == null || focusLon == null) return;
    let tries = 0;
    let timer = 0;
    const tick = () => {
      if (apiRef.current) {
        apiRef.current.lookAt(focusLat, focusLon, !!registrationPick);
        return;
      }
      if (tries++ < 40) timer = window.setTimeout(tick, 150);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [focusLat, focusLon, variant, registrationPick]);

  useEffect(() => {
    if (!status) apiRef.current?.preview(preview?.lat != null && preview?.lon != null
      ? { lat:preview.lat, lon:preview.lon, serviceRadius:preview.serviceRadius, service:preview.service } : undefined);
  }, [preview?.lat, preview?.lon, preview?.serviceRadius, preview?.service, status, activeId]);

  // Each endpoint updates only its part of the scene, even if another is offline.
  const publishLive = (update: { places: OpenPlace[] } | { buses: MapVehicle[] }) => {
    const previous = livePayloadRef.current ?? { buses: [], places: [] };
    const payload = { ...previous, ...update };
    livePayloadRef.current = payload;
    apiRef.current?.setLive(payload);
  };

  useEffect(() => {
    type Places = Partial<Record<PlaceLayer | "others", OpenPlace[]>> & {generated_at?:string; validUntil?:number};
    let snapshot:Places|null = null;
    const display = (places:Places|null, now:Date) => {
      const current = places ? [
        ...placeLayers.flatMap(kind => places[kind] ?? []),
        ...(places.others ?? []).filter(p => Object.values(placeIcons).includes(p.kind)),
      ].map(p=>atLocalMinute(p,now)) : null;
      const batch=mergeMedicalBatch<OpenPlace>(
        {items:livePayloadRef.current?.places ?? []},
        current ? {items:current,generated_at:places?.generated_at} : null, now);
      const list=batch?.items ?? [];
      medicalRef.current?.(batch);
      publishLive({ places:list });
      setDetail(previous => {
        if (!previous?.placeId || !previous.layer) return previous;
        const kind=placeIcons[previous.layer as PlaceLayer];
        const match=list.find(place=>place.kind===kind && place.id===previous.placeId);
        return match ? livePlaceDetail(match) : null;
      });
    };
    // pollJson honours validUntil. Only a failed response clears the hours.
    const stopPlaces = pollJson<Places>("/api/places", DIRECTORY_PERIOD, places => {
      snapshot = places;
      display(places, new Date());
    }, 60_000);
    const stopClock = onScheduleMinute(now => { if (snapshot) display(snapshot,now); });
    const stopWater = watchWater(view => {
      setWaterView(view);
      const {reading} = view;
      const lat = reading?.gauge.latitude;
      const lon = reading?.gauge.longitude;
      const next = reading && lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon)
        ? {lat, lon, level:reading.currentLevel.toFixed(2), observedAt:reading.observedAt, stale:reading.stale}
        : null;
      if (!next && !gaugePayloadRef.current) return;
      gaugePayloadRef.current = next;
      apiRef.current?.setGauge(next);
    });
    return () => {
      stopClock();
      stopPlaces();
      stopWater();
    };
  }, []);

  const nearbyKey = nearbyRoutes.slice(0, 3).join(",");
  useEffect(() => {
    let latest: PositionFeed | null = null;
    let timer = 0;
    const update = (received = true) => {
      window.clearTimeout(timer);
      const view = positionView(latest);
      if (latest) setRoutes(view.routes);
      else setRoutes(previous => previous.map(route=>({...route,running:null})));
      setFeedTime(view.time);
      setNoPositions(received && !view.time);
      publishLive({ buses:view.buses });
      vehiclesRef.current?.(view.buses);
      setDetail(previous => {
        if (!previous?.vehicleId || !previous.vehicleRoute) return previous;
        const match = selectedVehicle(view.buses,{id:previous.vehicleId,route_id:previous.vehicleRoute});
        return {...previous, lines:vehicleLines(match)};
      });
      if (view.time) timer = window.setTimeout(update, Math.max(1,view.expiresAt-Date.now()));
    };
    update(false);
    if (busMode === "off" || !layers.buses) return;
    const params = new URLSearchParams();
    if (busMode === "nearby") {
      if (!nearbyKey) return;
      params.set("routes", nearbyKey);
    } else if (selectedRoute) params.set("routeId", selectedRoute);
    else if (villageOnly) params.set("village", "1");
    // Re-age cached samples on resume even if the next network read stalls.
    const resume = () => { if (!document.hidden) update(); };
    document.addEventListener("visibilitychange",resume);
    timer = window.setTimeout(() => setNoPositions(true), 15_000);
    const stop = pollJson<PositionFeed>(`/api/buses?${params}`, selectedTago ? 30_000 : 60_000, feed => {
      if (selectedRouteRef.current !== selectedRoute || !layersRef.current.buses) return;
      latest = feed;
      update();
    });
    return () => {
      stop();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",resume);
    };
  }, [selectedRoute, selectedTago, villageOnly, busMode, nearbyKey, layers.buses]);

  useEffect(() => {
    if (livePayloadRef.current) apiRef.current?.setLive(livePayloadRef.current);
  }, [villageOnly]);

  const showRoadLegend = variant === "city" && layers.roads && isTrafficFresh(roadsFeed);
  return (
    <div className={`map-wrap weather-${weather} ${variant !== "city" ? "home-scene" : ""} ${villageOpen ? "village-open" : ""} ${toolsOpen ? "tools-open" : ""} ${detail ? "detail-open" : ""}`}>
      <div ref={containerRef} className="map-canvas" />
      <div ref={labelRef} className="map-labels" />
      {failed && !onMapState ? <div className="map-status map-load-error">
        <span role="alert">{status}</span>
        <button type="button" className="chip-btn" onClick={()=>{
          setFailed(false);
          setStatus("지도를 불러오는 중");
          setAttempt(n=>n+1);
        }}>지도 다시 불러오기</button>
      </div> : status && !failed ? <p className="map-status">{status}</p> : null}
      {variant==="city" && <>
      <button
        className={`chip-btn map-layer-toggle ${toolsOpen ? "on" : ""}`} aria-expanded={toolsOpen}
        type="button"
        onClick={() => setToolsOpen((open) => !open)}
      >
        레이어
      </button>
      <aside className="map-panel map-tools">
        <div className="map-tools-body">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>레이어</strong>
            <button className="chip-btn" type="button" onClick={() => setToolsOpen((open) => !open)}>
              {toolsOpen ? "접기" : "펼치기"}
            </button>
          </div>
          {status && !failed ? <p className="muted small">{status}</p> : null}
          {toolsOpen ? (
            <>
              {LAYER_LABELS.map(([key, label]) => (
                <label className="switch" key={key}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      if (key === "buses" && !enabled) clearBusSelection(true);
                      setLayers(current => ({ ...current, [key]: enabled }));
                    }}
                  />
                </label>
              ))}
              {variant === "city" && layers.water && <details className="map-river">
                <summary>오산천 수위와 홍수특보</summary>
                <WaterReading view={waterView} />
              </details>}
              <button
                className={`chip-btn map-tools-village ${villageOpen ? "on" : ""}`}
                type="button"
                onClick={() => {
                  setVillageOpen((open) => !open);
                  setLayers((current) => ({ ...current, buses: true }));
                }}
              >
                마을버스
              </button>
            </>
          ) : null}
        </div>
      </aside>
      </>}
      {villageOpen ? (
        <aside className="map-panel map-village">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>{compactUi && detail?.tag === "노선" ? detail.title : "마을버스"}</strong>
            <button className={`chip-btn ${villageOnly ? "on" : ""}`} type="button" onClick={() => {
              if (selectedRoute) chooseRoute("");
              setFeedTime("");
              setVillageOnly(value => !value);
            }}>
              {villageOnly ? "전체 버스" : "마을버스만"}
            </button>
          </div>
          {compactUi && detail?.tag === "노선" ? detail.lines.map((line) => (
            <p key={line} className="small">{line}</p>
          )) : null}
          {compactUi && detail?.retryRoute && <button type="button" className="chip-btn" onClick={() => chooseRoute(selectedRoute)}>다시 시도</button>}
          <div className="village-chips">
            {routes.filter((route) => route.is_village).map((route) => (
              <button
                key={route.id}
                className={`chip-btn ${selectedRoute === route.id ? "on" : ""}`}
                type="button"
                aria-pressed={selectedRoute === route.id}
                onClick={() => chooseRoute(selectedRoute === route.id ? "" : route.id)}
              >
                {compactUi || !route.running ? route.route_no : `${route.route_no} · ${route.running}`}
              </button>
            ))}
          </div>
        </aside>
      ) : null}
      <button
        className={`chip-btn map-village-toggle ${villageOpen ? "on" : ""}`}
        type="button"
        onClick={() => {
          setVillageOpen((open) => !open);
          setLayers((current) => ({ ...current, buses: true }));
        }}
      >
        마을버스
      </button>
      <select
        className="chip-btn map-route-select"
        aria-label="노선"
        value={selectedRoute}
        onChange={(event) => chooseRoute(event.target.value)}
      >
        <option value="">노선</option>
        {routes.map((route) => (
          <option key={route.id} value={route.id}>
            {route.route_no}{route.is_village ? " 마을" : ""}
          </option>
        ))}
      </select>
      {(layers.buses && (feedTime || noPositions)) || showRoadLegend ? (
        <p className={showRoadLegend ? "map-feed with-roads" : "map-feed"}>
          {layers.buses && feedTime && <span>버스 {formatClock(feedTime)} 기준</span>}
          {layers.buses && noPositions && <span role="status">버스 위치 없음 · <a style={{pointerEvents:"auto"}} href={GBIS_SEARCH} target="_blank" rel="noopener noreferrer" aria-label="버스 위치를 확인할 수 없어요. 경기버스에서 검색하기">경기버스 ↗</a></span>}
          {showRoadLegend && <RoadMapLegend feed={roadsFeed} />}
        </p>
      ) : null}
      {layers.flood && <Suspense fallback={null}>
        <FloodGuide data={floodData} onResize={redrawGuide}/>
      </Suspense>}
      <button className="chip-btn map-reset" type="button" onClick={() => apiRef.current?.reset()}>전체 보기</button>
      <div className="map-zoom">
        <button className="chip-btn" type="button" aria-label="확대" onClick={() => apiRef.current?.zoomBy(0.82)}>+</button>
        <button className="chip-btn" type="button" aria-label="축소" onClick={() => apiRef.current?.zoomBy(1.22)}>−</button>
      </div>
      <p className="map-credit">© Overture Maps · Copernicus DEM</p>
      {detail && !activeId?.startsWith("stop:") && !(compactUi && villageOpen && detail.tag === "노선") ? (
        <aside className="map-panel map-detail">
          <div className="map-detail-head">
            <h2>{detail.title}</h2>
            <button className="chip-btn" type="button" onClick={() => setDetail(null)}>닫기</button>
          </div>
          {detail.tag ? <p><span className="tag">{detail.tag}</span></p> : null}
          {detail.activityText && <p aria-live="polite"><strong>{detail.activityText}</strong></p>}
          {detail.lines.map((line) => (
            <p key={line} className="small">{line}</p>
          ))}
          {detail.vehicleId && <p><a href={GBIS_SEARCH} target="_blank" rel="noopener noreferrer">경기버스에서 노선 검색 ↗</a></p>}
          {detail.vehicleRoute && <button type="button" className="chip-btn" onClick={() => chooseRoute(detail.vehicleRoute!)}>노선·시간표</button>}
          {detail.retryRoute && <button type="button" className="chip-btn" onClick={() => chooseRoute(selectedRoute)}>다시 시도</button>}
          {detail.retryLayer && <button className="chip-btn" type="button" onClick={() => {
            const key = detail.retryLayer;
            if (key) setLayers(current => ({...current,[key]:true}));
          }}>다시 시도</button>}
          {detail.layer==="libraries" && <VenueVideos videos={placeVideos} name={detail.title}/>}
          {detail.title === "오산천 수위" && <WaterLinks/>}
          {detail.share?.map(item=><div key={item.id}>
            {(detail.share?.length ?? 0)>1 && <strong>{item.name} </strong>}
            {item.lat!=null && item.lon!=null && Number.isFinite(item.lat) && Number.isFinite(item.lon) && <a data-directions="" aria-haspopup="dialog" data-address={item.address}
              href={destinationHref(item.name,item.lat,item.lon)} target="_blank" rel="noopener noreferrer">길찾기 ↗</a>}{" "}
            <SharePlace kind={item.kind} id={item.id} name={item.name} address={item.address}
              category={item.category} facts={item.facts} asOf={item.asOf} checkedAt={item.checkedAt}/>
          </div>)}
          {detail.tel && <p><a href={"tel:" + detail.tel}>전화 {detail.tel}</a></p>}
          {detail.href && officialMapUrl(detail.href) &&
            <p><a href={detail.href} target="_blank" rel="noopener noreferrer">공식 원문 보기 ↗</a></p>}
          {detail.href?.startsWith("/dong/") ? <p><a href={detail.href}>동네 자세히 보기</a></p> : null}
        </aside>
      ) : null}
    </div>
  );
}
