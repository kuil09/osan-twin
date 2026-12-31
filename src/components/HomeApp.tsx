"use client";

import { homeCandidate, type Apartment } from "@/lib/home-candidate";
import { HOME_RADIUS_M, orderForHome, shopDirectory, locationMatch } from "@/lib/home-range";
import type { CalendarState, CalendarView } from "@/lib/event-calendar";
import { cameraHash, cameraRoute } from "@/lib/camera-link";
import { calendarHash, calendarPath, calendarRoute } from "@/lib/calendar-link";
import type { LifeRecord } from "@/lib/local-data";
import { isDining } from "@/lib/public-exposure";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { FacilityDetails, hasFacilityDetails, facilityCount } from "./FacilityDetails";
import { PlaceDetails, ShopList, VisitLink, MarketDays } from "./PlaceDetails";
import { WasteGuide } from "./WasteGuide";
import { paragraphs, distanceText, roadAddress } from "@/lib/place-format";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { isUsageEvent } from "@/lib/usage";
import { recordUsage } from "./PrivacyChoices";
import { usePanelStack } from "./usePanelStack";
import { clayIcon, lifeIcon, placeIcon, type ClayIcon } from "@/lib/clay-icons";
import dynamic from "next/dynamic";
import { formatDateTime, haversineM, safeHttpUrl } from "@/lib/format";
import { groupVenueNews } from "@/lib/map/venue-news";
import { civicPlaces } from "@/lib/map/civic-places";
import { OsanCatalog } from "./OsanCatalog";
import { Neighborhood } from "./Neighborhood";
import trafficCameras from "@/lib/map/traffic-cameras.json";
import { BusPanel, platformRoutes, type BusStop } from "./BusPanel";
import { useArrivals } from "@/lib/live/use-arrivals";
import { WaterLevelPanel } from "./WaterLevelPanel";
import { WeatherPanel } from "./WeatherPanel";
import { todayWeatherLabel, weatherKind, weatherTime, type Dust } from "@/lib/weather-status";
import { HealthList, type HealthKind } from "./HealthList";
import { homeHealth, type MedicalBatch } from "@/lib/home-health";
import { DailyBrief } from "./DailyBrief";
import { pollNearby } from "@/lib/live/poll-nearby";
import { Traffic, TrafficBar, useTraffic, IncidentRows } from "./Traffic";
import { courseTitle, milestoneTime, applicationTiming, currentApplication, eventSessions, waitlistFor, changeIsCurrent, isApplication, eventDates as lifeWhen, referenceLabel, type DatedNotice, type ApplicationDates } from "@/lib/life-timing";
import { currentArticle, currentEvents, currentVenue } from "@/lib/current-articles";
import { LifeContent } from "./LifeContent";
import type { Activity, HoursMap } from "@/lib/live/hours";
import type { WeatherView } from "@/lib/live/openmeteo";
import { sites, type Site } from "@/lib/map/sites";
import { pollJson } from "@/lib/live/client-cache";
import { OpeningHours } from "./OpeningHours";
import { GBIS_SEARCH, selectedVehicle } from "@/lib/live/bus-positions";
import type { HomeMarker, MapVehicle } from "@/components/CityMap";

