"use client";

import { shareCode,type SharedPlace } from "@/lib/share";
import { serviceInfo,serviceHash,serviceRoute,type GuideView,type Service } from "@/lib/local-services/guide";
import { AroundFacility,ServiceMenu,type ShowService } from "./ServiceLinks";
import { useServices } from "./useServices";
import { SharePlace } from "./SharePlace";
import { siteShare } from "@/lib/share-visit";
import { homeCandidate, type Apartment } from "@/lib/home-candidate";
import { HOME_RADIUS_M, orderForHome, shopDirectory, locationMatch } from "@/lib/home-range";
import type { JobFilter } from "@/lib/jobs";
import { ApplicationList } from "./ApplicationList";
import type { CalendarState, CalendarView } from "@/lib/event-calendar";
import { cameraHash, cameraRoute } from "@/lib/camera-link";
import { calendarHash, calendarPath, calendarRoute } from "@/lib/calendar-link";
import type { LifeRecord } from "@/lib/local-data";
import { isDining } from "@/lib/public-exposure";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { FacilityDetails, hasFacilityDetails, facilityCount } from "./FacilityDetails";
import { PlaceDetails, ShopList, VisitLink, MarketDays, OsaekPay } from "./PlaceDetails";
import { WasteGuide } from "./WasteGuide";
import { paragraphs, distanceText, roadAddress } from "@/lib/place-format";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { isDetailMenu, isUsageEvent } from "@/lib/usage";
import { recordUsage } from "./PrivacyChoices";
import type { PayChoice, PayFilter } from "@/lib/osaek-search";
import payStyle from "./osaek-pay.module.css";
import { usePanelStack } from "./usePanelStack";
import { clayIcon, lifeIcon, placeIcon, type ClayIcon } from "@/lib/clay-icons";
import dynamic from "next/dynamic";
import { formatDateTime, haversineM, safeHttpUrl } from "@/lib/format";
import { groupVenueNews } from "@/lib/map/venue-news";
import { civicPlaces } from "@/lib/map/civic-places";
import { OsanCatalog } from "./OsanCatalog";
import { Neighborhood } from "./Neighborhood";
import trafficCameras from "@/lib/map/traffic-cameras.json";
import { platformRoutes, type BusStop } from "./BusPanel";
import { StopDetails, useStopDirectory } from "./BusStops";
import { HomeFinder, useHomeLocation } from "./HomeFinder";
import type { HomePin } from "@/lib/home-search";
import { HomePins, type PinView } from "./HomePins";
import { LocalPost, useLocalPosts } from "./LocalPosts";
import { municipalEntries } from "@/lib/map/municipal";
import type { MapPost, PlaceVideo } from "@/lib/map/post-label";
import { VenueVideos, VideoIndex, type VideoSection } from "./PlaceVideos";
import { PinButton, PinIcon } from "./PinButton";
import { placeKey, schoolMarker, useHomePins } from "@/lib/home-pins";
import { homePlatform, otherPlatform, stopKey } from "@/lib/stop-directory";
import { homeDistance } from "@/lib/home-range";
import { useArrivals } from "@/lib/live/use-arrivals";
import { SafetyResources } from "./SafetyResources";
import { WaterLevelPanel } from "./WaterLevelPanel";
import { WeatherPanel } from "./WeatherPanel";
import { todayWeatherLabel, weatherTime } from "@/lib/weather-status";
import { HealthList, type HealthKind } from "./HealthList";
import { currentMedicalPlace, homeHealth, isMedicalPlace, mergeMedicalBatch, type MedicalBatch } from "@/lib/home-health";
import { DailyBrief } from "./DailyBrief";
import { atLocalMinute, nearbyHighlights, onScheduleMinute } from "@/lib/live/schedule-clock";
import { nearbyDelay, pollNearby } from "@/lib/live/poll-nearby";
import { Traffic, TrafficBar, useTraffic, IncidentRows } from "./Traffic";
import { courseTitle, milestoneTime, applicationTiming, eventSessions, waitlistFor, changeIsCurrent, eventDates as lifeWhen, referenceLabel, type DatedNotice, type ApplicationDates } from "@/lib/life-timing";
import { currentArticle, currentEvents, currentVenue } from "@/lib/current-articles";
import { LifeContent } from "./LifeContent";
import type { Activity, HoursMap } from "@/lib/live/hours";
import { useMapWeather } from "@/lib/live/use-map-weather";
import type { WeatherView } from "@/lib/live/openmeteo";
import { sites, type Site } from "@/lib/map/sites";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { daisoTenants } from "@/lib/map/daiso";
import { DaisoDetails, DaisoTenant } from "./Daiso";
import { OpeningHours, useOpeningSchedule } from "./OpeningHours";
import { replacedWorkIds, workAt, isWorkSite } from "@/lib/map/works";
import { WorkDetail, WorkList } from "./WorkGuide";
import { GBIS_SEARCH, selectedVehicle } from "@/lib/live/bus-positions";
import type { HomeMarker, MapVehicle } from "@/components/CityMap";

const cameraMarkers: HomeMarker[] = trafficCameras.items.map(item => ({
  id:"camera:" + item.id, label:item.name + " CCTV", lat:item.lat, lon:item.lon, image:"", kind:"life"
}));
const LocalServices=dynamic(()=>import("./LocalServices"),{
  loading:()=> <p role="status">생활시설 안내를 열고 있어요.</p>,
});
const CivicFeed = dynamic(()=>import("./CivicFeed").then(m=>m.CivicFeed), {
  loading:()=> <p role="status">활동 소식을 불러오고 있어요.</p>,
});
const civicMarkers:HomeMarker[]=civicPlaces.map(([kind,label,addr,lon,lat,note])=>({
  id:"civic:"+kind+":"+label,kind:"life",image:clayIcon(kind),label,lat,lon,lines:[label,addr,note],
}));
const CityMap = dynamic(() => import("@/components/CityMap").then((mod) => mod.CityMap), { ssr: false });

export type HomePlace = {
  name: string;
  address: string;
  dong: string;
  lat: number;
  lon: number;
};

export type NearbyPlace = {
  shareable?:false;
  profile?: import("@/lib/place-format").PlaceProfile;
  id: string;
  kind: "pharmacy" | "clinic" | "library" | "shop";
  name: string;
  addr: string;
  tel?: string;
  lat: number | null;
  lon: number | null;
  dist_m: number | null;
  open: boolean | null;
  closing_soon: boolean;
  closes_at: string | null;
  hours?: HoursMap;
  activity?: Activity;
  breaks?: HoursMap;
  hours_text?: string | null;
  traits?: string[];
  child_ok?: boolean | null;
  source: string;
  url?: string | null;
  checked_at: string;
  summary?: string;
};

const EventCalendar=dynamic(()=>import("./EventCalendar"), {
  loading:()=> <p role="status">일정을 준비하고 있어요.</p>,
});

const CalendarArticle=dynamic(()=>import("./EventCalendar").then(m=>m.CalendarArticle));
export type LifeItem = ApplicationDates & DatedNotice & {
  bid_closes_at?:string;
  visible_until?:string;
  highlights?: LifeRecord["highlights"];
  published_at?:string;
  brief?: string;
  category?: string;
  audience?: string;
  benefit?: string;
  contact?: string;
  id: string;
  kind: string;
  title: string;
  summary: string;
  place: string;
  address: string;
  phone: string;
  lat: number | null;
  lon: number | null;
  dong: string;
  source: string;
  url: string | null;
  extra_url: string | null;
  checked_at: string;
  start: string | null;
  end: string | null;
  deadline: string | null;
  hours_text: string | null;
  affected: string;
  comment_how: string | null;
  positions: Array<{ stance: string; who: string; reason: string; url: string | null }>;
};

export type NearbyPayload = {
  places: NearbyPlace[];
  life_places: NearbyPlace[];
  open_places: NearbyPlace[];
  stop: BusStop | null;
  stops?: BusStop[];
  routes: Array<{ id: string; route_no: string }>;
  events: Array<{ title: string; category: string; published_at: string | null; source: string; url: string }>;
  local_events: LifeItem[];
  life: { programs: LifeItem[]; waste: LifeItem[]; roads: LifeItem[]; businesses: LifeItem[]; source?: string; generated_at?: string } | null;
  changes: LifeItem[];
  checked_at: string;
};

const sections = [
  { id: "today", label: "생활편의", icon: "home" },
  { id: "news", label: "일정·공지", icon: "today" },
  { id: "apply", label: "일자리·지원", icon: "briefcase" },
  { id: "changes", label: "공사·개발", icon: "development" },
  { id: "officials", label: "시정·의정", icon: "assembly" },
] as const;
type Section = typeof sections[number]["id"];
// One filter snapshot per navigation entry, never in the URL. Keep writes
// local to the directory so typing does not rebuild the 3D marker layer.
function newPayView() {
  let saved:PayFilter|undefined;
  return {load:()=>saved,save:(filter:PayFilter)=>{saved=filter}};
}

const publicRoutes = {services:"#services",traffic:"#traffic",pay:"#osaek-pay",benefits:"#benefits",jobs:"#jobs",videos:"#videos",officials:"#civic",pins:"#pins",rentals:"#rentals",schools:"#schools",academies:"#academies"} as const;
type PublicPanel = keyof typeof publicRoutes;
function publicPanel(id:string|null):id is PublicPanel {
  return !!id && Object.hasOwn(publicRoutes,id);
}
const routesByHash=new Map<string,PublicPanel>(
  (Object.keys(publicRoutes) as PublicPanel[]).map(key=>[publicRoutes[key],key])
);

const HOME_KEY = "osan-home";

function readHome(): HomePlace | null {
  try {
    const raw = localStorage.getItem(HOME_KEY);
    return raw ? JSON.parse(raw) as HomePlace : null;
  } catch {
    return null;
  }
}

function markerImage(place: NearbyPlace) {
  return clayIcon(place.kind === "shop" ? placeIcon(place.name, place.traits?.[0]) : place.kind);
}

// Both the draft map and the saved home can open a place directly,
// even if it is outside the short list of nearby recommendations.
function placeMarker(item: NearbyPlace): HomeMarker[] {
  if (item.lat == null || item.lon == null) return [];
  return [{
    id:item.id, kind:item.kind, label:item.name, place:item,
    lat:item.lat, lon:item.lon, image:markerImage(item),
    activity:item.activity, open:Boolean(item.open), closingSoon:item.closing_soon,
  }];
}

// A public link or saved place may be far outside the recommendations.
// Keep the selection visible even when the live directory is unavailable.
function placeMarkers(items:NearbyPlace[], selection?:NearbyPlace) {
  const markers=items.flatMap(placeMarker);
  if(selection && !markers.some(m=>m.kind===selection.kind && m.id===selection.id)) markers.push(...placeMarker(selection));
  return markers;
}

function SheetIcon({ name }: { name: ClayIcon }) {
  return <Image unoptimized className="sheet-icon" src={clayIcon(name)} alt="" width={30} height={30} />;
}

function ServiceTile({icon, title, hint, label, open}:{
  icon:ClayIcon; title:string; hint:string; label?:string; open:()=>void;
}) {
  return <button className="service-tile" type="button" aria-label={label} data-entry={"service-"+icon}
    onClick={event=>{event.currentTarget.focus({preventScroll:true});open()}}>
    <SheetIcon name={icon}/><strong>{title}</strong><small>{hint}</small>
  </button>;
}

