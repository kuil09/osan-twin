"use client";

import { homeCandidate, type Apartment } from "@/lib/home-candidate";
import { HOME_RADIUS_M, orderForHome, shopDirectory, locationMatch } from "@/lib/home-range";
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
import { formatClock, formatDateTime, haversineM, safeHttpUrl } from "@/lib/format";
import { civicPlaces } from "@/lib/map/civic-places";
import { OsanCatalog } from "./OsanCatalog";
import { Neighborhood } from "./Neighborhood";
import { CivicFeed } from "./CivicFeed";
import { CityNotices } from "./CityNotices";
import trafficCameras from "@/lib/map/traffic-cameras.json";
import { BusPanel, platformRoutes, type BusStop } from "./BusPanel";
import { useArrivals } from "@/lib/live/use-arrivals";
import { WaterLevelPanel } from "./WaterLevelPanel";
import { WeatherPanel } from "./WeatherPanel";
import { todayWeatherLabel, weatherKind, type Dust } from "@/lib/weather-status";
import { HealthList, type HealthKind } from "./HealthList";
import { homeHealth, type MedicalBatch } from "@/lib/home-health";
import { DailyBrief } from "./DailyBrief";
import { pollNearby } from "@/lib/live/poll-nearby";
import { Traffic, TrafficBar, useTraffic, IncidentRows } from "./Traffic";
import { applicationTiming, isApplication, eventDates as lifeWhen, referenceLabel, type ApplicationDates } from "@/lib/life-timing";
import { LifeContent } from "./LifeContent";
import type { Activity, HoursMap } from "@/lib/live/hours";
import type { WeatherView } from "@/lib/live/openmeteo";
import { sites, type Site } from "@/lib/map/sites";
import { pollJson } from "@/lib/live/client-cache";
import { OpeningHours } from "./OpeningHours";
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