const cameraMarkers: HomeMarker[] = trafficCameras.items.map(item => ({
  id:"camera:" + item.id, label:item.name + " CCTV", lat:item.lat, lon:item.lon, image:"", kind:"life"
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
  { id: "today", label: "지금 주변", icon: "today" },
  { id: "news", label: "행사·공지", icon: "news" },
  { id: "apply", label: "모집·지원", icon: "recruitment" },
  { id: "changes", label: "동네 변화", icon: "development" },
] as const;
type Section = typeof sections[number]["id"];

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

function SheetIcon({ name }: { name: ClayIcon }) {
  return <Image unoptimized className="sheet-icon" src={clayIcon(name)} alt="" width={30} height={30} />;
}

function joinBits(parts: Array<string | null | undefined | false>) {
  return parts.filter((part) => Boolean(part && String(part).trim())).join(" · ");
}

type VenueNews = { name: string; lat: number; lon: number; venue: boolean; items: LifeItem[] };

function mapPlaces(payload: NearbyPayload | null) {
  if (!payload) return [] as NearbyPlace[];
  const picked: NearbyPlace[] = [];
  const seen = new Set<string>();
  const take = (item: NearbyPlace | undefined) => {
    if (!item || (item.kind === "shop" && isDining(item)) || item.lat == null || item.lon == null || seen.has(item.id) || picked.length >= 12) return;
    if (picked.some(other => other.name.replace(/\s/g, "") === item.name.replace(/\s/g, "") &&
      haversineM(other.lat!, other.lon!, item.lat!, item.lon!) < 120)) return;
    seen.add(item.id);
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

const BusinessSupport = dynamic(()=>import("./BusinessSupport").then(m=>m.BusinessSupport));
const ShopFeedback = dynamic(()=>import("@/features/community/ShopFeedback").then(m=>m.ShopFeedback),{ssr:false});
const LocalReview = dynamic(()=>import("@/features/community/ShopFeedback").then(m=>m.LocalReview),{ssr:false});
const CivicPlacePanel = dynamic(() => import("./CivicPlacePanel").then(m => m.CivicPlacePanel), {loading:()=> <p>시설 안내를 열고 있어요.</p>});
const Camping = dynamic(() => import("./Camping").then(m => m.Camping), {ssr:false,loading:()=> <p>캠핑장 이용 안내를 열고 있어요.</p>});
const StationTimes = dynamic(() => import("./StationTimes").then(m=>m.StationTimes),{ssr:false,loading:()=> <p>시간표를 불러오고 있습니다.</p>});

function PublicEventLink({id}:{id:string}) {
  const [status,setStatus]=useState("");
  async function copy(){
    const route=calendarRoute(location.hash);
    if (route?.entry!==id) return;
    const link=location.origin+"/"+location.hash;
    try {
      await navigator.clipboard.writeText(link);
      setStatus("copied");
    } catch { setStatus(link); }
  }
  return <div className="calendar-copy">
    <button type="button" onClick={copy}>{status==="copied" ? "링크를 복사했어요" : "일정 링크 복사"}</button>
    {status && status!=="copied" && <input aria-label="복사할 일정 주소" readOnly value={status} autoFocus
      onFocus={event=>event.currentTarget.select()} onClick={event=>event.currentTarget.select()}/>}
  </div>;
}

function VenueArticles({items,open}:{items:LifeItem[];open:(item:LifeItem)=>void}) {
  return items.map(item => (
    <button key={item.id} className="today-row venue-article" type="button" onClick={() => open(item)}>
      <span><SheetIcon name={lifeIcon(item)} /><strong>{courseTitle(item)}</strong></span>
      <span className="small muted date-lines">{joinBits([lifeWhen(item), item.category==="전시" ? "" : item.category])}</span>
    </button>
  ));
}

function SitePanel({ site, onClose, onBack, previous, articles, openArticle, retrySchedule }: {
  site: Site; onClose: () => void; onBack?: () => void; previous?: string|null;
  articles?: LifeItem[]; openArticle?:(item:LifeItem)=>void; retrySchedule?:()=>void;
}) {
  const municipal = hasFacilityDetails(site.name);
  const market = site.model === "market";
  return (
    <section className={`home-sheet site-panel ${site.model==="station"?"station-panel":site.model==="camping"?"camping-panel":""}`} aria-label={site.name} tabIndex={-1}>
      <div className="panel-actions">
        {previous && <button type="button" className="sheet-back" onClick={onBack}>‹ {previous}</button>}
        <button className="sheet-close" type="button" onClick={onClose}>닫기</button>
      </div>
      <h2>{site.name}</h2>
      <p className="small muted">{site.category} · {roadAddress(site.address)}</p>
      <OpeningHours site={site} />
      {market && <MarketDays />}
      {!municipal && !market && paragraphs(site.note).map((paragraph,i) => <p className="small" key={i}>{paragraph}</p>)}
      {site.id === "osan-station" && <StationTimes key={location.hash} />}
      {site.model === "camping" && <Camping />}
      {!market && <div className="visit-actions">
        {site.phone && !municipal && <a href={"tel:" + site.phone}>{site.phoneLabel || "전화"} {site.phone}</a>}
        <VisitLink name={site.name} lat={site.lat} lon={site.lon}/>
      </div>}
      {retrySchedule && <div className="nearby-outage" role="status">
        시설 일정을 불러오지 못했어요.
        <button className="nearby-retry" type="button" onClick={retrySchedule}>다시 시도</button>
      </div>}
      {!!articles?.length && openArticle && <section aria-label="시설 일정과 공지">
        <h3>일정과 공지</h3>
        <VenueArticles items={articles} open={openArticle} />
      </section>}
      {municipal && <FacilityDetails name={site.name} excludeNotices={articles} />}
    </section>
  );
}

export function HomeApp({
  communityEnabled,
  localReview,
  weather: initialWeather,
  apartments,
  fallback,
}: {
  communityEnabled: boolean;
  localReview: boolean;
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
  const [pin, setPin] = useState({ lat: fallback.lat, lon: fallback.lon });
  const [weather, setWeather] = useState(initialWeather);
  const [air, setAir] = useState<Dust>();
  const [snapshot, setNearby] = useState<NearbyPayload | null>(null);
  type Failure = { lat: number; lon: number; retry: () => void; asOf: string | null; pending?: boolean };
  const [failure, setFailure] = useState<Failure>();
  const [pinFailure, setPinFailure] = useState<Failure>();
  const unavailable = home && home.lat === failure?.lat && home.lon === failure.lon ? failure : undefined;
  const nearby = useMemo(() => {
    if (!unavailable || !snapshot) return snapshot;
    // Keep addresses, phone numbers and static timetables. Never advertise
    // a practice as open based on a snapshot from before a failed refresh.
    const timeless = (item: NearbyPlace) => ({...item, open:null, closing_soon:false, closes_at:null, activity:undefined});
    return {...snapshot, open_places: [], places: snapshot.places.map(timeless), life_places: snapshot.life_places.map(timeless)};
  }, [snapshot, unavailable]);
  function retryNearby() {
    if (!unavailable || unavailable.pending) return;
    setFailure({...unavailable, pending:true});
    unavailable.retry();
  }
  const [shopCategory,setShopCategory] = useState("");
  const [medical, setMedical] = useState<MedicalBatch|null>(null);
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
  const health = useMemo(()=>home && nearby ? homeHealth(home,medical,nearby.places) : [],[home,medical,nearby]);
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
  const [previewNearby, setPreviewNearby] = useState<{lat:number;lon:number;data:NearbyPayload} | null>(null);
  const registerNearby = previewNearby?.lat === pin.lat && previewNearby?.lon === pin.lon ? previewNearby.data : null;
  const [stopId, setStopId] = useState("");
  const busStop = nearby?.stops?.find(s => s.station_id === stopId) ?? nearby?.stop;
  const bus = useArrivals(busStop?.station_id);
  const { arrivals, arrivalAt, arrivalStatus } = bus;
  const [vehicle, setVehicle] = useState<Pick<MapVehicle,"id"|"route_id"|"route_no"|"is_village">>();
  const [vehicles, setVehicles] = useState<MapVehicle[]>([]);
  const currentVehicle = selectedVehicle(vehicles,vehicle);
  const [camera, setCamera] = useState<typeof trafficCameras.items[number]>();
  const roadFeed = useTraffic(ready);
  type Sheet = Section | "site" | "weather" | "civic" | "vehicle" | "traffic" | "cameras" | "health" | "place" | "bus" | "life" | "venue" | "venueItem";
  const [civic, setCivic] = useState<HomeMarker | null>(null);
  const [savedVenue, setVenueNews] = useState<(VenueNews & {markerId:string}) | null>(null);
  const [place, setPlace] = useState<NearbyPlace | null>(null);
  const [savedLife, setLife] = useState<LifeItem | null>(null);
  const [clockTick, updateClock] = useState(0);
  useEffect(() => {
    const now = Date.now();
    const midnight = Date.parse(seoulDay(new Date(now+DAY_MS)).date+"T00:00:00+09:00");
    const boundaries = [midnight, weatherTime(weather.observed_at)+3*60*60_000, weatherTime(air?.time)+3*60*60_000];
    for (const item of [...(nearby?.local_events ?? registerNearby?.local_events ?? publicSchedule?.local_events ?? []), ...(nearby?.changes ?? []), ...(savedLife ? [savedLife] : [])]) {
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
  }, [nearby,publicSchedule,registerNearby,savedLife,clockTick,weather.observed_at,air?.time]);
  const selection = {selectedSite, life:savedLife, place, civic, venueNews:savedVenue, camera,vehicle,healthKind,healthDate,busDate,weatherDate,placeDate,calendar};
  const {sheet, setSheet:openPanel, previous, back, depth, ownsEntry} = usePanelStack<Sheet, typeof selection>(selection, value => {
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
  });
  const setSheet = useCallback((next:Sheet|null,hash?:string,adopt?:boolean) => {
    if (next!=="news" || !hash) setLinkedEntry(undefined);
    if (isUsageEvent(next)) recordUsage(next);
    if (next === "site" && adopt && hash?.startsWith("#site-osan-station")) recordUsage("station");
    const route = next==="news" ? calendarHash("month") : next==="cameras" ? cameraHash() : undefined;
    if (next==="cameras" && !hash) setCamera(undefined);
    openPanel(next,hash ?? route,adopt);
  }, [openPanel]);
  const site = sheet === "site" ? selectedSite : undefined;
  const closeSite = useCallback(() => setSheet(null),[setSheet]);
  useEffect(() => {
    const readSite = (event?:HashChangeEvent) => {
      const route = location.hash;
      const cameras=cameraRoute(route);
      if (cameras && !ownsEntry()) {
        if (!event) history.replaceState(history.state, "", location.pathname+location.search);
        setCamera(cameras.camera);
        setSheet("cameras",cameraHash(cameras.camera),Boolean(event));
        return;
      }
      const link=calendarRoute(route);
      if (link && !ownsEntry()) {
        const {entry,...state}=link;
        if (!event) history.replaceState(history.state, "", location.pathname+location.search);
        setCalendar(state);
        setLinkedEntry(entry);
        setSheet("news",route,Boolean(event));
        return;
      }
      const hash = route === "#site-osan-station/tomorrow" ? "#site-osan-station" : route;
      const found = sites.find(item => hash === "#site-" + item.id);
      if (!found || ownsEntry()) return;
      // A #site link from the map already created a history entry. A direct
      // link starts on the facility and adds one in-page route back to the map.
      if (!event) history.replaceState(history.state, "", location.pathname+location.search);
      setSite(found);
      setSheet("site", route, Boolean(event));
    };
    // A deep link must join the same navigation history as an ordinary tap.
    const initial = location.hash;
    let mounted = true;
    if (initial) queueMicrotask(()=>{ if(mounted && location.hash===initial) readSite(); });
    window.addEventListener("hashchange", readSite);
    const saved = readHome();
    if (saved) {
      const current = homeCandidate(saved, apartments);
      if (current.inside) {
        // Keep the local name chosen on older versions. Discard the pilot
        // address when it was previously substituted for an unrelated pin.
        const pilot = saved.name === fallback.name && current.name !== saved.name;
        setHome({...saved, dong:current.dong, ...(pilot ? {name:current.name,address:current.address} : {})});
      }
    }
    const goHome = () => {
      setSheet(null);
      setEditing(false);
      setNearHome(true);
      setRecenter(n => n + 1);
      if (!readHome()) setPin({lat: fallback.lat, lon: fallback.lon});
    };
    window.addEventListener("osan:home", goHome);
    setReady(true);
    return () => {
      mounted=false;
      window.removeEventListener("hashchange", readSite);
      window.removeEventListener("osan:home", goHome);
    };
  }, [apartments, fallback.lat, fallback.lon, fallback.name, setSheet, ownsEntry]);

  const candidate = useMemo(() => homeCandidate(pin, apartments), [apartments,pin]);

  // Deep links to a facility and its articles keep the same map centre.
  // The station timetable and campsite booking do not need a calendar fetch.
  const trafficOpen=sheet==="cameras" || sheet==="traffic";
  const publicSite=(!home || editing) && (sheet==="site" || sheet==="venueItem") ? selectedSite : undefined;
  const publicOpen=(!home || editing) && (sheet==="news" || sheet==="life" || !!publicSite);
  const wantsSchedule=publicOpen && (!publicSite || hasFacilityDetails(publicSite.name));
  useEffect(()=>{
    if (!wantsSchedule) return;
    const watch=()=>pollJson<PublicSchedule>("/api/calendar",60_000,result=>{
      setPublicSchedule(previous=>Array.isArray(result?.local_events) ? result : previous ?? null);
    });
    if (!registerNearby) return watch();
    // The pin preview stops polling while the public sheet is open.
    // Reuse it for the first minute, then refresh without coordinates.
    let stop:(()=>void)|undefined;
    const timer=window.setTimeout(()=>{ stop=watch(); },60_000);
    return ()=>{ window.clearTimeout(timer); stop?.(); };
  },[wantsSchedule,publicRetry,registerNearby]);

  useEffect(() => {
    if (!ready || publicOpen || trafficOpen || (home && !editing) || !candidate.inside) return;
    const lat = pin.lat, lon = pin.lon;
    return pollNearby<NearbyPayload>({ lat, lon }, data => {
      setPinFailure(undefined);
      setPublicSchedule(undefined);
      setPreviewNearby({lat, lon, data});
    }, 280, (retry,asOf)=>setPinFailure({lat,lon,retry,asOf}));
  }, [ready, publicOpen, trafficOpen, home, editing, candidate.inside, pin.lat, pin.lon]);

  useEffect(() => {
    if (!home || editing) return;
    return pollNearby<NearbyPayload>(home, payload => {
      setFailure(undefined);
      setNearby(payload);
      setPlace(previous => previous && ([...payload.places, ...payload.open_places, ...payload.life_places].find(item => item.id === previous.id) ?? previous));
    }, 0, (retry,asOf)=>setFailure({lat:home.lat,lon:home.lon,retry,asOf}));
  }, [home, editing]);

  useEffect(() => {
    if (!home) return;
    return pollJson<{weather: WeatherView; openmeteo?:{air_current?: Dust}}>("/api/live", 900_000, payload => {
      if (!payload) return;
      setWeather(payload.weather);
      setAir(payload.openmeteo?.air_current);
    });
  }, [home]);

  const saveHome = () => {
    if (!candidate.inside || registerMap!=="ready") return;
    const next = { name: candidate.name, address: candidate.address, dong: candidate.dong, lat: candidate.lat, lon: candidate.lon };
    try {
      localStorage.setItem(HOME_KEY, JSON.stringify(next));
      setSaveError(false);
    } catch { setSaveError(true); return; }
    setFailure(undefined);
    setPinFailure(undefined);
    setShopCategory("");
    setHome(next);
    setStopId("");
    setEditing(false);
    setNearHome(true);
    setNearby(null);
    setRecenter(n => n + 1);
  };

  const openDaily = (section:"health"|"weather"|"bus",date="") => {
    if (section==="health") { setHealthKind("clinic"); setHealthDate(date); }
    else if (section==="bus") setBusDate(date);
    else setWeatherDate(date);
    setSheet(section);
  };
  const openPlace = (item: NearbyPlace, date="") => {
    setPlaceDate(date);
    setPlace(item);
    setSheet("place");
  };

  const now=new Date();
  const scheduleData=publicOpen ? publicSchedule ?? registerNearby : nearby;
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
  // keeps the same panel depth. Playing the external viewer is a separate tap.
  const chooseCamera=(next?:typeof camera)=>{
    setCamera(next);
    const route=cameraHash(next);
    if (ownsEntry() && sheet==="cameras" && !history.state?.osanCameraViewer && location.hash!==route) {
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
  const calendarTabs=sheet==="news" && <div role="group" aria-label="행사·공지" className="calendar-switch">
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
      <LifeContent item={life} visit={previous==="news" && calendar.view==="periods" &&
        calendar.periodDay && calendar.date && calendar.date>=seoulDay(now).date ? calendar.date : undefined}/>
      {previous==="news" && sheet==="life" && <PublicEventLink key={life.id} id={life.id} />}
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

  const retrySchedule=()=>{setPublicSchedule(undefined);setPublicRetry(n=>n+1)};
  const schedule=sheet==="news" && (scheduleItems || (!linkedEntry && calendar.view==="notices")
    ? <EventCalendar state={calendar} showPeriods={day=>changeView("periods",day)}
        items={home && !editing ? orderForHome(home,scheduleItems ?? []) : scheduleItems ?? []}
        regional={scheduleData?.events}
        select={selectCalendar} linkedEntry={linkedEntry}
        open={(item,day)=>{
          const state=day ? {...calendar,date:day} : calendar;
          replaceCalendar(calendar);
          setLife(item);
          setSheet("life",calendarPath(state,seoulDay(now).date,item.id));
        }} location={feedPlace}/>
    : publicOpen && publicSchedule===null
      ? <div className="nearby-outage" role="status">일정을 불러오지 못했어요.
          <button type="button" className="nearby-retry" onClick={retrySchedule}>다시 시도</button>
        </div>
      : !unavailable && <p role="status">행사와 공지를 불러오고 있어요.</p>);

  const openArticle = (item:LifeItem) => { setLife(item);setSheet("venueItem"); };
  if (publicSite) {
    const groups=groupVenueNews(scheduleItems ?? [],[],[],[publicSite]);
    const articles=[...groups.values()].find(group=>group.venue && group.name===publicSite.name)?.items;
    return <main className="map-page home-page">
      <CityMap variant="home" activeId={publicSite.name} roadFeed={roadFeed} focus={publicSite} busMode="off" weather={weatherKind(weather)} />
      {sheet==="site" ?
        <SitePanel key={publicSite.id} site={publicSite} onClose={closeSite} articles={articles} openArticle={openArticle}
          retrySchedule={wantsSchedule && !registerNearby && publicSchedule===null ? retrySchedule : undefined}/>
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
    const browsingCameras = sheet === "cameras";
    const stopDist = registerNearby?.stop?.dist_m;
    const clinicDist = registerNearby?.places.find((item) => item.kind === "clinic")?.dist_m ?? candidate.clinic;
    const libraryDist = registerNearby?.places.find((item) => item.kind === "library")?.dist_m ?? candidate.library;
    const registerMarkers: HomeMarker[] = [
      ...mapPlaces(registerNearby).flatMap((item) => item.lat == null || item.lon == null ? [] : [{
        id: item.id,
        kind: item.kind,
        lat: item.lat,
        lon: item.lon,
        label: item.name, activity: item.activity,
        image: markerImage(item),
        open: Boolean(item.open),
        closingSoon: item.closing_soon,
      }]),
      ...(registerNearby?.stop ? [{
        id: "stop",
        kind: "stop" as const,
        lat: registerNearby.stop.lat,
        lon: registerNearby.stop.lon,
        label: registerNearby.stop.name,
        image: clayIcon("bus_stop"),
      }] : []),
    ];
    return (
      <main className="map-page home-page register-page">
        {!trafficOpen && !publicOpen && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
        {!trafficOpen && !publicOpen && <div className="register-bar">
          {editing && <button className="edit-house" type="button" onClick={() => { setEditing(false); setNearHome(true); setRecenter(n => n + 1); }}>취소</button>}
          {registerMap!=="failed" && <span className="pin-help">{registerMap==="loading" ? "지도를 불러오고 있어요." : "지도를 움직여 집을 가운데에 맞춰 주세요"}</span>}
        </div>}
        <CityMap key={mapAttempt} onMapState={setRegisterMap} roadFeed={roadFeed} variant="register" recenter={recenter} focus={pin} busMode="off" weather={weatherKind(weather)}
          markers={browsingCameras ? cameraMarkers : registerMarkers}
          onCenterChange={trafficOpen || publicOpen ? undefined : setPin}
          preview={trafficOpen ? (browsingCameras && camera) || pin : publicOpen ? eventPoint ?? pin : undefined}
          activeId={browsingCameras && camera ? "camera:" + camera.id : eventPoint ? life?.place : undefined}
          onMarker={browsingCameras ? marker => chooseCamera(trafficCameras.items.find(item => "camera:" + item.id === marker.id)) : undefined} />
        {publicOpen ?
          <section className={sheet==="news" ? "home-sheet detail-sheet calendar-sheet dock-sheet public-schedule" : "home-sheet detail-sheet"}
            key={sheet+String(depth)} aria-label={sheet==="news"?"행사·공지":"상세 안내"}>
            <div className="panel-actions">
              {calendarTabs}
              {previous==="news" && <button type="button" className="sheet-back" onClick={back}>‹ 행사·공지</button>}
              <button className="sheet-close" type="button" onClick={()=>setSheet(null)}>닫기</button>
            </div>
            {schedule}
            {article}
          </section> : trafficOpen ?
          <section className="home-sheet detail-sheet" key={sheet} aria-label="교통 정보">
            <div className="panel-actions">
              {previous === "traffic" && <button className="sheet-back" type="button" onClick={back}>‹ 도로 상황</button>}
              <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
            </div>
            <Traffic feed={roadFeed} cameras={sheet === "cameras"} onOpen={setSheet} camera={camera} onCamera={chooseCamera} />
          </section> :
        <section className="home-sheet register-sheet">
          <div className="sheet-handle" />
          {registerMap==="failed" ? <p role="alert">지도를 불러오지 못했어요. 지도가 열리면 집 위치를 다시 확인해 주세요.</p> : <>
            <div className="home-title">
              <strong>{candidate.name}</strong>
              <span>{candidate.dong}</span>
            </div>
            <p className="small muted">{candidate.address}</p>
            {pinFailure && pinFailure.lat === pin.lat && pinFailure.lon === pin.lon && candidate.inside &&
              <button className="nearby-retry" type="button" disabled={pinFailure.pending}
                onClick={()=>{ setPinFailure({...pinFailure,pending:true});pinFailure.retry(); }}>
                {pinFailure.pending ? "주변 시설을 다시 불러오는 중…" : "주변 시설을 불러오지 못했어요. 다시 시도"}
              </button>}
            <div className="dist-row">
              {stopDist != null ? <span>버스 {stopDist}m</span> : null}
              {clinicDist != null ? <span>병원 {clinicDist}m</span> : null}
              {libraryDist != null ? <span>도서관 {libraryDist}m</span> : null}
            </div>
            <p className="small">아침엔 집 앞 버스와 날씨를, 잠들기 전엔 내일 일정과 신청 마감을 확인하세요.</p>
            <p className="small muted">이 기기에 집을 저장해요. 주변을 안내할 때 좌표를 앱 서버로 보내요.</p>
            {saveError && <p role="alert">저장할 수 없어요. 브라우저에서 사이트 데이터 저장을 허용해 주세요.</p>}
          </>}
          <div className="register-actions">
            {!editing && <button className="calendar-open" type="button" onClick={()=>{setCalendar({view:"month"});setSheet("news")}}>
              <SheetIcon name="news"/>행사·공지
            </button>}
            {registerMap==="failed"
              ? <button className="home-save" type="button" onClick={()=>{
                  setRegisterMap("loading");
                  setMapAttempt(n=>n+1);
                }}>지도 다시 불러오기</button>
              : <button className="home-save" type="button" onClick={saveHome} disabled={!candidate.inside || registerMap!=="ready"}>{!candidate.inside ? "오산시 안으로 지도를 옮겨 주세요" : editing ? "이 위치로 변경" : "집 등록"}</button>}
          </div>
        </section>}
      </main>
    );
  }

  const openPlaces = nearby?.open_places ?? [];
  const markers: HomeMarker[] = [
    { id: "home", kind: "home", lat: home.lat, lon: home.lon, label: "", image: clayIcon("home") },
    ...mapPlaces(nearby).flatMap((item) => item.lat == null || item.lon == null ? [] : [{
      id: item.id,
      kind: item.kind,
      lat: item.lat,
      lon: item.lon,
      label: item.name, activity: item.activity,
      image: markerImage(item),
      open: Boolean(item.open),
      closingSoon: item.closing_soon,
    }]),
    ...(busStop ? [{
      id: "stop",
      kind: "stop" as const,
      lat: busStop.lat,
      lon: busStop.lon,
      label: busStop.name,
      image: clayIcon("bus_stop"),
    }] : []),
  ];
  for (const [kind,name,addr,lon,lat,note] of civicPlaces) {
    const image = clayIcon(kind);
    if (markers.some(marker => marker.image === image && haversineM(marker.lat,marker.lon,lat,lon) < 3)) continue;
    markers.push({ id: `civic:${kind}:${name}`, kind: "life", image, lat, lon, label: name, lines: [name,addr,note] });
  }
  // A library with news can be closed or outside the eight featured places.
  // Keep the library model so the notice stays attached to its actual venue.
  for (const place of nearby?.places ?? []) {
    const { lat, lon } = place;
    if (place.kind !== "library" || lat == null || lon == null || markers.some(m => m.id === place.id)) continue;
    if (!lifeItems.some(item => item.lat != null && item.lon != null && haversineM(item.lat, item.lon, lat, lon) < 3)) continue;
    markers.push({
      id: place.id, kind: "library", lat, lon, label: place.name, activity: place.activity, image: markerImage(place),
      open: Boolean(place.open), closingSoon: place.closing_soon,
    });
  }
  const today = seoulDay(new Date()).date;
  const venueGroups = groupVenueNews(lifeItems.filter(item => item.kind !== 'business' || !isDining(item)), markers, [
    ...openPlaces, ...(nearby?.places ?? []), ...(nearby?.life_places ?? []),
  ], sites);
  const venueNews=currentVenue(savedVenue,venueGroups,!!scheduleItems,now);
  const siteArticles = site && [...venueGroups.values()].find(group=>group.venue && group.name===site.name)?.items;
  const venueCivic = venueNews && markers.find(m=>m.label===venueNews.name && m.id.startsWith("civic:"));
  const venuePlace = venueNews && [...openPlaces, ...(nearby?.places ?? []), ...(nearby?.life_places ?? [])]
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
  const onMarker = (marker: HomeMarker) => {
    if (marker.kind==="bus" && marker.vehicle) {
      const {id,route_id,route_no,is_village} = marker.vehicle;
      setVehicle({id,route_id,route_no,is_village});
      setSheet("vehicle");
      return;
    }
    if (marker.id.startsWith("camera:")) {
      chooseCamera(trafficCameras.items.find(item => "camera:" + item.id === marker.id));
      return;
    }
    if (marker.kind === "home") {
      setSheet("today");
      return;
    }
    const news = venueGroups.get(marker.id);
    if (news) {
      setVenueNews({...news,markerId:marker.id});
      setSheet("venue");
      return;
    }
    if (marker.id.startsWith("civic:")) {
      setPlace(null);
      setCivic(marker);
      setSheet("civic");
      return;
    }
    if (marker.place) { openPlace(marker.place); return; }
    if (marker.kind === "stop" || marker.kind === "bus") {
      openDaily("bus");
      return;
    }
    const found = [...(nearby?.open_places ?? []), ...(nearby?.places ?? []), ...(nearby?.life_places ?? [])].find((item) => item.id === marker.id);
    if (found) {
      openPlace(found);
      return;
    }
  };
  const feeds = {
    apply: {
      title: "모집·지원", icon: "recruitment",
      description: "",
      items: (scheduleItems ?? []).map(item=>currentApplication(item,now)).filter(item=>isApplication(item,now)).sort((a,b)=>(a.deadline||a.apply_from||"").localeCompare(b.deadline||b.apply_from||"")),
    },
    changes: {
      title: "동네 변화", icon: "development",
      description: "공사와 개발 계획, 아파트 관리 공고, 가게 인허가·폐업 소식을 모았어요.",
      items: orderForHome(home,[...changes, ...roads, ...(nearby?.life?.businesses ?? [])]),
    },
  } as const;
  const feed = sheet === "apply" || sheet === "changes" ? feeds[sheet] : null;
  const preview = site ?? (sheet === "cameras" ? camera ?? home :
    (sheet === "life" || sheet === "venueItem") && life?.lat != null && life.lon != null && life.kind==="event"
      ? {lat:life.lat,lon:life.lon} :
    sheet === "place" && place?.lat != null && place.lon != null && !(place.kind === "shop" && isDining(place)) ? {lat:place.lat,lon:place.lon} :
    sheet === "civic" ? civic ?? undefined : sheet === "venue" ? venueNews ?? undefined : undefined);
  const previousLabel = previous && ({
    today:"지금 주변", site:"시설 안내", weather:"날씨", apply:"모집·지원", news:"행사·공지", changes:"동네 변화",
    vehicle:"버스 위치", health:"병의원·약국", bus:"버스", traffic:"도로 상황", venue:"소식 목록", place:"이전 장소",
    cameras:"CCTV", civic:"시설 안내", life:"이전 소식", venueItem:"소식",
  })[previous];
  const siblings = !place || place.lat == null || place.lon == null ? [] :
    (place.kind === "shop" ? shops : place.kind==="library" ? nearby?.places : health)?.flatMap(item =>
      item.kind !== place.kind || item.id === place.id || item.lat == null || item.lon == null ||
      (place.kind === "shop" && isDining(place) !== isDining(item)) ? [] :
        [{item, distance:haversineM(place.lat!,place.lon!,item.lat,item.lon)}])
      .filter(({distance})=>distance <= 2000).sort((a,b)=>a.distance-b.distance).slice(0,4) ?? [];
  return (
    <main className="map-page home-page">
      {nearHome && !preview && <div className="home-top">
        <div className="home-chip">
          <Image unoptimized width={38} height={38} src={clayIcon("home")} alt="" />
          <span>
            <strong>{home.name}</strong>
            <em>{home.dong}</em>
          </span>
          <button className="edit-house" type="button" onClick={() => {
            setPin({lat:home.lat, lon:home.lon});
            setPinFailure(undefined);
            setPreviewNearby(nearby && {lat:home.lat,lon:home.lon,data:nearby});
            setSheet(null);
            setEditing(true);
            setRecenter(n => n + 1);
          }}>집 위치 변경</button>
        </div>
      </div>}
      <div hidden={!nearHome || !!preview}><DailyBrief
        weather={weather} air={air} loaded={Boolean(nearby)} stop={busStop?.name} stopDirection={busStop?.direction}
        routeNumbers={busStop?.routes.map(route => route.route_no)} stopDistance={busStop?.dist_m}
        arrival={arrivals[0]} arrivalAt={arrivalAt} arrivalStatus={arrivalStatus}
        home={home} places={health} events={lifeItems} onSheet={setSheet} onDay={openDaily}
        failure={unavailable && {pending:unavailable.pending, retry:retryNearby, previous:!!snapshot}}
        onEvent={item => { setLife(item); setSheet("life"); }}
      /></div>
      <CityMap
        onMedical={setMedical}
        variant="home"
        recenter={recenter}
        onHomeFocus={setNearHome}
        preview={preview}
        roadFeed={roadFeed}
        focus={home}
        weather={weatherKind(weather)}
        busMode="nearby" onVehicles={setVehicles}
        nearbyRoutes={platformRoutes(busStop)}
        markers={sheet === "cameras" ? cameraMarkers : markers}
        activeId={site ? site.name : sheet === "cameras" && camera ? "camera:" + camera.id : sheet === "place" ? place?.id : sheet === "civic" ? civic?.label : sheet === "venue" ? venueNews?.name : undefined}
        onMarker={onMarker}
      />
      {site && <SitePanel key={site.id} site={site} onClose={closeSite} onBack={back} previous={previousLabel} articles={siteArticles} openArticle={openArticle} />}
      {!sheet && !site && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
      {!site && (!sheet || sections.some(section => section.id === sheet)) && <nav className="home-dock" aria-label="동네 정보">
        {sections.map(({ id, label, icon }) => (
          <button key={id} type="button" aria-pressed={sheet === id} onClick={() => {
            if (id==="news" && sheet!==id) setCalendar({view:"month"});
            setSheet(sheet === id ? null : id);
          }}>
            <Image unoptimized src={clayIcon(icon)} alt="" width={36} height={36} draggable={false} />{label}
          </button>
        ))}
      </nav>}

      {!site && sheet ? (
        <section key={sheet+depth} aria-label="상세 안내" className={`home-sheet detail-sheet${sections.some(({ id }) => id === sheet) ? " dock-sheet" : ""}${sheet === "news" ? " calendar-sheet" : ""}`}>
          <div className="panel-actions">
            {calendarTabs}
            {previousLabel && <button type="button" className="sheet-back" onClick={back}>‹ {previousLabel}</button>}
            <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
          </div>
          {unavailable && ["health","today","place","apply","news","changes","bus","life","venue","venueItem"].includes(sheet) && (
            <div className="nearby-outage" role="status">
              <span>{nearby ? (unavailable.asOf ? formatDateTime(unavailable.asOf) + "에 받은 주변 정보예요." : "이전에 받은 주변 정보예요.") :
                "집 근처 정류장과 생활 정보를 불러오지 못했어요."}</span>
              <button type="button" className="nearby-retry" disabled={unavailable.pending} onClick={retryNearby}>
                {unavailable.pending ? "다시 불러오는 중…" : "다시 시도"}
              </button>
            </div>
          )}
          {sheet === "civic" && civic && <CivicPlacePanel marker={civic} home={home} />}
          {(sheet === "traffic" || sheet === "cameras") && <Traffic feed={roadFeed} cameras={sheet === "cameras"} onOpen={setSheet} camera={camera} onCamera={chooseCamera} />}
          {sheet === "weather" && <WeatherPanel weather={weather} air={air} tomorrow={weatherDate===seoulDay(new Date(Date.now()+DAY_MS)).date} />}
          {sheet === "health" && <>
            <h2>집 근처 병의원·약국</h2>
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
          {sheet === "bus" && <BusPanel key={busDate} initialDate={busDate} data={bus} stop={busStop} stops={nearby?.stops} onSelect={s => setStopId(s.station_id)} />}
          {sheet === "place" && place ? (
            <>
              <PlaceDetails place={place} icon={markerImage(place)} initialDate={placeDate}/>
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
              {venueNews.items.some(item=>changeIsCurrent(item,now))
                ? <VenueArticles items={venueNews.items.filter(item=>changeIsCurrent(item,now))} open={openArticle} />
                : <p role="status">이곳에 현재 표시할 소식이 없어요.</p>}
              {venueCivic ?
                <CivicPlacePanel marker={venueCivic} home={home} compact excludeNotices={venueNews.items}/> :
                <FacilityDetails name={venueNews.name} excludeNotices={venueNews.items}/>}
              {venuePlace && <button type="button" className="today-row" onClick={()=>openPlace(venuePlace)}>
                {venuePlace.kind==="library" ? "도서관 이용시간·길찾기" : "장소 정보·길찾기"} ›
              </button>}
            </>
          ) : null}
          {article}
          {schedule}
          {feed ? (
            <>
              <h2><SheetIcon name={feed.icon} />{feed.title}</h2>
              {feed.description && <p className="small muted">{feed.description}</p>}
              {sheet === "apply" && feed.items.length > 0 && <h3>접수 일정</h3>}
              {!nearby ? !unavailable && <p>동네 정보를 불러오는 중이에요.</p> : !feed.items.length && sheet !== "apply" ? <p>현재 표시할 항목이 없어요.</p> : null}
              {feed.items.map(item => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                  <span className="small muted date-lines">{joinBits([
                    item.kind === "change" ? lifeWhen(item) || item.affected : lifeWhen(item),
                    feedPlace(item),
                  ])}</span>
                </button>
              ))}
              {sheet === "apply" && !!nearby?.life?.programs.length && <>
                <h3>오산시 지원 제도</h3>
                {nearby.life.programs.map(item => (
                  <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
                    <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                    {item.brief && <span className="small muted">{item.brief}</span>}
                  </button>
                ))}
              </>}
              {sheet === "apply" && <BusinessSupport />}
            </>
          ) : null}
          {sheet === "today" ? (
            <>
              <h2><SheetIcon name="today" />지금 주변</h2>
              <Neighborhood lat={home.lat} lon={home.lon} />
              <OsanCatalog home={home} />
              <details className="city-list">
                <summary>재난문자·대피시설·침수 지도</summary>
                <a className="today-row" target="_blank" rel="noreferrer" href="https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&amp;firstYn=Y">
                  <strong>국민안전24 재난문자 조회 ↗</strong>
                  <span className="small">대상 지역에서 경기도와 오산시를 선택하고 조회 기간을 정하세요.</span>
                </a>
                <a className="today-row" target="_blank" rel="noreferrer" href="https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2">대피시설과 쉼터 지도 ↗</a>
                <p className="small">생활안전지도에서 오산시를 고른 뒤 어린이 안전지도나 도시침수지도, 침수흔적도를 선택하세요. 과거 침수 범위는 현재 도로 통제 상황과 다를 수 있어요.</p>
                <a className="today-row" target="_blank" rel="noreferrer" href="https://www.safemap.go.kr/main/smap.do?flag=2">생활안전지도 열기 ↗</a>
              </details>
              <a href="#site-osan-idream" className="today-row">아이드림센터 자유놀이 예약·요금</a>
              <a href="#site-malgeumteo-camping" className="today-row">맑음터공원 캠핑장 예약·요금</a>
              <button type="button" className="today-row" onClick={() => openDaily("weather")}>{todayWeatherLabel(weather)}</button>
              <WaterLevelPanel />
              {busStop && <button className="today-row" type="button" onClick={() => openDaily("bus")}>버스 · {busStop.name} {busStop.direction && busStop.direction + " 방향"} · {distanceText(busStop.dist_m)}</button>}
              <IncidentRows lat={home.lat} lon={home.lon} />
              <button className="today-row" type="button" onClick={() => openDaily("health")}>집 근처 병의원·약국 운영시간</button>
              <WasteGuide address={home.address}/>
              <ShopList items={shops} selected={shopCategory} onSelect={setShopCategory} onOpen={openPlace} onLoad={loadShops} loading={loadingShops} loaded={!!directory} />
              {localReview && <LocalReview />}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