function joinBits(parts: Array<string | null | undefined | false>) {
  return parts.filter((part) => Boolean(part && String(part).trim())).join(" · ");
}

type VenueNews = { name: string; lat: number; lon: number; venue: boolean; items: LifeItem[] };

function mapPlaces(payload: Pick<NearbyPayload,"places"|"open_places"|"life_places"> | null) {
  if (!payload) return [] as NearbyPlace[];
  const picked: NearbyPlace[] = [];
  const seen = new Set<string>();
  const take = (item: NearbyPlace | undefined) => {
    if (!item || (item.kind === "shop" && isDining(item)) || item.lat == null || item.lon == null || seen.has(placeKey(item)) || picked.length >= 12) return;
    if (picked.some(other => other.name.replace(/\s/g, "") === item.name.replace(/\s/g, "") &&
      haversineM(other.lat!, other.lon!, item.lat!, item.lon!) < 120)) return;
    seen.add(placeKey(item));
    picked.push(item);
  };
  for (const kind of ["clinic", "pharmacy", "shop", "library"] as const) {
    take(payload.open_places.find(item => item.kind === kind) ?? payload.places.find(item=>item.kind===kind && item.activity?.text));
  }
  for (const item of payload.places.filter(p=>p.activity?.tone==="later" || p.activity?.tone==="closed").slice(0, 2)) take(item);
  for (const item of payload.open_places) take(item);
  for (const kind of ["pharmacy", "clinic", "library"] as const) {
    take(payload.places.find((item) => item.kind === kind));
  }
  for (const item of payload.life_places ?? []) {
    if (item.lat == null || item.lon == null || (item.dist_m ?? Infinity) > HOME_RADIUS_M) continue;
    take(item);
  }
  return picked;
}

const Benefits = dynamic(()=>import("./Benefits").then(m=>m.Benefits), {
  loading:()=> <p role="status">생활 혜택을 열고 있어요.</p>,
});
const Schools = dynamic(()=>import("./Schools").then(m=>m.Schools), {
  loading:()=> <p role="status">학교 목록을 불러오고 있어요.</p>,
});
const Academies = dynamic(()=>import("./Academies").then(m=>m.Academies), {
  loading:()=> <p role="status">학원·교습소 목록을 불러오고 있어요.</p>,
});
const OsaekDirectory = dynamic(()=>import("./OsaekDirectory"), {
  loading:()=> <p role="status">오색전 가맹점을 열고 있어요.</p>,
});
const RentalDirectory = dynamic(()=>import("./RentalDirectory").then(m=>m.RentalDirectory), {
  loading:()=> <p role="status">대여 장소를 불러오고 있어요.</p>,
});
const Jobs = dynamic(()=>import("./Jobs").then(m=>m.Jobs), {
  loading:()=> <p role="status">오산 일자리 공고를 열고 있어요.</p>,
});
const BusinessSupport = dynamic(()=>import("./BusinessSupport").then(m=>m.BusinessSupport));
const ShopFeedback = dynamic(()=>import("@/features/community/ShopFeedback").then(m=>m.ShopFeedback),{ssr:false});
const LocalReview = dynamic(()=>import("@/features/community/ShopFeedback").then(m=>m.LocalReview),{ssr:false});
const CivicPlacePanel = dynamic(() => import("./CivicPlacePanel").then(m => m.CivicPlacePanel), {loading:()=> <p>시설 안내를 열고 있어요.</p>});
const Camping = dynamic(() => import("./Camping").then(m => m.Camping), {ssr:false,loading:()=> <p>캠핑장 이용 안내를 열고 있어요.</p>});
const StationTimes = dynamic(() => import("./StationTimes").then(m=>m.StationTimes),{ssr:false,loading:()=> <p>시간표를 불러오고 있습니다.</p>});

function VenueArticles({items,open}:{items:LifeItem[];open:(item:LifeItem)=>void}) {
  return items.map(item => (
    <button key={item.id} className="today-row venue-article" type="button" onClick={() => open(item)}>
      <span><SheetIcon name={lifeIcon(item)} /><strong>{courseTitle(item)}</strong></span>
      <span className="small muted date-lines">{joinBits([lifeWhen(item), item.category==="전시" ? "" : item.category])}</span>
    </button>
  ));
}

function SitePanel({ site, videos, pins, showService, onClose, onBack, previous, articles, openArticle, retrySchedule }: {
  pins:string[];
  showService:ShowService;
  site: Site; videos?:PlaceVideo[]|null; onClose: () => void; onBack?: () => void; previous?: string|null;
  articles?: LifeItem[]; openArticle?:(item:LifeItem)=>void; retrySchedule?:()=>void;
}) {
  const tenant = daisoTenants.get(site.id);
  const municipal = hasFacilityDetails(site.name);
  const market = site.model === "market";
  const standalone=isWorkSite(site);
  const schedule=useOpeningSchedule({site});
  const work=workAt(site.name,seoulDay(new Date()).date);
  const otherArticles=work ? articles?.filter(item=>item.url!==work.work.url) : articles;
  return (
    <section className={`home-sheet site-panel ${site.model==="station"?"station-panel":site.model==="camping"?"camping-panel":""}`} aria-label={site.name} tabIndex={-1}>
      <div className="panel-actions">
        {previous && <button type="button" className="sheet-back" onClick={onBack}>‹ {previous}</button>}
        <button className="sheet-close" type="button" onClick={onClose}>닫기</button>
      </div>
      <div className="pin-title">
        <h2>{site.name}</h2>
        {!standalone && <PinButton id={"site:"+site.id} name={site.name} pins={pins}/>}
      </div>
      {market && (
        <Link className="market-entry" href="/market/osaek" prefetch={false}>
          <Image src="/clay/market.png" width={52} height={52} alt=""/>
          <span><strong>시장 안 지도</strong><small>다섯 골목 · 점포 · 주차장 · 화장실</small></span>
          <span aria-hidden="true">›</span>
        </Link>
      )}
      <p className="small muted">{!standalone && site.category+" · "}{roadAddress(site.address)}{site.daiso && " · "+site.daiso.floors+"층"}</p>
      <div className="visit-actions site-links">
        <SharePlace kind="site" id={site.id} name={site.name} address={roadAddress(site.address)} {...siteShare(site,schedule.day)}/>
        {!standalone && !market && <VisitLink name={site.name} address={roadAddress(site.address)} lat={site.lat} lon={site.lon}/>}
        {site.phone && !municipal && !standalone && !market && <a href={"tel:" + site.phone}>{site.phoneLabel || "전화"} {site.phone}</a>}
      </div>
      {tenant && <DaisoTenant shop={tenant}/>}
      {(standalone || work) && <WorkDetail name={site.name} standalone={standalone}/>}
      {!standalone && <OpeningHours schedule={schedule} />}
      {["vet","grocery","mart"].includes(site.model) && <OsaekPay name={site.name} address={site.address}/>}
      {site.id==="jobs-centre" && previous!=="오산 일자리" && <a href="#jobs" className="jobs-entry">오산 일자리 · 채용 공고 보기 ›</a>}
      {market && <MarketDays />}
      {!municipal && !market && paragraphs(site.note).map((paragraph,i) => <p className="small" key={i}>{paragraph}</p>)}
      {(municipal || ["station","city_hall","health","mall","mart","market"].includes(site.model)) &&
        <AroundFacility point={site} kinds={["kiosk","charger"]} open={showService}/>}
      {site.id === "osan-station" && <StationTimes key={location.hash} />}
      {site.model === "camping" && <Camping />}
      {site.daiso && <DaisoDetails shop={site}/>}
      {!standalone && <VenueVideos videos={videos} site={site.id} name={site.name}/>}
      {retrySchedule && <div className="nearby-outage" role="status">
        시설 일정을 불러오지 못했어요.
        <button className="nearby-retry" type="button" onClick={retrySchedule}>다시 시도</button>
      </div>}
      {!!otherArticles?.length && openArticle && <section aria-label="시설 일정과 공지">
        <h3>일정과 공지</h3>
        <VenueArticles items={otherArticles} open={openArticle} />
      </section>}
      {municipal && <FacilityDetails name={site.name} excludeNotices={articles} initialTenant={site.id==="jobs-centre" && previous==="오산 일자리" ? "오산일자리센터" : undefined}/>}
    </section>
  );
}