type LifeItem = ApplicationDates & {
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

type NearbyPayload = {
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

type Report = {
  id: string;
  kind: string;
  target_id: string | null;
  note: string | null;
  created_at: string;
  yes_count: number;
  no_count: number;
};

type OwnerPost = {
  id: string;
  place_id: string;
  place_name?: string | null;
  body: string;
  status: string;
  created_at: string;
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

function kindLabel(kind: string) {
  if (kind === "closed") return "오늘 문 닫음";
  if (kind === "construction") return "공사 중";
  if (kind === "open") return "영업 중";
  return "제보";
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

function eventWhen(iso: string | null | undefined, today: string) {
  if (!iso || iso.includes("T04:30")) return "";
  const dateOnly = iso.length === 10;
  const stamp = new Date(iso);
  if (Number.isNaN(stamp.getTime())) return "";
  const day = dateOnly ? iso : seoulDay(stamp).date;
  const time = !dateOnly && formatClock(iso);
  const date = day === today ? "오늘" : dayText(day.slice(0, 4) === today.slice(0, 4) ? day.slice(5) : day);
  return time && time !== "00:00" ? date + " " + time : date;
}

function dayText(value: string | null | undefined) {
  return value?.slice(0, 10).replaceAll("-", ".") ?? "";
}

type VenueNews = { name: string; lat: number; lon: number; venue: boolean; items: LifeItem[] };

function groupVenueNews(items: LifeItem[], markers: HomeMarker[], places: NearbyPlace[]) {
  const groups = new Map<string, VenueNews>();
  const anchors = [
    ...sites,
    ...markers.filter(m => m.kind !== "home" && m.kind !== "stop").map(m => ({
      name: m.lines?.[0] || places.find(p => p.id === m.id)?.name || m.label,
      lat: m.lat, lon: m.lon,
    })),
  ];
  const key = (name: string) => name.replace(/\s/g, "").replace(/주민자치센터|주민센터/g, "행정복지센터");
  for (const item of items) {
    const { lat, lon } = item;
    if (lat == null || lon == null) continue;
    const title = item.place?.split(/\s*[(,]| 내 | 대공연장/)[0].trim() || "";
    const normalized = key(title);
    // Some school schedules use more precise coordinates than the campus.
    // Avoid grouping unrelated tenants solely because their buildings touch.
    const anchor = anchors.find(a => {
      if (Math.abs(a.lat - lat) > .001 || Math.abs(a.lon - lon) > .0015) return false;
      const distance = haversineM(lat, lon, a.lat, a.lon);
      return distance < 3 || (distance < 110 && a.name.split(" · ").some(n => key(n) === normalized));
    });
    const name = anchor?.name || title || item.dong || "동네 소식";
    const existing = [...groups.values()].find(group => {
      const distance = haversineM(group.lat, group.lon, lat, lon);
      return distance < 3 || (distance < 110 && normalized && key(group.name) === normalized);
    });
    const id = `venue:${anchor?.lat ?? lat},${anchor?.lon ?? lon}`;
    const group = existing ?? groups.get(id) ?? {
      name, lat: anchor?.lat ?? lat, lon: anchor?.lon ?? lon, venue: Boolean(anchor), items: [],
    };
    if (!existing) groups.set(id, group);
    if (!group.items.some(entry => entry.id === item.id)) group.items.push(item);
  }
  return groups;
}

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

const CivicPlacePanel = dynamic(() => import("./CivicPlacePanel").then(m => m.CivicPlacePanel), {loading:()=> <p>시설 안내를 열고 있어요.</p>});
const Camping = dynamic(() => import("./Camping").then(m => m.Camping), {ssr:false,loading:()=> <p>캠핑장 이용 안내를 열고 있어요.</p>});
const StationTimes = dynamic(() => import("./StationTimes").then(m=>m.StationTimes),{ssr:false,loading:()=> <p>시간표를 불러오고 있습니다.</p>});

function SitePanel({ site, onClose, onBack, previous }: { site: Site; onClose: () => void; onBack?: () => void; previous?: string|null }) {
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
        {site.phone && !municipal && <a href={"tel:" + site.phone}>전화 {site.phone}</a>}
        <VisitLink name={site.name} lat={site.lat} lon={site.lon}/>
      </div>}
      {municipal && <FacilityDetails name={site.name} />}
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
  const [weatherDate,setWeatherDate] = useState("");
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
  const [vehicle, setVehicle] = useState<MapVehicle>();
  const [camera, setCamera] = useState<typeof trafficCameras.items[number]>();
  const roadFeed = useTraffic(ready);
  const [reports, setReports] = useState<Report[]>([]);
  const [posts, setPosts] = useState<OwnerPost[]>([]);
  type Sheet = Section | "site" | "weather" | "civic" | "vehicle" | "traffic" | "cameras" | "health" | "place" | "bus" | "life" | "venue" | "venueItem";
  const [civic, setCivic] = useState<HomeMarker | null>(null);
  const [venueNews, setVenueNews] = useState<VenueNews | null>(null);
  const [place, setPlace] = useState<NearbyPlace | null>(null);
  const [life, setLife] = useState<LifeItem | null>(null);
  const [clockTick, updateClock] = useState(0);
  useEffect(() => {
    const boundaries:number[] = [];
    const now = Date.now();
    for (const item of [...(nearby?.local_events ?? []), ...(life ? [life] : [])]) {
      const {opens,at} = applicationTiming(item);
      if(item.apply_from) boundaries.push(opens ?? Date.parse(item.apply_from+"T00:00:00+09:00"));
      if(item.deadline) boundaries.push(at ?? Date.parse(item.deadline+"T00:00:00+09:00")+86_400_000);
      if(item.start) boundaries.push(Date.parse(item.start+"T00:00:00+09:00"));
    }
    const next = Math.min(...boundaries.filter(t=>t>now));
    if (next === Infinity) return;
    const advance = () => updateClock(n=>n+1);
    const visible = () => { if (!document.hidden && Date.now() >= next) advance() };
    const timer = setTimeout(advance, Math.min(next-now+10,2_147_000_000));
    document.addEventListener("visibilitychange", visible);
    return () => {clearTimeout(timer);document.removeEventListener("visibilitychange", visible)};
  }, [nearby,life,clockTick]);
  const [pendingPosts, setPendingPosts] = useState<OwnerPost[]>([]);
  const [postText, setPostText] = useState("");
  const selection = {selectedSite, life, place, civic, venueNews, camera,vehicle,healthKind,healthDate,weatherDate,placeDate};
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
    setWeatherDate(value.weatherDate);
    setPlaceDate(value.placeDate);
  });
  const setSheet = useCallback((next:Sheet|null,hash?:string,adopt?:boolean) => {
    if (isUsageEvent(next)) recordUsage(next);
    if (next === "site" && adopt && hash?.startsWith("#site-osan-station")) recordUsage("station");
    openPanel(next,hash,adopt);
  }, [openPanel]);
  const site = sheet === "site" ? selectedSite : undefined;
  const closeSite = useCallback(() => setSheet(null),[setSheet]);
  useEffect(() => {
    const readSite = (event?:HashChangeEvent) => {
      const route = location.hash;
      const hash = route === "#site-osan-station/tomorrow" ? "#site-osan-station" : route;
      const found = sites.find(item => hash === "#site-" + item.id);
      if (!found || ownsEntry()) return;
      // A #site link from the map already created a history entry. A direct
      // link starts on the facility and adds one in-page route back to the map.
      if (!event) history.replaceState(history.state, "", location.pathname+location.search);
      setSite(found);
      setSheet("site", route, Boolean(event));
    };
    readSite();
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
      window.removeEventListener("hashchange", readSite);
      window.removeEventListener("osan:home", goHome);
    };
  }, [apartments, fallback.lat, fallback.lon, fallback.name, setSheet, ownsEntry]);

  const candidate = useMemo(() => homeCandidate(pin, apartments), [apartments,pin]);

  useEffect(() => {
    if ((home && !editing) || !candidate.inside) return;
    const lat = pin.lat, lon = pin.lon;
    return pollNearby<NearbyPayload>({ lat, lon }, data => {
      setPinFailure(undefined);
      setPreviewNearby({lat, lon, data});
    }, 280, (retry,asOf)=>setPinFailure({lat,lon,retry,asOf}));
  }, [home, editing, candidate.inside, pin.lat, pin.lon]);

  useEffect(() => {
    if (!home || editing) return;
    return pollNearby<NearbyPayload>(home, payload => {
      setFailure(undefined);
      setNearby(payload);
      setPlace(previous => previous && ([...payload.places, ...payload.open_places, ...payload.life_places].find(item => item.id === previous.id) ?? previous));
    }, 0, (retry,asOf)=>setFailure({lat:home.lat,lon:home.lon,retry,asOf}));
  }, [home, editing]);

  const refreshReports = async () => {
    const response = await fetch("/api/reports");
    if (response.ok) setReports((await response.json() as { reports: Report[] }).reports);
  };

  useEffect(() => {
    if (!home) return;
    let stop = false;
    const controller = new AbortController();
    const read = async (url: string) => {
      const response = await fetch(url, { signal:controller.signal });
      if (!response.ok) return null;
      const payload = await response.json();
      return stop ? null : payload;
    };
    const stopWeather = pollJson<{weather: WeatherView; openmeteo?:{air_current?: Dust}}>("/api/live", 900_000, payload => {
      if (!payload || stop) return;
      setWeather(payload.weather);
      setAir(payload.openmeteo?.air_current);
    });
    if (communityEnabled) void read("/api/reports").then(payload => { if (payload) setReports(payload.reports); }).catch(() => {});
    if (localReview) void read("/api/posts?review=1").then(payload => { if (payload) setPendingPosts(payload.posts); }).catch(() => {});
    return () => {
      stop = true;
      stopWeather();
      controller.abort();
    };
  }, [home, communityEnabled, localReview]);

  useEffect(() => {
    if (place?.kind !== "shop" || !communityEnabled) {
      setPosts([]);
      return;
    }
    let stop = false;
    void fetch(`/api/posts?placeId=${encodeURIComponent(place.id)}`).then(async (response) => {
      if (!response.ok || stop) return;
      setPosts((await response.json() as { posts: OwnerPost[] }).posts);
    });
    return () => {
      stop = true;
    };
  }, [place, communityEnabled]);

  const saveHome = () => {
    if (!candidate.inside) return;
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

  const sendReport = async (kind: string, targetId?: string) => {
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, target_type: targetId ? "place" : "point", target_id: targetId, lat: home?.lat, lon: home?.lon }),
    });
    if (response.ok) await refreshReports();
  };

  const vote = async (reportId: string, choice: "yes" | "no") => {
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report_id: reportId, vote: choice }),
    });
    if (response.ok) await refreshReports();
  };

  const openDaily = (section:"health"|"weather",date="") => {
    if (section==="health") { setHealthKind("clinic"); setHealthDate(date); }
    else setWeatherDate(date);
    setSheet(section);
  };
  const openPlace = (item: NearbyPlace, date="") => {
    setPlaceDate(date);
    setPlace(item);
    setSheet("place");
  };

  const lifeItems = [
    ...(nearby?.local_events ?? []),
    ...(nearby?.life?.programs ?? []),
    ...(nearby?.life?.roads ?? []),
    ...(nearby?.life?.businesses ?? []),
    ...(nearby?.life?.waste ?? []),
    ...(nearby?.changes ?? []),
  ];
  if (!ready) return <main className="map-page home-page" />;

  if (site && (!home || editing)) {
    return <main className="map-page home-page">
      <CityMap variant="home" activeId={site.name} roadFeed={roadFeed} focus={site} busMode="off" weather={weatherKind(weather)} />
      <SitePanel key={site.id} site={site} onClose={closeSite} />
    </main>;
  }

  if (!home || editing) {
    const browsingCameras = sheet === "cameras";
    const trafficOpen = browsingCameras || sheet === "traffic";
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
        {!trafficOpen && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
        {!trafficOpen && <div className="register-bar">
          {editing && <button className="edit-house" type="button" onClick={() => { setEditing(false); setNearHome(true); setRecenter(n => n + 1); }}>취소</button>}
          <span className="pin-help">지도를 움직여 집을 가운데에 맞춰 주세요</span>
        </div>}
        <CityMap roadFeed={roadFeed} variant="register" recenter={recenter} focus={pin} busMode="off" weather={weatherKind(weather)}
          markers={browsingCameras ? cameraMarkers : registerMarkers}
          onCenterChange={trafficOpen ? undefined : setPin}
          preview={trafficOpen ? (browsingCameras && camera) || pin : undefined}
          activeId={browsingCameras && camera ? "camera:" + camera.id : undefined}
          onMarker={browsingCameras ? marker => setCamera(trafficCameras.items.find(item => "camera:" + item.id === marker.id)) : undefined} />
        {trafficOpen ?
          <section className="home-sheet detail-sheet" key={sheet} aria-label="교통 정보">
            <div className="panel-actions">
              {previous === "traffic" && <button className="sheet-back" type="button" onClick={back}>‹ 도로 상황</button>}
              <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
            </div>
            <Traffic feed={roadFeed} cameras={sheet === "cameras"} onOpen={setSheet} camera={camera} onCamera={setCamera} />
          </section> :
        <section className="home-sheet register-sheet">
          <div className="sheet-handle" />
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
          <button className="home-save" type="button" onClick={saveHome} disabled={!candidate.inside}>{!candidate.inside ? "오산시 안으로 지도를 옮겨 주세요" : editing ? "이 위치로 변경" : "집 등록"}</button>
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
  ]);
  for (const marker of markers) {
    if (marker.kind !== "life" && marker.kind !== "library") continue;
    const count = facilityCount(marker.label, today);
    if (count) marker.newsCount = count;
  }
  for (const [id, group] of venueGroups) {
    markers.push({
      id, kind: "event", lat: group.lat, lon: group.lon,
      newsCount: group.items.length + facilityCount(group.name, today), venue: group.venue,
      label: group.name, image: clayIcon("news"),
    });
  }
  const onMarker = (marker: HomeMarker) => {
    if (marker.kind==="bus" && marker.vehicle) {
      setVehicle(marker.vehicle);
      setSheet("vehicle");
      return;
    }
    if (marker.id.startsWith("camera:")) {
      setCamera(trafficCameras.items.find(item => "camera:" + item.id === marker.id));
      setSheet("cameras");
      return;
    }
    if (marker.kind === "home") {
      setSheet("today");
      return;
    }
    const news = venueGroups.get(marker.id);
    if (news) {
      setVenueNews(news);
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
      setSheet("bus");
      return;
    }
    const found = [...(nearby?.open_places ?? []), ...(nearby?.places ?? []), ...(nearby?.life_places ?? [])].find((item) => item.id === marker.id);
    if (found) {
      openPlace(found);
      return;
    }
  };
  const feeds = {
    news: {
      title: "행사·공지", icon: "news",
      description: "집 근처와 같은 동의 소식부터 보여드려요.",
      items: orderForHome(home,(nearby?.local_events ?? []).filter(item => !isApplication(item))),
    },
    apply: {
      title: "모집·지원", icon: "recruitment",
      description: "",
      items: (nearby?.local_events ?? []).filter(item=>isApplication(item)).sort((a,b)=>(a.deadline||a.apply_from||"").localeCompare(b.deadline||b.apply_from||"")),
    },
    changes: {
      title: "동네 변화", icon: "development",
      description: "도로 공사와 개발 계획, 가게 인허가·폐업 신고를 모았어요.",
      items: orderForHome(home,[...(nearby?.changes ?? []), ...(nearby?.life?.roads ?? []), ...(nearby?.life?.businesses ?? [])]),
    },
  } as const;
  const feedPlace = (item:LifeItem) => {
    const caption = item.kind==="business" ? item.dong : item.place || item.dong;
    const {rank,distance} = locationMatch(home,item);
    if (rank===2 || !Number.isFinite(distance)) return caption;
    return joinBits([caption, "집에서 직선 "+distanceText(distance)]);
  };
  const feed = sheet === "news" || sheet === "apply" || sheet === "changes" ? feeds[sheet] : null;
  const preview = site ?? (sheet === "cameras" ? camera ?? home :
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
        busMode="nearby"
        nearbyRoutes={platformRoutes(busStop)}
        markers={sheet === "cameras" ? cameraMarkers : markers}
        activeId={site ? site.name : sheet === "cameras" && camera ? "camera:" + camera.id : sheet === "place" ? place?.id : sheet === "civic" ? civic?.label : sheet === "venue" ? venueNews?.name : undefined}
        onMarker={onMarker}
      />
      {site && <SitePanel key={site.id} site={site} onClose={closeSite} onBack={back} previous={previousLabel} />}
      {!sheet && !site && <TrafficBar feed={roadFeed} onOpen={setSheet} />}
      {!site && (!sheet || sections.some(section => section.id === sheet)) && <nav className="home-dock" aria-label="동네 정보">
        {sections.map(({ id, label, icon }) => (
          <button key={id} type="button" aria-pressed={sheet === id} onClick={() => setSheet(sheet === id ? null : id)}>
            <Image unoptimized src={clayIcon(icon)} alt="" width={36} height={36} draggable={false} />{label}
          </button>
        ))}
      </nav>}

      {!site && sheet ? (
        <section key={sheet+depth} aria-label="상세 안내" className={`home-sheet detail-sheet${sections.some(({ id }) => id === sheet) ? " dock-sheet" : ""}`}>
          <div className="panel-actions">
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
          {(sheet === "traffic" || sheet === "cameras") && <Traffic feed={roadFeed} cameras={sheet === "cameras"} onOpen={setSheet} camera={camera} onCamera={setCamera} />}
          {sheet === "weather" && <WeatherPanel weather={weather} air={air} tomorrow={weatherDate===seoulDay(new Date(Date.now()+DAY_MS)).date} />}
          {sheet === "health" && <>
            <h2>집 근처 병의원·약국</h2>
            {!nearby && !unavailable && <p role="status">집 근처 병의원과 약국을 찾고 있어요.</p>}
            {nearby && <HealthList kind={healthKind} onKind={setHealthKind} places={health} selected={healthDate} onDate={setHealthDate} onOpen={openPlace} previous={!!unavailable} />}
          </>}
          {sheet === "vehicle" && vehicle && <section className="vehicle-info">
            <h2><SheetIcon name={vehicle.is_village ? "village_bus" : "bus"} />
              {vehicle.route_no.replace(/번$/,"")}번 {vehicle.is_village ? "마을버스" : "버스"}</h2>
            <p className="small muted">{formatDateTime(vehicle.collected_at)} 위치 기준</p>
            {vehicle.station_name && <p>{vehicle.station_name} 부근</p>}
            {vehicle.next_stop && vehicle.next_stop!==vehicle.station_name && (
              <p>경로상 다음 정류장 · <strong>{vehicle.next_stop}</strong></p>
            )}
            {busStop && <button type="button" className="today-row" onClick={()=>setSheet("bus")}>
              <strong>집 앞 버스 보기 ›</strong>
              <span className="small">{busStop.name} 정류장 · 도착 정보와 운행표</span>
            </button>}
          </section>}
          {sheet === "bus" && <BusPanel data={bus} stop={busStop} stops={nearby?.stops} onSelect={s => setStopId(s.station_id)} />}
          {sheet === "place" && place ? (
            <>
              <PlaceDetails place={place} icon={markerImage(place)} initialDate={placeDate}/>
              {communityEnabled && place.kind==="shop" && <div className="report-row">
                <button type="button" onClick={() => void sendReport("closed", place.id)}>오늘 문 닫음</button>
                <button type="button" onClick={() => void sendReport("construction", place.id)}>공사 중</button>
              </div>}
              {siblings.length > 0 && <h3>{place.name}에서 가까운 {place.kind === "pharmacy" ? "약국" : place.kind === "clinic" ? "병의원" : place.kind === "library" ? "도서관" : isDining(place) ? "음식점" : "가게"}</h3>}
              {siblings.map(({item,distance}) => (
                <button key={item.id} className="health-row" type="button" onClick={() => openPlace(item,placeDate)}>
                  <span><b>{item.name}</b>{(!placeDate || placeDate===today) && item.activity?.text && <small>{item.activity.text}</small>}</span>
                  <span>{distanceText(distance)}</span>
                </button>
              ))}
              {reports.filter((report) => report.target_id === place.id).map((report) => (
                <div className="report-card" key={report.id}>
                  <strong><SheetIcon name="report" />{kindLabel(report.kind)}</strong>
                  <span className="small muted">{formatClock(report.created_at)} · 맞아요 {report.yes_count} · 아니에요 {report.no_count}</span>
                  <div className="report-row">
                    <button type="button" onClick={() => void vote(report.id, "yes")}>맞아요</button>
                    <button type="button" onClick={() => void vote(report.id, "no")}>아니에요</button>
                    <button type="button" onClick={() => void fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ report_id: report.id, flag: true }) }).then(() => refreshReports())}>신고</button>
                  </div>
                </div>
              ))}
              {place.kind==="shop" && posts.filter(post=>post.place_id===place.id).map((post) => (
                <p key={post.id} className="small">{post.body} · {formatClock(post.created_at)}</p>
              ))}
              {communityEnabled && place.kind==="shop" && <div className="owner-post">
                <input value={postText} onChange={(event) => setPostText(event.target.value)} placeholder="가게 소식" />
                <button
                  type="button"
                  onClick={() => {
                    void fetch("/api/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ place_id: place.id, place_name: place.name, body: postText }) }).then(async (response) => {
                      if (!response.ok) return;
                      setPostText("");
                      const list = await fetch(`/api/posts?placeId=${encodeURIComponent(place.id)}`);
                      if (list.ok) setPosts((await list.json() as { posts: OwnerPost[] }).posts);
                      if (!localReview) return;
                      const review = await fetch("/api/posts?review=1");
                      if (review.ok) setPendingPosts((await review.json() as { posts: OwnerPost[] }).posts);
                    });
                  }}
                >
                  등록
                </button>
              </div>}
            </>
          ) : null}
          {sheet === "venue" && venueNews ? (
            <>
              <h2><SheetIcon name="news" />{venueNews.name}</h2>
              {venueNews.items.map(item => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("venueItem"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                  <span className="small muted date-lines">{joinBits([lifeWhen(item), item.category])}</span>
                </button>
              ))}
              {markers.some(m=>m.label===venueNews.name && m.id.startsWith("civic:school:")) ?
                <CivicPlacePanel marker={markers.find(m=>m.label===venueNews.name && m.id.startsWith("civic:school:"))!} home={home} compact /> :
                <FacilityDetails name={venueNews.name}/>}
            </>
          ) : null}
          {(sheet === "life" || sheet === "venueItem") && life ? (
            <>

              <h2><SheetIcon name={lifeIcon(life)} />{life.title}</h2>
              <p className="small muted date-lines">{joinBits([lifeWhen(life), life.kind === "business" ? life.dong : life.place || life.dong])}</p>
              <LifeContent item={life} />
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
          ) : null}
          {feed ? (
            <>
              <h2><SheetIcon name={feed.icon} />{feed.title}</h2>
              {feed.description && <p className="small muted">{feed.description}</p>}
              {sheet === "apply" && feed.items.length > 0 && <h3>접수 일정</h3>}
              {sheet === "news" && <><CityNotices /><CivicFeed /></>}
              {!nearby ? !unavailable && <p>동네 정보를 불러오는 중이에요.</p> : !feed.items.length && sheet !== "apply" && sheet !== "news" ? <p>현재 표시할 항목이 없어요.</p> : null}
              {feed.items.map(item => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                  <span className="small muted date-lines">{joinBits([
                    item.kind === "change" ? joinBits([item.affected, item.deadline && `의견 마감 ${dayText(item.deadline)}`]) : lifeWhen(item),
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
              {sheet === "news" && (nearby?.events ?? []).slice(0, 4).map(event => {
                const url = safeHttpUrl(event.url);
                const content = <>
                  <span><SheetIcon name="news" />{event.title}</span>
                  <span className="small muted">{joinBits([
                    eventWhen(event.published_at, today), event.source,
                    url && (event.source.startsWith("오산시청") ? "공고 읽기 ↗" : "기사 읽기 ↗"),
                  ])}</span>
                </>;
                return url ? <a key={url} className="today-row" href={url} target="_blank" rel="noreferrer">{content}</a>
                  : <p key={event.title} className="today-row">{content}</p>;
              })}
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
              {busStop && <button className="today-row" type="button" onClick={() => setSheet("bus")}>버스 · {busStop.name} {busStop.direction && busStop.direction + " 방향"} · {distanceText(busStop.dist_m)}</button>}
              <IncidentRows lat={home.lat} lon={home.lon} />
              <button className="today-row" type="button" onClick={() => openDaily("health")}>집 근처 병의원·약국 운영시간</button>
              <WasteGuide address={home.address}/>
              <ShopList items={shops} selected={shopCategory} onSelect={setShopCategory} onOpen={openPlace} onLoad={loadShops} loading={loadingShops} loaded={!!directory} />
              {pendingPosts.length ? <p className="small muted">검토할 사장님 소식</p> : null}
              {pendingPosts.map((post) => (
                <div key={post.id} className="report-card">
                  <strong>{post.place_name || "가게 소식"}</strong>
                  <span className="small"> · {post.body}</span>
                  <div className="report-row">
                    <button type="button" onClick={() => void fetch("/api/posts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: post.id, status: "published" }) }).then(async (response) => {
                      if (!response.ok) return;
                      const review = await fetch("/api/posts?review=1");
                      if (review.ok) setPendingPosts((await review.json() as { posts: OwnerPost[] }).posts);
                    })}>공개</button>
                    <button type="button" onClick={() => void fetch("/api/posts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: post.id, status: "rejected" }) }).then(async (response) => {
                      if (!response.ok) return;
                      const review = await fetch("/api/posts?review=1");
                      if (review.ok) setPendingPosts((await review.json() as { posts: OwnerPost[] }).posts);
                    })}>숨김</button>
                  </div>
                </div>
              ))}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