export function HomeApp({
  shared,
  communityEnabled,
  localReview,
  safetyEnabled,
  weather: initialWeather,
  apartments,
  fallback,
}: {
  shared?:SharedPlace;
  communityEnabled: boolean;
  localReview: boolean;
  safetyEnabled?: boolean;
  weather: WeatherView;
  apartments: Apartment[];
  fallback: { lat: number; lon: number; name: string; dong: string };
}) {
  const [selectedSite, setSite] = useState<Site | undefined>();
  const [editing, setEditing] = useState(false);
  const [nearHome, setNearHome] = useState(true);
  const [recenter, setRecenter] = useState(0);
  const [saveError, setSaveError] = useState(false);
  const [ready, setReady] = useState(false);
  const [home, setHome] = useState<HomePlace | null>(null);
  const [registerMap,setRegisterMap]=useState<"loading"|"ready"|"failed">("loading");
  const [mapAttempt,setMapAttempt]=useState(0);
  const [pin, setPin] = useState<HomePin>({ lat: fallback.lat, lon: fallback.lon });
  const { weather = initialWeather, air, mapWeather } = useMapWeather();
  const [snapshot, setNearby] = useState<NearbyPayload | null>(null);
  type Failure = { lat: number; lon: number; retry: () => void; asOf: string | null; pending?: boolean };
  const [failure, setFailure] = useState<Failure>();
  const unavailable = home && home.lat === failure?.lat && home.lon === failure.lon ? failure : undefined;
  const [medical, updateMedical] = useState<MedicalBatch|null>(null);
  function setMedical(batch:MedicalBatch|null) {
    const now=new Date();
    updateMedical(previous=>mergeMedicalBatch(previous,batch,now));
  }
  const nearby = useMemo(() => {
    if (!snapshot) return null;
    let current=snapshot;
    if (home && medical?.items.some(isMedicalPlace)) {
      // Replace covered kinds as a whole, including sites that moved beyond
      // the radius. The map, daily brief, pins and siblings use this same list.
      const places=[...snapshot.places.filter(p=>!isMedicalPlace(p)),...homeHealth(home,medical,snapshot.places)]
        .sort((a,b)=>(a.dist_m ?? Infinity)-(b.dist_m ?? Infinity));
      current={...snapshot,places,open_places:nearbyHighlights(places)};
    }
    if (!unavailable) return current;
    // Keep addresses, phone numbers and static timetables. Never advertise
    // a practice as open based on a snapshot from before a failed refresh.
    const timeless = (item: NearbyPlace) => ({...item, open:null, closing_soon:false, closes_at:null, activity:undefined});
    return {...current, open_places: [], places: current.places.map(timeless), life_places: current.life_places.map(timeless)};
  }, [snapshot, unavailable, home, medical]);
  function retryNearby() {
    if (!unavailable || unavailable.pending) return;
    setFailure({...unavailable, pending:true});
    unavailable.retry();
  }
  const [shopCategory,setShopCategory] = useState("");
  const [healthKind,setHealthKind] = useState<HealthKind>("clinic");
  const [healthDate,setHealthDate] = useState("");
  const [busDate,setBusDate] = useState("");
  const [weatherDate,setWeatherDate] = useState("");
  const [calendar,setCalendar] = useState<CalendarState>({view:"month"});
  // A public link can target one occurrence. Keep it outside the panel
  // stack so going Back to the calendar never reopens the same article.
  const [linkedEntry,setLinkedEntry] = useState<string>();
  type PublicSchedule = Pick<NearbyPayload, "events" | "local_events">;
  const [publicSchedule,setPublicSchedule] = useState<PublicSchedule|null>();
  const [publicRetry,setPublicRetry] = useState(0);
  const [placeDate,setPlaceDate] = useState("");
  const health = useMemo(()=>nearby?.places.filter(isMedicalPlace) ?? [],[nearby]);
  const [directory,setDirectory] = useState<LifeRecord[]>();
  const [loadingShops,setLoadingShops] = useState<"ready"|"loading"|"error">("ready");
  const loadShops = () => {
    if (directory || loadingShops==="loading") return;
    setLoadingShops("loading");
    void import("@/lib/nearby-shops").then(data=>{
      setDirectory(data.nearbyShops);
      setLoadingShops("ready");
    }).catch(()=>setLoadingShops("error"));
  };
  const shops = useMemo(()=>home ? shopDirectory(home,nearby?.life_places ?? [],directory ?? []) : [],[home,nearby,directory]);
  const [stopId, setStopId] = useState("");
  const [choice,setChoice]=useState("");
  const [pinView,setPinView]=useState<PinView>("saved");
  const pins=useHomePins();
  const {posts,videos,retryVideos}=useLocalPosts();
  const [videoSection,setVideoSection]=useState<VideoSection>("guide");
  const [post,selectPost]=useState<MapPost>();
  const registered=!!home && !editing;
  const origin=registered ? home : pin;
  const stops=useStopDirectory(origin,registered ? nearby : null);
  const mainStop=registered ? homePlatform(stops.all,pins,choice) : undefined;
  const pinPlaces=useMemo(()=>{
    const batch=registered ? nearby : null;
    const items=new Map<string,NearbyPlace>();
    for (const p of [...(batch?.places ?? []),...(batch?.open_places ?? []),...(medical?.items ?? [])]) {
      if (p.kind==="shop") continue;
      const dist=homeDistance(origin,p);
      items.set(placeKey(p),{...p,dist_m:Number.isFinite(dist)?Math.round(dist):null});
    }
    return [...items.values()].sort((a,b)=>(a.dist_m ?? Infinity)-(b.dist_m ?? Infinity));
  },[registered,nearby,origin,medical]);
  const [vehicle, setVehicle] = useState<Pick<MapVehicle,"id"|"route_id"|"route_no"|"is_village">>();
  const [vehicles, setVehicles] = useState<MapVehicle[]>([]);
  const currentVehicle = selectedVehicle(vehicles,vehicle);
  const [camera, setCamera] = useState<typeof trafficCameras.items[number]>();
  const roadFeed = useTraffic(ready);
  type Sheet = Section | "local" | "localDetail" | "merchant" | keyof typeof publicRoutes | "post" | "site" | "weather" | "civic" | "vehicle" | "cameras" | "health" | "place" | "bus" | "life" | "venue" | "venueItem";
  const [civic, setCivic] = useState<HomeMarker | null>(null);
  const [savedVenue, setVenueNews] = useState<(VenueNews & {markerId:string}) | null>(null);
  const [requestedPlace, setPlace] = useState<NearbyPlace | null>(null);
  const place = currentMedicalPlace(requestedPlace,medical,registered ? home : undefined);
  const hasNearby = !!snapshot;
  useEffect(() => {
    if (!home || editing || unavailable || !hasNearby) return;
    return onScheduleMinute(now => {
      setNearby(last => {
        if (!last) return last;
        const places=last.places.map(p=>atLocalMinute(p,now));
        return {...last, places, open_places:nearbyHighlights(places),
          life_places:last.life_places.map(p=>atLocalMinute(p,now))};
      });
      setPlace(last=>last ? atLocalMinute(last,now) : null);
    });
  }, [home, editing, unavailable, hasNearby]);
  const [savedLife, setLife] = useState<LifeItem | null>(null);
  const [clockTick, updateClock] = useState(0);
  useEffect(() => {
    const now = Date.now();
    const midnight = Date.parse(seoulDay(new Date(now+DAY_MS)).date+"T00:00:00+09:00");
    const boundaries = [midnight, weatherTime(weather.observed_at)+3*60*60_000, weatherTime(air?.time)+3*60*60_000];
    for (const item of [...(nearby?.local_events ?? publicSchedule?.local_events ?? []), ...(nearby?.changes ?? []), ...(nearby?.life?.businesses ?? []), ...(savedLife ? [savedLife] : [])]) {
      const milestone=milestoneTime(item);
      if (milestone!=null) boundaries.push(milestone);
      if (item.bid_closes_at) boundaries.push(Date.parse(item.bid_closes_at));
      const {opens,at} = applicationTiming(item);
      if(item.apply_from) boundaries.push(opens ?? Date.parse(item.apply_from+"T00:00:00+09:00"));
      if(item.deadline) boundaries.push(at ?? Date.parse(item.deadline+"T00:00:00+09:00")+86_400_000);
      const waiting=waitlistFor(item);
      if (waiting) boundaries.push(Date.parse(waiting.apply_at),Date.parse(waiting.deadline_at));
      for (const slot of eventSessions(item)) boundaries.push(slot.start);
      if(item.start) boundaries.push(Date.parse(item.start+"T00:00:00+09:00"));
    }
    const next = Math.min(...boundaries.filter(t=>t>now));
    if (next === Infinity) return;
    const advance = () => updateClock(n=>n+1);
    const visible = () => { if (!document.hidden && Date.now() >= next) advance() };
    const timer = setTimeout(advance, Math.min(next-now+10,2_147_000_000));
    document.addEventListener("visibilitychange", visible);
    return () => {clearTimeout(timer);document.removeEventListener("visibilitychange", visible)};
  }, [nearby,publicSchedule,savedLife,clockTick,weather.observed_at,air?.time]);
  const [schoolType,setSchoolType]=useState("전체");
  const [jobFilter,setJobFilter]=useState<JobFilter>("전체");
  const [jobDay,chooseJobDay]=useState("");
  const [jobScope,setJobScope]=useState({regional:false,street:"",map:false});
  const [payView,setPayView]=useState(newPayView);
  const [payChoice,setPayChoice]=useState<PayChoice>();
  // The lazy directory supplies its verified matcher at selection time.
  // Initial map loads do not need the place badge index or the city register.
  const [findOsaekPay,setPayMatcher]=useState<typeof import("@/lib/osaek-pay").findOsaekPay>();
  const [guide,setGuide]=useState<GuideView>({kind:"kiosk"});
  const [sharedId,setSharedId]=useState<string>();
  const selection = {guide,sharedId,payChoice,payView,post,jobFilter,jobDay,jobScope,stopId,pinView,selectedSite, life:savedLife, place:requestedPlace, civic, venueNews:savedVenue, camera,vehicle,healthKind,healthDate,busDate,weatherDate,placeDate,calendar};
  const {sheet, setSheet:openPanel, previous, back, depth, ownsEntry, calendarArticle} = usePanelStack<Sheet, typeof selection>(selection, value => {
    setGuide(value.guide);
    // Pay opens a second sheet after resolving the initial link. Restoring
    // its parent should show the list, not follow the same link again.
    setSharedId(shared?.kind==="pay" ? undefined : value.sharedId);
    setPayView(value.payView);
    setPayChoice(value.payChoice);
    selectPost(value.post);
    setStopId(value.stopId);
    setPinView(value.pinView);
    setSite(value.selectedSite);
    setLife(value.life);
    setPlace(value.place);
    setCivic(value.civic);
    setVenueNews(value.venueNews);
    setCamera(value.camera);
    setVehicle(value.vehicle);
    setHealthDate(value.healthDate);
    setHealthKind(value.healthKind);
    setBusDate(value.busDate);
    setWeatherDate(value.weatherDate);
    setPlaceDate(value.placeDate);
    setCalendar(value.calendar);
    setJobFilter(value.jobFilter);
    chooseJobDay(value.jobDay);
    setJobScope(value.jobScope);
  });
  const servicing=sheet==="local" || sheet==="localDetail";
  const services=useServices(servicing ? guide : undefined,registered ? home : null);
  const selectedStop=sheet==="bus" && stopId ? stops.all.find(s=>s.station_id===stopId) : undefined;
  const busStop=sheet==="bus" && stopId ? selectedStop : mainStop;
  const showBrief=registered && nearHome && !sheet;
  const [arrivalNeeded,setArrivalNeeded]=useState(false);
  const watchStop=sheet==="bus" || (showBrief && arrivalNeeded);
  const bus=useArrivals(watchStop && !busStop?.boarding ? busStop?.station_id : undefined, sheet === "bus");
  const { arrivals, arrivalAt, arrivalStatus } = bus;
  const setSheet = useCallback((next:Sheet|null,hash?:string,mode?:"adopt"|"push") => {
    if (next==="pay") setPayView(newPayView());
    if(!hash?.startsWith("?place=")) setSharedId(undefined);
    if (next==="jobs") {setJobFilter("전체");chooseJobDay("");setJobScope({regional:false,street:"",map:false})}
    if (next!=="news" || !hash) setLinkedEntry(undefined);
    if (isUsageEvent(next) || isDetailMenu(next)) recordUsage(next);
    if (next === "site" && mode==="adopt" &&
      (hash==="#site-osan-station" || hash==="#site-osan-station/tomorrow")) recordUsage("station");
    const route = publicPanel(next) ? publicRoutes[next] : next==="news" ? calendarHash("month") : undefined;
    openPanel(next,hash ?? route,mode);
  }, [openPanel]);
  const showService:ShowService=(kind,from)=>{
    setGuide({kind,from});
    setSheet("local",serviceHash(kind));
  };
  const selectService=(point:string)=>{
    setGuide({...guide,point});
    setSheet("localDetail",serviceHash(guide.kind));
  };
  // The street layer can be tapped before opening the facility directory.
  const selectStreetPad=(id:string)=>{
    setGuide({kind:"yellow",point:id});
    setSheet("localDetail",serviceHash("yellow"));
  };
  const site = sheet === "site" ? selectedSite : undefined;
  const closeSite = useCallback(() => setSheet(null),[setSheet]);
  const savedHome=useCallback(()=>{
    const saved=readHome();
    if (!saved) return null;
    const current=homeCandidate(saved,apartments);
    if (!current.inside) return null;
    // Older versions substituted a pilot label for some manually placed pins.
    const pilot=saved.name===fallback.name && current.name!==saved.name;
    return {...saved,dong:current.dong,...(pilot ? {name:current.name,address:current.address} : {})};
  },[apartments,fallback.name]);
  useEffect(()=>{
    if (!ready) return;
    const sync=()=>{
      const next=savedHome();
      if (next?.lat===home?.lat && next?.lon===home?.lon && next?.name===home?.name &&
          next?.address===home?.address) return;
      setSheet(null);
      setEditing(false);
      setNearHome(true);
      setNearby(null);
      setStopId("");
      setChoice("");
      setFailure(undefined);
      setSaveError(false);
      setPin({lat:fallback.lat,lon:fallback.lon});
      setHome(next);
      setRecenter(n=>n+1);
    };
    const storage=(event:StorageEvent)=>{
      if (event.key===null || event.key===HOME_KEY) sync();
    };
    window.addEventListener("storage",storage);
    window.addEventListener("pageshow",sync);
    return ()=>{
      window.removeEventListener("storage",storage);
      window.removeEventListener("pageshow",sync);
    };
  },[ready,home,savedHome,setSheet,fallback.lat,fallback.lon]);
  useEffect(() => {
    const readSite = (event?:HashChangeEvent) => {
      const route = location.hash;
      const kind=serviceRoute(route);
      if(kind && !ownsEntry()){
        if(!event)history.replaceState(history.state,"",location.pathname);
        setGuide({kind});
        setSheet("local",route,event ? "adopt" : undefined);
        return;
      }
      const panel = routesByHash.get(route);
      if (panel && !ownsEntry()) {
        if (!event) history.replaceState(history.state,"",location.pathname+location.search);
        if (panel==="pins") setPinView("saved");
        setSheet(panel,route,event ? "adopt" : undefined);
        return;
      }
      const cameras=cameraRoute(route);
      if (cameras && !ownsEntry()) {
        if (!event) history.replaceState(history.state, "", location.pathname+location.search);
        const point = route==="#cctv" ? trafficCameras.items[0] : cameras.camera;
        setCamera(point);
        setSheet("cameras",cameraHash(point),event ? "adopt" : undefined);
        return;
      }
      const link=calendarRoute(route);
      if (link && !ownsEntry()) {
        const {entry,...state}=link;
        if (!event) history.replaceState(history.state, "", location.pathname+location.search);
        setCalendar(state);
        setLinkedEntry(entry);
        setSheet("news",route,event ? "adopt" : undefined);
        return;
      }
      const hash = route === "#site-osan-station/tomorrow" ? "#site-osan-station" : route;
      const found = sites.find(item => hash === "#site-" + item.id);
      if (!found || ownsEntry()) return;
      // A #site link from the map already created a history entry. A direct
      // link starts on the facility and adds one in-page route back to the map.
      if (!event) history.replaceState(history.state, "", location.pathname+location.search);
      setSite(found);
      setSheet("site", route, event ? "adopt" : undefined);
    };
    // A deep link must join the same navigation history as an ordinary tap.
    const initial = location.hash;
    let mounted = true;
    const stored=savedHome();
    if(shared && !initial && !ownsEntry() && new URLSearchParams(location.search).has("place")){
      // The first browser Back returns to this map, without re-opening the link.
      history.replaceState(history.state,"",location.pathname);
      const {kind,id}=shared;
      const route="?place="+shareCode(kind,id);
      if(kind==="site"){
        setSite(sites.find(item=>item.id===id));
        setSheet("site",route);
      }else if(kind==="school" || kind==="office"){
        const item=kind==="school" ? schoolMarker(civicMarkers,id) :
          civicMarkers.find(m=>m.id.startsWith("civic:community_center:") && m.label===id);
        if(item){setCivic(item);setSheet("civic",route)}
      }else if(kind==="stop"){
        setStopId(id);
        setSheet("bus",route);
      }else if(shared.place){
        const dist=stored && homeDistance(stored,shared.place);
        setPlace({...shared.place,dist_m:dist!=null && Number.isFinite(dist) ? Math.round(dist) : null});
        setSheet("place",route);
      }else if(Object.hasOwn(serviceInfo,kind)){
        setGuide({kind:kind as Service,point:id});
        setSheet("localDetail",route);
      }else if(kind==="rental" || kind==="academy" || kind==="pay"){
        setSharedId(id);
        setSheet(kind==="rental" ? "rentals" : kind==="academy" ? "academies" : "pay",route);
      }
    }
    if (initial) queueMicrotask(()=>{ if(mounted && location.hash===initial) readSite(); });
    window.addEventListener("hashchange", readSite);
    setHome(stored);
    const goHome = () => {
      setSheet(null);
      setEditing(false);
      setNearHome(true);
      setRecenter(n => n + 1);
      if (!readHome()) setPin({lat: fallback.lat, lon: fallback.lon});
    };
    const showPins=()=>{setPinView("saved");setSheet("pins")};
    window.addEventListener("osan:pins",showPins);
    window.addEventListener("osan:home", goHome);
    setReady(true);
    return () => {
      mounted=false;
      window.removeEventListener("hashchange", readSite);
      window.removeEventListener("osan:pins",showPins);
      window.removeEventListener("osan:home", goHome);
    };
  }, [savedHome, fallback.lat, fallback.lon, setSheet, ownsEntry, shared]);

  const candidate = useMemo(() => {
    const current=homeCandidate(pin, apartments);
    return current.inside && pin.label ? {...current,...pin.label} : current;
  },[apartments,pin]);
  const choosePin = (point:HomePin)=>{
    setSaveError(false);
    setPin(point);
  };
  const position=useHomeLocation(ready && !registered && !sheet && registerMap!=="failed" && (editing ? "edit" : "new"),choosePin);

  // Deep links to a facility and its articles keep the same map centre.
  // The station timetable and campsite booking do not need a calendar fetch.
  const openPost=useCallback((item:MapPost)=>{ selectPost(item);setSheet("post") },[setSheet]);
  const independent=servicing || (publicPanel(sheet) && sheet!=="traffic") || sheet==="merchant" || sheet==="post" || sheet==="bus" || sheet==="place" || sheet==="civic";
  const trafficOpen=sheet==="cameras" || sheet==="traffic";
  const publicSite=(!home || editing) && (sheet==="site" || sheet==="venueItem") ? selectedSite : undefined;
  const publicOpen=(!home || editing) && (sheet==="news" || sheet==="apply" || sheet==="life" || !!publicSite);
  const wantsSchedule=publicOpen && (!publicSite || hasFacilityDetails(publicSite.name));
  useEffect(()=>{
    if (!wantsSchedule) return;
    // A draft pin stays in this browser. The schedule and map directories
    // are citywide feeds that work before any home has been saved.
    return pollJson<PublicSchedule>("/api/calendar",5*60_000,result=>{
      setPublicSchedule(previous=>Array.isArray(result?.local_events) ? result : previous ?? null);
    },60_000);
  },[wantsSchedule,publicRetry]);

  // A direct guide or shared-place visit can work entirely from the public
  // directory. Even on a device with a saved home, defer the private POST.
  const guideOpen=servicing || sheet==="services";
  const publicLanding=!!shared && !!sheet && (sheet==="merchant" ||
    depth===1 && ["site","place","civic","bus","pay","academies","rentals"].includes(sheet));
  const lastNearby=useRef<{home:HomePlace;time:number}|undefined>(undefined);
  useEffect(() => {
    if (!home || editing || guideOpen || publicLanding || serviceRoute(location.hash) || location.hash==="#services") return;
    const recent=lastNearby.current;
    const delay=recent?.home===home ? nearbyDelay(Date.now(),recent.time) : 0;
    return pollNearby<NearbyPayload>(home, payload => {
      lastNearby.current={home,time:Date.now()};
      setFailure(undefined);
      setNearby(payload);
      setPlace(previous => previous && ([...payload.places, ...payload.open_places, ...payload.life_places].find(item => item.kind === previous.kind && item.id === previous.id) ?? previous));
    }, delay, (retry,asOf)=>setFailure({lat:home.lat,lon:home.lon,retry,asOf}),()=>{
      const stored=readHome();
      return stored?.lat===home.lat && stored.lon===home.lon;
    });
  }, [home, editing, guideOpen, publicLanding]);

  const saveHome = () => {
    if (!candidate.inside || registerMap!=="ready" || position.pending || position.error) return;
    const next = { name: candidate.name, address: candidate.address, dong: candidate.dong, lat: candidate.lat, lon: candidate.lon };
    try {
      localStorage.setItem(HOME_KEY, JSON.stringify(next));
      setSaveError(false);
    } catch { setSaveError(true); return; }
    setFailure(undefined);
    setShopCategory("");
    setHome(next);
    setStopId("");
    setChoice("");
    setEditing(false);
    setNearHome(true);
    setNearby(null);
    setRecenter(n => n + 1);
  };

  const openDaily = (section:"health"|"weather"|"bus",date="") => {
    if (section==="health") { setHealthKind("clinic"); setHealthDate(date); }
    else if (section==="bus") { setStopId(mainStop?.station_id ?? "");setBusDate(date); }
    else setWeatherDate(date);
    setSheet(section);
  };
  const showStops=()=>{setPinView("stops");setSheet("pins")};
  const openBus=(id:string)=>{
    setStopId(id);
    setBusDate("");
    setSheet("bus");
  };
  // Direct picks do not emit a hashchange. Entry links and Back restore
  // the sheet separately, without counting an extra station selection.
  const openSite = (site: Site) => {
    if (site.id==="osan-station") recordUsage("station");
    setSite(site);
    setSheet("site","#site-"+site.id);
  };
  const openPlace = (item: NearbyPlace, date="") => {
    setPlaceDate(date);
    setPlace(registered ? item : {...item,dist_m:null});
    setSheet("place");
  };

  const now=new Date();
  const scheduleData=publicOpen ? publicSchedule : nearby;
  const scheduleItems=scheduleData?.local_events && currentEvents(scheduleData.local_events,now);
  const life=currentArticle(savedLife,scheduleItems,now);
  const changes=(nearby?.changes ?? []).filter(item=>changeIsCurrent(item,now));
  const roads=(nearby?.life?.roads ?? []).filter(item=>changeIsCurrent(item,now));
  const lifeItems = [
    ...(scheduleItems ?? []),
    ...(nearby?.life?.programs ?? []),
    ...roads,
    ...(nearby?.life?.businesses ?? []),
    ...(nearby?.life?.waste ?? []),
    ...changes,
  ];
  if (!ready) return <main className="map-page home-page" />;

  const feedPlace = (item:LifeItem) => {
    const caption = item.kind==="business" ? item.dong : item.place || item.dong;
    if (!home || editing) return caption;
    const {rank,distance} = locationMatch(home,item);
    if (rank===2 || !Number.isFinite(distance)) return caption;
    return joinBits([caption, "집에서 직선 "+distanceText(distance)]);
  };
  // Only curated public points have a shareable route. Changing the point
  // replaces the player without adding an intermediate history entry.
  const chooseCamera=(next?:typeof camera)=>{
    // Reselecting the same marker must reveal its video, even after a tab
    // switch paused it. The player key stays stable while it is playing.
    setCamera(next && {...next});
    const route=cameraHash(next);
    if (sheet==="traffic" && next) {
      setSheet("cameras",route);
    } else if (ownsEntry() && sheet==="cameras" && location.hash!==route) {
      history.replaceState(history.state,"",location.pathname+location.search+route);
    }
  };
  const replaceCalendar=(state:CalendarState)=>{
    const hash=calendarPath(state,seoulDay(now).date);
    if (ownsEntry() && location.hash!==hash) history.replaceState(history.state,"",location.pathname+location.search+hash);
  };
  const selectCalendar=(state:CalendarState)=>{
    setLinkedEntry(undefined);
    setCalendar(state);
    replaceCalendar(state);
  };
  const changeView=(view:CalendarView,day?:string)=>{
    const panel=document.querySelector<HTMLElement>(".calendar-sheet");
    if(panel)panel.scrollTop=0;
    selectCalendar({...calendar,view,...(day ? {group:"all" as const,date:day,periodDay:true} : {})});
    if (day) requestAnimationFrame(()=>{
      panel?.querySelector<HTMLButtonElement>('.calendar-switch button[aria-pressed="true"]')?.focus({preventScroll:true});
    });
  };
  const calendarTabs=sheet==="news" && <div role="group" aria-label="일정·공지" className="calendar-switch">
      {([["month","일정 달력"],["periods","장기 행사"],["notices","공지·소식"]] as const).map(([view,label])=>
        <button type="button" key={view} aria-pressed={calendar.view===view} onClick={()=>changeView(view)}>{label}</button>)}
    </div>;
  const expiredChange=life && (life.kind==="change" || life.kind==="road") && !changeIsCurrent(life,now);
  const article=(sheet === "life" || sheet === "venueItem") && savedLife ? (
    !life ? <p role="status">일정이 끝났거나 공지가 변경되었어요. 목록에서 최신 안내를 확인해 주세요.</p> :
    expiredChange ? <>
      <h2 className="article-title"><SheetIcon name={lifeIcon(life)} /><span>{life.bid_closes_at ? life.title : "지난 사업 안내"}</span></h2>
      {life.bid_closes_at && <p className="small muted">{lifeWhen(life,now)}</p>}
      <p role="status">{life.bid_closes_at ? "공고가 마감됐어요. 이후 일정은 관리사무소 안내를 확인하세요." : "계획이 달라졌을 수 있어요. 현재 일정과 통행 안내는 담당 부서에서 확인해 주세요."}</p>
      {life.url && safeHttpUrl(life.url) && <a href={life.url} rel="noreferrer" target="_blank">{referenceLabel(life.url)} ↗</a>}
    </> :
    <>
      <h2 className="article-title"><SheetIcon name={lifeIcon(life)} /><span>{courseTitle(life)}</span></h2>
      <p className="small muted date-lines">{joinBits([
        life.event_booking && life.event_label ? lifeWhen(life,now).replace(life.event_label+" ","") : lifeWhen(life,now),
        life.community_term ? "" : life.kind === "business" ? life.dong : life.place && life.title.includes(life.place) ? "" : life.place || life.dong,
      ])}</p>
      {calendarArticle
        ? <CalendarArticle source={scheduleItems?.find(row=>row.id===life.id) ?? life}
            item={life} state={calendar} now={now} ownsEntry={ownsEntry}
            refresh={()=>updateClock(t=>t+1)}
            move={(item,state)=>{setLife(item);setCalendar(state)}}/>
        : <LifeContent item={life}/>}
      {life.address ? <p className="small muted">{life.address}</p> : null}
      {life.affected && <p className="small"><strong>영향을 받는 주민</strong><br />{life.affected}</p>}
      {life.comment_how ? <p className="small">{life.comment_how}</p> : null}
      {(life.positions ?? []).map((position, index) => (
        <p key={index} className="small">
          <strong>{joinBits([position.who, position.stance])}</strong>
          <br />{position.reason}
          {position.url && safeHttpUrl(position.url) && position.url !== life.url &&
            !life.positions.slice(0, index).some(other => other.url === position.url) &&
            <><br /><a href={position.url} rel="noreferrer" target="_blank">{referenceLabel(position.url)} ↗</a></>}
        </p>
      ))}
    </>
  ) : null;

  const retrySchedule=()=>{invalidateJson("/api/calendar");setPublicSchedule(undefined);setPublicRetry(n=>n+1)};
  const schedule=sheet==="news" && (scheduleItems || (!linkedEntry && calendar.view==="notices")
    ? <EventCalendar safetyEnabled={safetyEnabled} state={calendar} showPeriods={day=>changeView("periods",day)}
        showApplications={()=>setSheet("apply",undefined,"push")}
        items={home && !editing ? orderForHome(home,scheduleItems ?? []) : scheduleItems ?? []}
        regional={scheduleData?.events}
        select={selectCalendar} linkedEntry={linkedEntry}
        open={(item,day,alternative)=>{
          // A "next event" row can have a different day from the grid.
          // Keep the actual selection with the article and the grid with Back.
          const state=alternative ?? {...calendar,date:day ?? calendar.date ?? seoulDay(now).date};
          replaceCalendar(calendar);
          setCalendar(state);
          setLife(item);
          setSheet("life",calendarPath(state,seoulDay(now).date,item.id));
        }} location={feedPlace}/>
    : publicOpen && publicSchedule===null
      ? <div className="nearby-outage" role="status">일정을 불러오지 못했어요.
          <button type="button" className="nearby-retry" onClick={retrySchedule}>다시 시도</button>
        </div>
      : !unavailable && <p role="status">행사와 공지를 불러오고 있어요.</p>);

  const applications=sheet==="apply" && <>
      <button className="jobs-entry" type="button" onClick={()=>setSheet("jobs")}>
        <Image src="/clay/briefcase.webp" alt="" width={40} height={40} unoptimized/><span><strong>오산 일자리</strong><small>공공·민간 채용 · 근무지 지도 · 마감 달력</small></span><span aria-hidden="true">›</span>
      </button>
      <button className="benefits-entry" type="button" onClick={()=>setSheet("benefits")}>
        <SheetIcon name="welfare"/><span><strong>생활 혜택</strong><small>어린이집 지원 · 주차비 감면 · 시민안전보험</small></span><span aria-hidden="true">›</span>
      </button>
      {scheduleItems
        ? <ApplicationList items={scheduleItems} now={now} location={feedPlace}
          icon={item=><SheetIcon name={lifeIcon(item)}/>} open={(item,linked)=>{
            setLife(item);
            if (!linked) {setSheet("life");return}
            const state:CalendarState={view:"notices"};
            setCalendar(state);
            setSheet("life",calendarPath(state,seoulDay(now).date,item.id));
          }}/>
        : publicOpen && publicSchedule===null
          ? <div className="nearby-outage" role="status">모집 일정을 불러오지 못했어요.
              <button type="button" className="nearby-retry" onClick={retrySchedule}>다시 시도</button>
            </div>
          : !unavailable && <p role="status">모집 일정을 불러오고 있어요.</p>}
      {registered && !!nearby?.life?.programs.length && <>
        <h3>오산시 지원 제도</h3>
        {nearby.life.programs.map(item => (
          <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
            <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
            {item.brief && <span className="small muted">{item.brief}</span>}
          </button>
        ))}
      </>}
      <BusinessSupport />
    </>;
  const previousLabel = previous && ({
    services:"생활시설 지도",local:guide.map?"시설 지도":"시설 목록",localDetail:"장소 안내",
    pay:"오색전 가맹점", merchant:"가맹점 위치", schools:"오산 학교", academies:"학원·교습소", benefits:"생활 혜택", rentals:"공구·공간 대여", jobs:"오산 일자리", today:"생활편의", site:"시설 안내", weather:"날씨", apply:"일자리·지원", news:"일정·공지", changes:"공사·개발",
    vehicle:"버스 위치", health:"병의원·약국", bus:"버스", traffic:"도로 상황·CCTV", venue:"소식 목록", place:"이전 장소",
    cameras:"CCTV", civic:"시설 안내", life:"이전 소식", venueItem:"소식", pins:"우리집 고정 장소", officials:"시정·의정", videos:"오산 영상", post:post?.video?"동네 영상":"동네 글",
  })[previous];
  // When a return action exists it gets its own row above the title.
  const inlineClose=!previousLabel && (sheet==="weather" ||
    (!unavailable && ((sheet==="bus" && busStop) || (sheet==="place" && place))))
    ? <button className="sheet-close" type="button" onClick={closeSite}>닫기</button> : null;
  const resetChoice=()=>setChoice("");
  const pinPanel=sheet==="pins" && <HomePins pins={pins} view={pinView} home={registered}
    setView={next=>{
      setPinView(next);
      document.querySelector(".pin-sheet")?.scrollTo(0,0);
    }}
    all={stops.all} stopError={stops.failed} retryStops={stops.retry}
    places={pinPlaces} civics={civicMarkers} resetStop={resetChoice}
    choosePlace={openPlace} chooseStop={s=>openBus(s.station_id)}
    chooseSite={openSite}
    chooseCivic={m=>{setCivic(m);setSheet("civic")}}/>;
  const busPanel=sheet==="bus" && <StopDetails key={busDate} initialDate={busDate} data={bus} stop={busStop} closeButton={inlineClose}
    all={stops.all} home={registered} pins={pins} onPin={resetChoice}
    select={s=>{
      setStopId(s.station_id);
      if (registered && s.dist_m<=HOME_RADIUS_M) setChoice(s.station_id);
    }}/>;
  const missingPlace=sheet==="place" && requestedPlace && !place &&
    <p role="status">현재 병의원·약국 명부에서 이 장소를 찾을 수 없어요.</p>;
  const placePanel=(articles?:LifeItem[])=>sheet==="place" && place && <PlaceDetails key={place.kind+":"+place.id+":"+placeDate+":"+(isMedicalPlace(place)?place.checked_at:"")} showService={showService} videos={videos} place={place}
    icon={markerImage(place)} initialDate={placeDate}
    news={articles?.length ? {items:articles,content:<VenueArticles items={articles} open={openArticle}/>} : undefined}
    pinControl={<>{place.kind!=="shop" && <PinButton key={place.id} id={placeKey(place)} name={place.name} pins={pins}/>}{inlineClose}</>}/>;
  const civicPanel=sheet==="civic" && civic && <CivicPlacePanel showService={showService} marker={civic} home={registered?home:null} pins={pins}/>;
  const openVideoPlace=(item:PlaceVideo)=>{
    const site=sites.find(s=>s.id===item.video.site);
    if(site){openSite(site);return}
    // A library can be outside the saved home's radius. Use its public
    // record in that case. OpeningHours reads the same branch calendar.
    const {name,lat,lon}=item;
    const branch=municipalEntries(name).main;
    const distance=homeDistance(origin,item);
    openPlace(pinPlaces.find(p=>p.kind==="library" && p.name===name) ?? {
      id:name,name,lat,lon,kind:"library",addr:item.video.libraryAddress ?? "",tel:branch?.phone,
      open:null,closing_soon:false,closes_at:null,dist_m:Number.isFinite(distance)?Math.round(distance):null,
      source:"오산시 도서관 자료실 운영시간",checked_at:branch?.checkedAt ?? "",
    });
  };
  const pickedMerchant=sheet==="merchant" ? payChoice : undefined;
  const merchant=pickedMerchant?.awaitingCheck ? undefined : pickedMerchant;
  // Reuse a real medical or retail model only for a single, verified
  // name/building match in the immediate vicinity. Never bind by name alone.
  const links=merchant?.labels.map(({shop,caption})=>{
    const point=shop.point;
    if (!point || shop.multiple || shop.name!==caption || !findOsaekPay) return;
    const verified=findOsaekPay(shop.name,shop.address);
    if (!verified) return;
    const nearby=(p:{lat:number|null;lon:number|null})=>p.lat!=null && p.lon!=null &&
      haversineM(point.lat,point.lon,p.lat,p.lon)<=150;
    const medical=pinPlaces.filter(p=>(p.kind==="clinic" || p.kind==="pharmacy") && nearby(p) &&
      findOsaekPay(p.name,p.addr)===verified);
    const shops=sites.filter(s=>["grocery","vet","mart"].includes(s.model) && nearby(s) &&
      findOsaekPay(s.name,s.address)===verified);
    if (medical.length+shops.length!==1) return;
    const place=medical[0], site=shops[0];
    return place ? {key:place.id,label:place.kind==="clinic" ? "진료시간·연락처" : "영업시간·연락처",visit:()=>openPlace(place)} :
      {key:site.name,label:"장소 상세",visit:()=>openSite(site)};
  });
  const linked=merchant && links?.[merchant.labels.indexOf(merchant.focus)];
  const payMarkers:HomeMarker[]=merchant?.labels.flatMap(({shop,caption},i)=>shop.point ? [{
    id:"pay:"+i,kind:"shop" as const,label:caption,image:"",venue:true,lat:shop.point.lat,lon:shop.point.lon,
    modelId:links?.[i]?.key,
  }] : []) ?? [];
  const guideMenu=<ServiceMenu open={showService}/>;
  const showAllServices=()=>setSheet("services");
  const changeGuide=(patch:Partial<GuideView>)=>{
    if (patch.kind && ownsEntry()) history.replaceState(history.state,"",location.pathname+serviceHash(patch.kind));
    setGuide({...guide,...patch});
  };
  const viewServiceList=()=>previous==="local" ? back() : showService(guide.kind,guide.from);
  const serviceTitle=servicing && !previousLabel &&
    <button type="button" className="sheet-back" onClick={guide.point ? viewServiceList : showAllServices}>
      {guide.point ? "시설 목록" : "생활시설 전체"}
    </button>;
  const publications=sheet==="services" ? guideMenu :
    servicing ? <LocalServices view={guide} result={services} change={changeGuide} choose={selectService}
      list={viewServiceList} menu={previousLabel ? showAllServices : undefined}/> :
    sheet==="pay" || pickedMerchant ?
    <OsaekDirectory sharedId={sharedId} home={registered ? home : null} choice={pickedMerchant} refreshChoice={setPayChoice} view={payView} linked={linked}
      choose={(item,matcher)=>{
        setPayMatcher(()=>matcher);
        setPayChoice(item);
        setSheet("merchant");
      }}/> :
    sheet==="schools" ?
    <Schools home={registered?home:null} type={schoolType} change={setSchoolType}
      academies={()=>setSheet("academies")} open={name=>{
        const point=schoolMarker(civicMarkers,name);
        if (!point) return;
        setCivic(point);
        setSheet("civic");
      }}/> :
    sheet==="academies" ? <Academies sharedId={sharedId}/> : sheet==="benefits" ? <Benefits/> : sheet==="rentals" ? <RentalDirectory sharedId={sharedId}/> : sheet==="jobs" ? <Jobs filter={jobFilter} change={setJobFilter} day={jobDay} chooseDay={chooseJobDay} scope={jobScope} setScope={setJobScope}/> : sheet==="videos" ? <VideoIndex videos={videos} section={videoSection} select={setVideoSection} open={openVideoPlace} retry={retryVideos}/> :
    sheet==="officials" ? <CivicFeed titled/> : sheet==="post" && post ? <LocalPost post={post} posts={posts} videos={videos} retry={retryVideos} open={openVideoPlace} onVideos={()=>setSheet("videos")}/> : null;
  const educationSheet=sheet==="schools" || sheet==="academies" ||
    (sheet==="civic" && civic?.id.startsWith("civic:school:"));
  const sheetClass=servicing ? " services-sheet"+(guide.point?" services-detail":guide.map?" services-map":"") :
    sheet==="services" ? " services-menu" : sheet==="pay"?" pay-sheet":sheet==="merchant"?" merchant-sheet":educationSheet?" education-sheet":sheet==="jobs"?" jobs-sheet":sheet==="bus"?" bus-sheet":sheet==="pins"?" pin-sheet":sheet==="officials"?" civic-sheet":"";
  const inlineCameraClose = sheet==="cameras" && !previousLabel ? closeSite : undefined;
  const trafficPanel = trafficOpen && <Traffic feed={roadFeed} cameras={sheet==="cameras"} camera={camera}
    onCamera={chooseCamera} closeCamera={inlineCameraClose}/>;
  const currentTab=sections.find(({id})=>id===sheet);
  const heading=sheet==="services" ? <h2>생활시설 지도</h2> : sheet==="traffic" ? <h2>도로 상황·CCTV</h2>
    : sheet==="pins" ? <h2><PinIcon filled/>우리집 고정 장소</h2>
    : sheet==="health" ? <h2><SheetIcon name="clinic"/>집 근처 병의원·약국</h2>
    : currentTab && sheet!=="news" ? <h2><SheetIcon name={currentTab.icon}/>{sheet==="officials" ? "오산시장·국회의원·시의회 활동" : currentTab.label}</h2>
    : null;
  const panelHeading=!previousLabel && (serviceTitle || heading);
  const selectedPlace = sheet==="place" && place && !(place.kind==="shop" && isDining(place))
    ? pinPlaces.find(p=>p.kind===place.kind && p.id===place.id) ?? place : undefined;
  const activeMarker = servicing ? services.point?.id : merchant?.labels.length ? "pay:"+merchant.labels.indexOf(merchant.focus) :
    sheet==="bus" && busStop ? stopKey(busStop) :
    sheet==="cameras" && camera ? "camera:"+camera.id :
    sheet==="place" ? place?.id : sheet==="civic" ? civic?.id : undefined;
  const selectPlaceMarker=(marker:HomeMarker)=>{
    if (servicing && marker.service) {selectService(marker.id);return}
    if (marker.service==="yellow") {selectStreetPad(marker.id);return}
    if (merchant && marker.id.startsWith("pay:")) {
      const focus=merchant.labels[Number(marker.id.slice(4))];
      if (focus && focus!==merchant.focus) {
        setPayChoice({...merchant,focus});
        setSheet("merchant");
      } else document.querySelector<HTMLElement>(".merchant-sheet")?.focus({preventScroll:true});
      return;
    }
    if (marker.kind==="stop" && marker.id.startsWith("stop:")) openBus(marker.id.slice(5));
    else if (marker.id.startsWith("camera:")) {
      chooseCamera(trafficCameras.items.find(item=>"camera:"+item.id===marker.id));
    } else if (marker.id.startsWith("civic:")) {
      setCivic(marker);
      setSheet("civic");
    } else if (marker.place) openPlace(marker.place);
  };
  const openArticle = (item:LifeItem) => { setLife(item);setSheet("venueItem"); };
  if (publicSite) {
    const groups=groupVenueNews(scheduleItems ?? [],[],[],[publicSite]);
    const articles=[...groups.values()].find(group=>group.venue && group.name===publicSite.name)?.items;
    return <main className="map-page home-page">
      <CityMap variant="home" activeId={publicSite.name} markers={[...civicMarkers,...stops.markers]} onMarker={selectPlaceMarker} roadFeed={roadFeed} focus={publicSite} preview={publicSite} busMode="off" {...mapWeather} />
      {sheet==="site" ?
        <SitePanel showService={showService} videos={videos} pins={pins} onBack={back} previous={previousLabel} key={publicSite.id} site={publicSite} onClose={closeSite} articles={articles} openArticle={openArticle}
          retrySchedule={wantsSchedule && publicSchedule===null ? retrySchedule : undefined}/>
        : <section className="home-sheet detail-sheet" aria-label="시설 일정 상세">
          <div className="panel-actions">
            <button className="sheet-back" type="button" onClick={back}>‹ {publicSite.name}</button>
            <button className="sheet-close" type="button" onClick={closeSite}>닫기</button>
          </div>
          {article}
        </section>}
    </main>;
  }

  if (!home || editing) {
    const eventPoint=sheet==="life" && life?.kind==="event" && life.lat!=null && life.lon!=null
      ? {lat:life.lat,lon:life.lon} : undefined;
    const stopDist = stops.all.find(stop=>!stop.boarding)?.dist_m;
    const clinicDist = pinPlaces.find(p=>p.kind==="clinic")?.dist_m ?? candidate.clinic;
    const libraryDist = pinPlaces.find(p=>p.kind==="library")?.dist_m ?? candidate.library;
    const aroundPin=pinPlaces.filter(item=>(item.dist_m ?? Infinity)<=HOME_RADIUS_M);
    const picking=!independent && !trafficOpen && !publicOpen;
    const registerMarkers: HomeMarker[] = [
      ...payMarkers,
      ...placeMarkers(mapPlaces({places:aroundPin,open_places:aroundPin.filter(p=>p.open),life_places:[]}),selectedPlace),
      ...civicMarkers,
      ...stops.markers,
    ];
    const registerPreview = servicing ? services.preview : merchant ? merchant.focus.shop.point : sheet==="bus" ? busStop : selectedPlace?.lat!=null && selectedPlace.lon!=null
      ? {lat:selectedPlace.lat,lon:selectedPlace.lon} : sheet==="civic" ? civic : null;
    return (
      <main className="map-page home-page register-page" data-picking={picking}>
        <div className="register-map" onPointerDownCapture={e=>{
          if (e.target instanceof Element && e.target.closest(".map-wrap")) position.cancel();
        }}>
        {picking && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
        {picking && registerMap!=="failed" &&
          <HomeFinder key={editing ? "edit" : "new"} apartments={apartments} select={choosePin} position={position}/>}
        {picking && registerMap==="ready" && <span aria-hidden="true" className="home-clay-marker home home-target">
          <Image unoptimized width={42} height={42} alt="" src={clayIcon("home")}/>
        </span>}
        <CityMap key={mapAttempt} onMapState={setRegisterMap} onMedical={setMedical} roadFeed={roadFeed} variant="register" recenter={recenter} focus={pin} registrationPick={pin.source ? pin : undefined} busMode="off" {...mapWeather}
          localPosts={sheet ? undefined : posts} placeVideos={videos} onPost={openPost}
          markers={servicing ? services.markers : trafficOpen ? [...cameraMarkers,...stops.markers] : registerMarkers}
          onCenterChange={!picking ? undefined : point=>{
            position.cancel();
            if (Math.abs(point.lat-pin.lat)+Math.abs(point.lon-pin.lon)>1e-9) choosePin(point);
          }}
          preview={registerPreview ?? (trafficOpen ? (sheet==="cameras" && camera) || pin : !picking ? eventPoint ?? pin : undefined)}
          activeId={activeMarker ?? (eventPoint ? life?.place : undefined)}
          onMarker={selectPlaceMarker}/>
        </div>
        {independent ? <section className={"home-sheet detail-sheet"+sheetClass} key={sheet+String(depth)} aria-label="상세 안내">
          {!inlineClose && <div className="panel-actions">
            {panelHeading}
            {previousLabel && <button className="sheet-back" type="button" onClick={back}>‹ {previousLabel}</button>}
            <button type="button" className="sheet-close" onClick={closeSite}>닫기</button>
          </div>}
          {previousLabel && heading}{busPanel}{pinPanel}{missingPlace}{placePanel()}{civicPanel}{publications}
        </section> : publicOpen ?
          <section className={sheet==="news" ? "home-sheet detail-sheet calendar-sheet dock-sheet public-schedule" : "home-sheet detail-sheet"}
            key={sheet+String(depth)} aria-label={sheet==="news"?"일정·공지":"상세 안내"}>
            <div className="panel-actions">
              {calendarTabs}{panelHeading}
              {sheet!=="news" && previousLabel && <button type="button" className="sheet-back" onClick={back}>‹ {previousLabel}</button>}
              <button className="sheet-close" type="button" onClick={()=>setSheet(null)}>닫기</button>
            </div>
            {previousLabel && heading}
            {sheet==="news" && calendar.view==="month" && <button type="button" className="today-row" onClick={()=>setSheet("schools")}>
              <span><SheetIcon name="school"/>학교별 일정·급식·시간표 ›</span>
            </button>}
            {schedule}
            {applications}
            {article}
          </section> : trafficOpen ?
          <section className="home-sheet detail-sheet" key={sheet} aria-label="교통 정보">
            {!inlineCameraClose && <div className="panel-actions">
              {panelHeading}
              {previousLabel && <button className="sheet-back" type="button" onClick={back}>‹ {previousLabel}</button>}
              <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
            </div>}
            {trafficPanel}
          </section> :
        <section className="home-sheet register-sheet">
          {registerMap==="failed" ? <p role="alert">지도를 불러오지 못했어요. 지도가 열리면 집 위치를 다시 확인해 주세요.</p> : <>
            <div aria-live="polite" aria-atomic="true" className="register-preview">
              <div className="home-title">
                <strong>{candidate.name}</strong>
                <span>{candidate.dong}</span>
              </div>
              {candidate.address && <p className="small muted">{candidate.address}</p>}
              <p className="pin-help" data-error={!!position.error || !candidate.inside}>
                {position.pending ? "기기에서 현재 위치를 찾고 있어요." : position.error ||
                  (registerMap==="loading" ? "지도를 불러오고 있어요." :
                    !candidate.inside ? "오산시 안으로 지도를 옮겨 주세요." :
                    pin.source==="gps" ? (pin.accuracy ? "예상 오차 "+pin.accuracy+"m · " : "현재 위치 · ")+"집 위치에 맞춰 지도를 움직여 주세요." :
                    pin.source==="search" ? "대표 위치예요. 지도를 움직여 집 위치를 조정하세요." :
                    "지도를 움직여 집 아이콘을 우리집에 맞춰 주세요.")}
              </p>
            </div>
            {candidate.inside && <div className="dist-row" aria-label="가까운 시설까지 직선거리">
              {stopDist != null && <span>버스 {stopDist}m</span>}
              {clinicDist != null && <span>병원 {clinicDist}m</span>}
              {libraryDist != null && <span>도서관 {libraryDist}m</span>}
            </div>}
            <p className="small muted register-privacy">집은 이 기기에 저장해요. 저장 후 주변 안내에 쓸 좌표를 앱 서버로 보내요.</p>
            {saveError && <p role="alert">저장할 수 없어요. 브라우저에서 사이트 데이터 저장을 허용해 주세요.</p>}
          </>}
          <div className="register-actions">
            {editing && <button type="button" className="edit-house" onClick={()=>{
              setEditing(false); setNearHome(true); setRecenter(n=>n+1);
            }}>취소</button>}
            {!editing && <button type="button" className="visitor-services" onClick={showAllServices}>
              <SheetIcon name="community_center"/>생활시설 지도
            </button>}
            {registerMap==="failed"
              ? <button className="home-save" type="button" onClick={()=>{
                  setRegisterMap("loading");
                  setMapAttempt(n=>n+1);
                }}>지도 다시 불러오기</button>
              : <button className="home-save" type="button" onClick={saveHome} disabled={position.pending || !!position.error || !candidate.inside || registerMap!=="ready"}><SheetIcon name="home"/>{editing ? "이 위치로 변경" : "집 등록"}</button>}
            {!editing && <nav className="visitor-links" aria-label="집 등록 없이 둘러보기">
              <button className="calendar-open" type="button" onClick={()=>{setCalendar({view:"month"});setSheet("news")}}>
                <SheetIcon name="today"/>일정·공지
              </button>
              <button className="jobs-open" type="button" onClick={()=>setSheet("jobs")}><SheetIcon name="briefcase"/>일자리</button>
              <button className="pay-open" type="button" onClick={()=>setSheet("pay")}><span aria-hidden="true" className={payStyle.card}/>오색전</button>
              <button className="civic-open" type="button" onClick={()=>setSheet("officials")}>
                <SheetIcon name="assembly"/>시정·의정
              </button>
              <button className="video-open" type="button" onClick={()=>setSheet("videos")}><SheetIcon name="event"/>오산 영상</button>
            </nav>}
          </div>
        </section>}
      </main>
    );
  }

  const openPlaces = nearby?.open_places ?? [];
  // Nearby recommendations stop at 900 m. Use the same citywide branch IDs
  // as the library meshes, including closed branches, before grouping news.
  const libraries = pinPlaces.filter(p=>p.kind==="library");
  const mapDirectory = [...mapPlaces(nearby).filter(p=>p.kind!=="library"), ...libraries];
  const markers: HomeMarker[] = [
    { id: "home", kind: "home", lat: home.lat, lon: home.lon, label: "", image: clayIcon("home") },
    ...placeMarkers(mapDirectory,selectedPlace),
    ...stops.markers,
  ];
  for (const point of civicMarkers) {
    if (!markers.some(marker=>marker.image===point.image && haversineM(marker.lat,marker.lon,point.lat,point.lon)<3))
      markers.push({...point});
  }
  const today = seoulDay(new Date()).date;
  const venueGroups = groupVenueNews(lifeItems.filter(item => item.kind !== 'business' || !isDining(item)), markers, [
    ...openPlaces, ...(nearby?.places ?? []), ...(nearby?.life_places ?? []),
  ], sites);
  const venueNews=currentVenue(savedVenue,venueGroups,!!scheduleItems,now);
  const siteArticles = site && [...venueGroups.values()].find(group=>group.venue && group.name===site.name)?.items;
  const venueCivic = venueNews && markers.find(m=>m.label===venueNews.name && m.id.startsWith("civic:"));
  const venueWork=venueCivic && workAt(venueCivic.label,today);
  const venueArticles=venueNews?.items.filter(item=>changeIsCurrent(item,now) && !(venueWork && item.url===venueWork.work.url));
  const venuePlace = venueNews && [...libraries, ...openPlaces, ...(nearby?.places ?? []), ...(nearby?.life_places ?? [])]
    .find(p => p.name===venueNews.name && p.lat===venueNews.lat && p.lon===venueNews.lon);
  for (const marker of markers) {
    if (marker.kind !== "life" && marker.kind !== "library") continue;
    const notices = venueGroups.get(marker.id)?.items;
    const count = facilityCount(marker.label, today, notices) + (notices?.length ?? 0);
    if (count) marker.newsCount = count;
  }
  for (const [id, group] of venueGroups) {
    if (markers.some(m=>m.id===id)) continue;
    markers.push({
      id, kind: "event", lat: group.lat, lon: group.lon,
      newsCount: group.items.length + facilityCount(group.name, today, group.items), venue: group.venue,
      label: group.name, image: clayIcon("news"),
    });
  }
  markers.push(...payMarkers);
  const onMarker = (marker: HomeMarker) => {
    if(servicing && marker.service) {selectService(marker.id);return}
    if (marker.service==="yellow") {selectStreetPad(marker.id);return}
    if (marker.kind==="bus" && marker.vehicle) {
      const {id,route_id,route_no,is_village} = marker.vehicle;
      setVehicle({id,route_id,route_no,is_village});
      setSheet("vehicle");
      return;
    }
    if (marker.kind === "home") {
      setPinView("saved");setSheet("pins");
      return;
    }
    if (marker.kind==="library" && marker.place) { openPlace(marker.place); return; }
    const news = venueGroups.get(marker.id);
    if (news) {
      setVenueNews({...news,markerId:marker.id});
      setSheet("venue");
      return;
    }
    if (marker.kind === "bus") { openDaily("bus"); return; }
    selectPlaceMarker(marker);
  };
  const projects=sheet==="changes"
    ? orderForHome(home,[...changes,...roads].filter(item=>!replacedWorkIds.has(item.id))) : [];
  const businesses=sheet==="today"
    ? orderForHome(home,(nearby?.life?.businesses ?? []).filter(item=>!applicationTiming(item,now).expired)) : [];
  const localRows=(items:LifeItem[])=>items.map(item=>
    <button key={item.id} data-entry={item.id} className="today-row story-row" type="button"
      onClick={event=>{event.currentTarget.focus({preventScroll:true});setLife(item);setSheet("life")}}>
      <SheetIcon name={lifeIcon(item)}/><strong>{item.title}</strong>
      <span className="small muted date-lines">{joinBits([
        item.kind==="change" ? lifeWhen(item,now) || item.affected : lifeWhen(item,now),feedPlace(item),
      ])}</span>
    </button>);
  const plans=projects.filter(item=>!item.bid_closes_at);
  const bids=projects.filter(item=>item.bid_closes_at);
  const preview = servicing ? services.preview : merchant?.focus.shop.point ?? site ?? (sheet==="bus" ? busStop : sheet === "cameras" ? camera ?? home :
    (sheet === "life" || sheet === "venueItem") && life?.lat != null && life.lon != null && life.kind==="event"
      ? {lat:life.lat,lon:life.lon} :
    selectedPlace?.lat!=null && selectedPlace.lon!=null ? {lat:selectedPlace.lat,lon:selectedPlace.lon} :
    sheet === "civic" ? civic ?? undefined : sheet === "venue" ? venueNews ?? undefined : undefined);
  const siblings = !place || place.lat == null || place.lon == null ? [] :
    (place.kind === "shop" ? shops : place.kind==="library" ? libraries : health)?.flatMap(item =>
      item.kind !== place.kind || item.id === place.id || item.lat == null || item.lon == null ||
      (place.kind === "shop" && isDining(place) !== isDining(item)) ? [] :
        [{item, distance:haversineM(place.lat!,place.lon!,item.lat,item.lon)}])
      .filter(({distance})=>distance <= 2000).sort((a,b)=>a.distance-b.distance).slice(0,4) ?? [];
  return (
    <main className="map-page home-page">
      {showBrief && <div className="home-top">
        <div className="home-chip">
          <Image unoptimized width={38} height={38} src={clayIcon("home")} alt="" />
          <span>
            <strong>{home.name}</strong>
            <em>{home.dong}</em>
          </span>
          <button className="edit-house" type="button" onClick={() => {
            choosePin({lat:home.lat,lon:home.lon,label:{name:home.name,address:home.address}});
            setSheet(null);
            setEditing(true);
            setRecenter(n => n + 1);
          }}>집 위치 변경</button>
        </div>
      </div>}
      <div hidden={!showBrief}><DailyBrief onArrivalNeeded={setArrivalNeeded}
        stopNo={mainStop?.station_no} example={mainStop?.directionExamples?.[0]}
        other={otherPlatform(stops.all,mainStop,pins)} onOther={openBus}
        stopAlternatives={stops.all.filter(s=>!s.boarding && s.dist_m<=HOME_RADIUS_M).length}
        onStops={showStops}
        weather={weather} air={air} loaded={Boolean(nearby)} stop={mainStop?.name} stopDirection={mainStop?.direction}
        routeNumbers={mainStop?.routes.map(route => route.route_no)} stopDistance={mainStop?.dist_m}
        arrival={arrivals[0]} arrivalAt={arrivalAt} arrivalStatus={arrivalStatus}
        home={home} places={health} events={lifeItems} onSheet={setSheet} onDay={openDaily}
        failure={unavailable && {pending:unavailable.pending, retry:retryNearby, previous:!!snapshot}}
        onEvent={item => { setLife(item); setSheet("life"); }}
      /></div>
      <CityMap
        onMedical={setMedical}
        localPosts={sheet ? undefined : posts} placeVideos={videos} onPost={openPost}
        variant="home"
        recenter={recenter}
        onHomeFocus={setNearHome}
        preview={preview}
        roadFeed={roadFeed}
        focus={home}
        {...mapWeather}
        busMode={sheet && sheet!=="vehicle" && sheet!=="bus" ? "off" : "nearby"} onVehicles={setVehicles}
        nearbyRoutes={platformRoutes(busStop)}
        markers={servicing ? services.markers : trafficOpen ? [...cameraMarkers,...stops.markers] : markers}
        activeId={activeMarker ?? site?.name ?? (sheet==="venue" ? venueCivic?.id ?? venuePlace?.id ?? savedVenue?.markerId : undefined)}
        onMarker={onMarker}
      />
      {site && <SitePanel showService={showService} videos={videos} pins={pins} key={site.id} site={site} onClose={closeSite} onBack={back} previous={previousLabel} articles={siteArticles} openArticle={openArticle} />}
      {!sheet && !site && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
      {!site && (!sheet || currentTab) && <nav className="home-dock" aria-label="동네 정보">
        {sections.map(({ id, label, icon }) => (
          <button key={id} data-section={id} type="button" aria-pressed={sheet === id} aria-expanded={sheet===id} onClick={() => {
            if (id===previous && sheet!==id) { back(); return; }
            if (id==="news" && sheet!==id) setCalendar({view:"month"});
            setSheet(sheet === id ? null : id);
          }}>
            <Image unoptimized src={clayIcon(icon)} alt="" width={36} height={36} draggable={false} />{label}
          </button>
        ))}
      </nav>}

      {!site && sheet ? (
        <section key={sheet+depth} data-panel={sheet} aria-label="상세 안내" className={`home-sheet detail-sheet${currentTab ? " dock-sheet" : ""}${sheet === "news" ? " calendar-sheet" : ""}${sheetClass}`}>
          {!inlineCameraClose && !inlineClose && <div className="panel-actions">
            {calendarTabs}{panelHeading}
            {previousLabel && !(sheet==="news" && previous==="news") && <button type="button" className="sheet-back" onClick={back}>‹ {previousLabel}</button>}
            <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
          </div>}
          {unavailable && ["health","today","place","apply","news","changes","bus","life","venue","venueItem"].includes(sheet) && (
            <div className="nearby-outage" role="status">
              <span>{nearby ? (unavailable.asOf ? formatDateTime(unavailable.asOf) + "에 받은 주변 정보예요." : "이전에 받은 주변 정보예요.") :
                "집 근처 정류장과 생활 정보를 불러오지 못했어요."}</span>
              <button type="button" className="nearby-retry" disabled={unavailable.pending} onClick={retryNearby}>
                {unavailable.pending ? "다시 불러오는 중…" : "다시 시도"}
              </button>
            </div>
          )}
          {previousLabel && heading}{civicPanel}{pinPanel}{publications}
          {trafficPanel}
          {sheet === "weather" && <WeatherPanel closeButton={inlineClose} weather={weather} air={air} tomorrow={weatherDate===seoulDay(new Date(Date.now()+DAY_MS)).date} />}
          {sheet === "health" && <>
            {!nearby && !unavailable && <p role="status">집 근처 병의원과 약국을 찾고 있어요.</p>}
            {nearby && <HealthList kind={healthKind} onKind={setHealthKind} places={health} selected={healthDate} onDate={setHealthDate} onOpen={openPlace} previous={!!unavailable} />}
          </>}
          {sheet === "vehicle" && vehicle && <section className="vehicle-info">
            <h2><SheetIcon name={vehicle.is_village ? "village_bus" : "bus"} />
              {vehicle.route_no.replace(/번$/,"")}번 {vehicle.is_village ? "마을버스" : "버스"}</h2>
            {currentVehicle ? <>
              <p className="small muted">{formatDateTime(currentVehicle.collected_at)} 위치 기준</p>
              {currentVehicle.station_name && <p>{currentVehicle.station_name} 부근</p>}
              {currentVehicle.next_stop && currentVehicle.next_stop!==currentVehicle.station_name && (
                <p>경로상 다음 정류장 · <strong>{currentVehicle.next_stop}</strong></p>
              )}
            </> : <p role="status">이 차량의 최근 위치를 확인할 수 없어요.</p>}
            <p><a href={GBIS_SEARCH} target="_blank" rel="noopener noreferrer">경기버스에서 노선 검색 ↗</a></p>
            {busStop && <button type="button" className="today-row" onClick={()=>openDaily("bus")}>
              <strong>집 앞 버스 보기 ›</strong>
              <span className="small">{busStop.name} 정류장 · 도착 정보와 운행표</span>
            </button>}
          </section>}
          {busPanel}
          {missingPlace}
          {sheet === "place" && place ? (
            <>
              {placePanel(place.kind==="library" ? venueGroups.get(place.id)?.items : undefined)}
              {communityEnabled && place.kind==="shop" && <ShopFeedback key={place.id} id={place.id} name={place.name} />}
              {siblings.length > 0 && <h3>{place.name}에서 가까운 {place.kind === "pharmacy" ? "약국" : place.kind === "clinic" ? "병의원" : place.kind === "library" ? "도서관" : isDining(place) ? "음식점" : "가게"}</h3>}
              {siblings.map(({item,distance}) => (
                <button key={item.id} className="health-row" type="button" onClick={() => openPlace(item,placeDate)}>
                  <span><b>{item.name}</b>{(!placeDate || placeDate===today) && item.activity?.text && <small>{item.activity.text}</small>}</span>
                  <span>{distanceText(distance)}</span>
                </button>
              ))}
            </>
          ) : null}
          {sheet === "venue" && venueNews ? (
            <>
              <h2><SheetIcon name="news" />{venueNews.name}</h2>
              {venueWork && <WorkDetail name={venueNews.name}/>}
              {venueArticles?.length
                ? <VenueArticles items={venueArticles} open={openArticle} />
                : !venueWork && <p role="status">이곳에 현재 표시할 소식이 없어요.</p>}
              <VenueVideos videos={videos} name={venueNews.name}/>
              {venueCivic ?
                <CivicPlacePanel showService={showService} marker={venueCivic} pins={pins} home={home} compact excludeNotices={venueNews.items}/> :
                <FacilityDetails name={venueNews.name} excludeNotices={venueNews.items}/>}
              {venuePlace && <button type="button" className="today-row" onClick={()=>openPlace(venuePlace)}>
                {venuePlace.kind==="library" ? "도서관 이용시간·길찾기" : "장소 정보·길찾기"} ›
              </button>}
            </>
          ) : null}
          {article}
          {schedule}
          {applications}
          {sheet==="changes" && <>
            <WorkList openFacility={name=>{
              const facility=sites.find(s=>s.name===name);
              if(facility) { openSite(facility);return; }
              const school=markers.find(m=>m.id==="civic:school:"+name);
              if(school) onMarker(school);
            }}/>
            {!nearby && !unavailable && <p role="status">사업과 단지 공고를 불러오고 있어요.</p>}
            {!!plans.length && <><h3>개발 계획·사업 공고</h3>{localRows(plans)}</>}
            {!!bids.length && <><h3>아파트 단지 공고</h3>{localRows(bids)}</>}
          </>}
          {sheet === "today" ? (
            <>
              <button type="button" className={payStyle.entry} data-entry="osaek-pay" onClick={e=>{
                e.currentTarget.focus({preventScroll:true});setSheet("pay");
              }}>
                <span aria-hidden="true" className={payStyle.card}/>
                <span><strong>오색전 가맹점</strong><small>우리집 근처부터 동네·업종별로 찾기</small></span>
                <span aria-hidden="true">›</span>
              </button>
              <h3>집 근처</h3>
              <div className="service-pair">
                <ServiceTile icon="bus_stop" title="버스 정류장" hint="방향별 도착·시간표" open={showStops}/>
                <ServiceTile icon="clinic" title="병의원·약국" hint="오늘·내일 운영시간"
                  label="집 근처 병의원·약국 운영시간" open={()=>openDaily("health")}/>
              </div>
              <h3>생활시설 지도</h3>
              {guideMenu}
              <Neighborhood lat={home.lat} lon={home.lon} />
              <ShopList items={shops} selected={shopCategory} onSelect={setShopCategory} onOpen={openPlace} onLoad={loadShops} loading={loadingShops} loaded={!!directory} />
              <h3>학교·교육</h3>
              <div className="service-pair">
                <ServiceTile icon="school" title="학교" hint="급식·학사일정·시간표" open={()=>setSheet("schools")}/>
                <ServiceTile icon="class" title="학원·교습소" hint="위치·교습비" label="학원·교습소와 교습비" open={()=>setSheet("academies")}/>
              </div>
              <h3>날씨·안전</h3>
              <button type="button" className="today-row service-link" onClick={() => openDaily("weather")}>{todayWeatherLabel(weather)}</button>
              <WaterLevelPanel />
              <SafetyResources enabled={safetyEnabled}/>
              <IncidentRows lat={home.lat} lon={home.lon} />
              <h3>생활 안내·예약</h3>
              <WasteGuide address={home.address}/>
              <button type="button" className="today-row service-link" onClick={()=>setSheet("rentals")}>
                <span><SheetIcon name="library"/>공구 대여·도서관 대관</span>
              </button>
              <a href="#site-osan-idream" className="today-row service-link"><span><SheetIcon name="welfare"/>아이드림센터 자유놀이 예약·요금</span></a>
              <a href="#site-malgeumteo-camping" className="today-row service-link"><span><SheetIcon name="event"/>맑음터공원 캠핑장 예약·요금</span></a>
              <OsanCatalog home={home} />
              <h3>동네 소식</h3>
              <button className="today-row video-entry service-link" type="button" onClick={()=>setSheet("videos")}>
                <span><SheetIcon name="news"/>영상으로 보는 오산</span>
              </button>
              {!!businesses.length && <section aria-label="동네 가게 개폐업·인허가">
                <details className="local-business">
                  <summary><SheetIcon name="shop"/>가게 개업·폐업과 인허가 <b>{businesses.length}</b></summary>
                  {localRows(businesses)}
                </details>
              </section>}
              {localReview && <LocalReview />}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
