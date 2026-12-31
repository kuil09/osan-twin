"use client";

import { useEffect, useMemo, useState } from "react";
import { clayIcon, lifeIcon, placeIcon, type ClayIcon } from "@/lib/clay-icons";
import dynamic from "next/dynamic";
import { formatClock, formatDateTime, haversineM } from "@/lib/format";
import { civicPlaces } from "@/lib/map/civic-places";
import { OsanCatalog } from "./OsanCatalog";
import { Neighborhood } from "./Neighborhood";
import { CivicFeed } from "./CivicFeed";
import { CityNotices } from "./CityNotices";
import { DailyBrief } from "./DailyBrief";
import { AskTalk } from "./AskTalk";
import { Traffic, useTraffic } from "./Traffic";
import { LifeContent } from "./LifeContent";
import type { HoursMap } from "@/lib/live/hours";
import type { WeatherView } from "@/lib/live/openmeteo";
import { sites, type Site } from "@/lib/map/sites";
import { siteStatus } from "@/lib/map/site-status";
import type { HomeMarker } from "@/components/CityMap";

const CityMap = dynamic(() => import("@/components/CityMap").then((mod) => mod.CityMap), { ssr: false });

export type HomePlace = {
  name: string;
  address: string;
  dong: string;
  lat: number;
  lon: number;
};

type Apartment = {
  name: string;
  address: string;
  dong: string;
  lat: number | null;
  lon: number | null;
  school?: number;
  clinic?: number;
  library?: number;
};

type NearbyPlace = {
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
  breaks?: HoursMap;
  hours_text?: string | null;
  traits?: string[];
  child_ok?: boolean | null;
  source: string;
  url?: string | null;
  checked_at: string;
  summary?: string;
};

type LifeItem = {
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
  stop: { station_id: string; name: string; lat: number; lon: number; dist_m: number; routes: Array<{ id: string; route_no: string }> } | null;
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

function isApplication(item: LifeItem) {
  return item.category !== "문화재단 공연" && (Boolean(item.deadline) || /모집|채용|신청|접수|강좌|수강/.test([item.category, item.title].join(" ")));
}

const HOME_KEY = "osan-home";
const WEEK = ["월", "화", "수", "목", "금", "토", "일"];

function readHome(): HomePlace | null {
  try {
    const raw = localStorage.getItem(HOME_KEY);
    return raw ? JSON.parse(raw) as HomePlace : null;
  } catch {
    return null;
  }
}

function weatherKind(weather: WeatherView): "clear" | "cloud" | "rain" | "snow" {
  const label = weather.label;
  if (label.includes("눈")) return "snow";
  if (label.includes("비") || label.includes("소나기") || label.includes("뇌우")) return "rain";
  if (label.includes("흐") || label.includes("구름") || label.includes("안개")) return "cloud";
  return "clear";
}

function kindLabel(kind: string) {
  if (kind === "closed") return "오늘 문 닫음";
  if (kind === "construction") return "공사 중";
  if (kind === "open") return "영업 중";
  return "제보";
}

function markerImage(place: NearbyPlace) {
  if (place.id.startsWith("civic:")) return clayIcon(place.id.startsWith("civic:school:") ? "school" : "community_center");
  return clayIcon(place.kind === "shop" ? placeIcon(place.name, place.traits?.[0]) : place.kind);
}

function SheetIcon({ name }: { name: ClayIcon }) {
  return <img className="sheet-icon" src={clayIcon(name)} alt="" width={30} height={30} />;
}

function placeLabel(place: NearbyPlace) {
  if (place.closing_soon && place.closes_at) return `${place.closes_at} 마감`;
  if (place.open && place.closes_at) return `${place.closes_at}까지`;
  if (place.open) return "영업 중";
  return place.name;
}

function joinBits(parts: Array<string | null | undefined | false>) {
  return parts.filter((part) => Boolean(part && String(part).trim())).join(" · ");
}

function eventWhen(iso: string | null | undefined) {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.includes("T00:00")) return iso.slice(5, 10).replace("-", ".");
  if (iso.includes("T04:30")) return "";
  return formatClock(iso);
}

function dayText(value: string | null | undefined) {
  if (!value) return "";
  return value.slice(0, 10).replaceAll("-", ".");
}

function lifeWhen(item: LifeItem) {
  return joinBits([
    item.start ? dayText(item.start) : "",
    item.end && item.end !== item.start ? `~${dayText(item.end)}` : "",
    item.deadline ? `마감 ${dayText(item.deadline)}` : "",
  ]);
}

type VenueNews = { name: string; lat: number; lon: number; venue: boolean; items: LifeItem[] };

function groupVenueNews(items: LifeItem[], markers: HomeMarker[], places: NearbyPlace[]) {
  const groups = new Map<string, VenueNews>();
  const anchors = [
    ...sites,
    { name: "오산 종합운동장", lat: 37.1573642158621, lon: 127.07412366465 },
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
    if (!item || item.open === false || item.lat == null || item.lon == null || seen.has(item.id) || picked.length >= 8) return;
    if (picked.some(other => other.name.replace(/\s/g, "") === item.name.replace(/\s/g, "") &&
      haversineM(other.lat!, other.lon!, item.lat!, item.lon!) < 120)) return;
    seen.add(item.id);
    picked.push(item);
  };
  for (const kind of ["pharmacy", "shop"] as const) {
    take(payload.open_places.find(item => item.kind === kind));
  }
  for (const item of payload.open_places) take(item);
  for (const kind of ["pharmacy", "clinic", "library"] as const) {
    take(payload.places.find((item) => item.kind === kind));
  }
  for (const item of payload.life_places ?? []) {
    if (item.lat == null || item.lon == null) continue;
    take(item);
  }
  return picked;
}

function hourText(value: string | null | undefined) {
  if (!value || value.length < 9) return "휴무";
  return `${value.slice(0, 2)}:${value.slice(2, 4)}–${value.slice(5, 7)}:${value.slice(7, 9)}`;
}

function airLabel(pm10: unknown) {
  const value = Number(pm10);
  if (!Number.isFinite(value)) return "";
  if (value <= 30) return "공기 좋음";
  if (value <= 80) return "공기 보통";
  if (value <= 150) return "공기 나쁨";
  return "공기 매우 나쁨";
}

const StationTimes = dynamic(() => import("./StationTimes").then(m=>m.StationTimes),{ssr:false,loading:()=> <p>시간표를 불러오고 있습니다.</p>});

function SitePanel({ site, onBack }: { site: Site; onBack: () => void }) {
  const [status, setStatus] = useState(() => siteStatus(site));
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setStatus(siteStatus(site)); };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [site]);

  return (
    <section className={`home-sheet site-panel ${site.model==="station"?"station-panel":""}`} aria-label={site.name}>
      <div className="home-title">
        <h2>{site.name}</h2>
        <button type="button" onClick={onBack}>우리집으로</button>
      </div>
      <p className="small muted">{site.category} · {site.address}</p>
      {status && <p><strong>{status}</strong></p>}
      {site.hours && <p className="small">영업시간 {site.hours.replace(/(\d{2})(\d{2})/g, "$1:$2").replace("-", "–")}</p>}
      {site.note && <p className="small">{site.note}</p>}
      {site.model === "station" && <StationTimes />}
      {site.phone && <a href={`tel:${site.phone}`}>{site.phone}</a>}
      <AskTalk question={site.model === "station" ? "오산역에서 출발하는 일반열차와 1호선의 예매·이용 방법이 어떻게 다른가요?" : `오산시 ${site.name}에 방문하려고 합니다. 운영 시간과 휴무일, 대중교통 이용 방법을 공식 안내와 함께 알려 주세요.`} />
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
  const [site, setSite] = useState<Site | undefined>();
  const [ready, setReady] = useState(false);
  const [home, setHome] = useState<HomePlace | null>(null);
  const [pin, setPin] = useState({ lat: fallback.lat, lon: fallback.lon });
  const [query, setQuery] = useState("");
  const [weather, setWeather] = useState(initialWeather);
  const [air, setAir] = useState("");
  const [nearby, setNearby] = useState<NearbyPayload | null>(null);
  const [registerNearby, setRegisterNearby] = useState<NearbyPayload | null>(null);
  const [arrivals, setArrivals] = useState<Array<{ route_name: string | null; destination?: string | null; predict_min: string | null; remain_stops: string | null }>>([]);
  const [arrivalStatus, setArrivalStatus] = useState("");
  const [arrivalAt, setArrivalAt] = useState<string | null>(null);
  const roadFeed = useTraffic(Boolean(home));
  const [traffic, setTraffic] = useState<Array<{ road: string; speed: number }>>([]);
  const [trafficAt, setTrafficAt] = useState("");
  const [incidents, setIncidents] = useState<{ road: string; message: string; distance: number }[]>([]);
  const [incidentAt, setIncidentAt] = useState("");
  const [water, setWater] = useState<{ stale: boolean; level: string; name: string; observedAt: string; source: string } | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [posts, setPosts] = useState<OwnerPost[]>([]);
  const [sheet, setSheet] = useState<Section | "traffic" | "place" | "bus" | "life" | "venue" | "venueItem" | null>(null);
  const [venueNews, setVenueNews] = useState<VenueNews | null>(null);
  const [place, setPlace] = useState<NearbyPlace | null>(null);
  const [life, setLife] = useState<LifeItem | null>(null);
  const [pendingPosts, setPendingPosts] = useState<OwnerPost[]>([]);
  const [postText, setPostText] = useState("");

  useEffect(() => {
    const readSite = () => setSite(sites.find(item => window.location.hash === `#site-${item.id}`));
    readSite();
    window.addEventListener("hashchange", readSite);
    setHome(readHome());
    setReady(true);
    return () => window.removeEventListener("hashchange", readSite);
  }, []);

  const candidate = useMemo(() => {
    const named = apartments
      .filter((item) => item.lat != null && item.lon != null)
      .map((item) => ({ item, dist: haversineM(pin.lat, pin.lon, item.lat!, item.lon!) }))
      .sort((a, b) => a.dist - b.dist)[0];
    if (named && named.dist < 180) {
      return {
        name: named.item.name,
        address: named.item.address,
        dong: named.item.dong,
        lat: pin.lat,
        lon: pin.lon,
        school: named.item.school,
        clinic: named.item.clinic,
        library: named.item.library,
      };
    }
    return { name: fallback.name, address: "오산시", dong: fallback.dong, lat: pin.lat, lon: pin.lon };
  }, [apartments, fallback, pin]);

  const matches = query.trim()
    ? apartments.filter((item) => `${item.name} ${item.address} ${item.dong}`.includes(query.trim())).slice(0, 6)
    : [];

  useEffect(() => {
    if (home) return;
    let stop = false;
    const refresh = () => {
      if (document.hidden) return;
      void fetch(`/api/nearby?lat=${pin.lat}&lon=${pin.lon}`).then(async (response) => {
        if (!response.ok || stop) return;
        const next = await response.json() as NearbyPayload;
        if (!stop) setRegisterNearby(next);
      }).catch(() => {});
    };
    const timer = window.setTimeout(refresh, 280);
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stop = true;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [home, pin.lat, pin.lon]);

  const refreshReports = async () => {
    const response = await fetch("/api/reports");
    if (response.ok) setReports((await response.json() as { reports: Report[] }).reports);
  };

  useEffect(() => {
    if (!home) return;
    let stop = false;
    const controller = new AbortController();
    const read = async (url: string) => {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;
      const payload = await response.json();
      return stop ? null : payload;
    };
    const refresh = () => {
      if (document.hidden) return;
      void read(`/api/nearby?lat=${home.lat}&lon=${home.lon}&dong=${encodeURIComponent(home.dong)}`)
        .then((payload: NearbyPayload | null) => {
          if (!payload) return;
          setNearby(payload);
          setPlace(previous => previous && ([...payload.places, ...payload.open_places, ...payload.life_places].find(item => item.id === previous.id) ?? previous));
        }).catch(() => {});
    };
    refresh();
    const refreshTimer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    void read("/api/live").then(payload => {
      if (!payload) return;
      setWeather(payload.weather);
      setAir(airLabel(payload.openmeteo?.air_current?.pm10));
    }).catch(() => {});
    if (communityEnabled) void read("/api/reports").then(payload => { if (payload) setReports(payload.reports); }).catch(() => {});
    if (localReview) void read("/api/posts?review=1").then(payload => { if (payload) setPendingPosts(payload.posts); }).catch(() => {});
    return () => {
      stop = true;
      window.clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", refresh);
      controller.abort();
    };
  }, [home, communityEnabled, localReview]);

  const stationId = nearby?.stop?.station_id;
  useEffect(() => {
    if (!arrivalAt || arrivalStatus !== "ok") return;
    const expiry = window.setTimeout(() => {
      setArrivals([]);
      setArrivalStatus("stale");
    }, Math.max(0, Date.parse(arrivalAt) + 120000 - Date.now()));
    return () => window.clearTimeout(expiry);
  }, [arrivalAt, arrivalStatus]);
  useEffect(() => {
    if (!home || !stationId) return;
    let stop = false;
    setArrivalAt(null);
    setArrivals([]);
    setArrivalStatus("loading");
    const loadArrivals = async () => {
      if (document.visibilityState !== "visible") return;
      const response = await fetch(`/api/arrivals?stationId=${encodeURIComponent(stationId)}`).catch(() => null);
      if (stop) return;
      if (!response?.ok) {
        setArrivals([]);
        setArrivalAt(null);
        setArrivalStatus("unavailable");
        return;
      }
      const payload = await response.json() as { status?: string; arrivals: typeof arrivals; checked_at: string | null };
      if (stop) return;
      setArrivalStatus(payload.status ?? "");
      setArrivals(payload.arrivals ?? []);
      setArrivalAt(payload.checked_at);
    };
    let timer = 0;
    const startPolling = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => void loadArrivals(), 30_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadArrivals();
        startPolling();
      } else {
        window.clearInterval(timer);
      }
    };
    if (document.visibilityState === "visible") {
      void loadArrivals();
      startPolling();
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [home, stationId]);

  useEffect(() => {
    if (!home) return;
    let stop = false;
    setTraffic([]);
    setIncidents([]);
    const stamp = (feed: { stale?: boolean; fetched_at: string | null }) =>
      (feed.stale ? "이전 자료 · " : "") + formatDateTime(feed.fetched_at);
    void fetch(`/api/its?dong=${encodeURIComponent(home.dong)}`).then(async (response) => {
      if (!response.ok || stop) return;
      const payload = await response.json() as {
        traffic: { slow: Array<{ road: string; speed: number }>; fetched_at: string | null } | null;
        events: { items: Array<{ road: string; message: string; lat: number; lon: number }>; fetched_at: string | null } | null;
      };
      if (stop) return;
      if (payload.traffic) {
        setTraffic(payload.traffic.slow);
        setTrafficAt(stamp(payload.traffic));
      }
      if (payload.events) {
        setIncidents(payload.events.items.map(item => ({
          ...item, distance: Math.round(haversineM(home.lat, home.lon, item.lat, item.lon)),
        })).filter(item => item.distance <= 2000).sort((a, b) => a.distance - b.distance).slice(0, 6));
        setIncidentAt(stamp(payload.events));
      }
    }).catch(() => {});
    void fetch("/api/feeds?only=water").then(async (response) => {
      if (!response.ok || stop) return;
      const payload = await response.json() as {
        feeds: Array<{ id: string; status: string; data?: { stale?: boolean; currentLevel?: number; observedAt?: string; gauge?: { name?: string }; gauges?: Array<{ name?: string; wl_m?: string; obs_time?: string }> } }>;
      };
      const feed = payload.feeds.find((item) => item.id === "hrfco_water" && item.status === "active");
      const level = feed?.data?.currentLevel ?? feed?.data?.gauges?.[0]?.wl_m;
      if (stop || level == null) return;
      setWater({
        stale: Boolean(feed?.data?.stale),
        level: String(level),
        name: feed?.data?.gauge?.name ?? feed?.data?.gauges?.[0]?.name ?? "오산천",
        observedAt: feed?.data?.observedAt ?? feed?.data?.gauges?.[0]?.obs_time ?? "",
        source: "한강홍수통제소",
      });
    }).catch(() => {});
    return () => {
      stop = true;
    };
  }, [home]);

  useEffect(() => {
    if (!place) {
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
  }, [place]);

  const saveHome = () => {
    const next = { name: candidate.name, address: candidate.address, dong: candidate.dong, lat: candidate.lat, lon: candidate.lon };
    localStorage.setItem(HOME_KEY, JSON.stringify(next));
    setHome(next);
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

  const openPlace = (item: NearbyPlace) => {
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

  if (site) {
    return (
      <main className="map-page home-page">
        <CityMap variant="home" focus={site} busMode="off" weather={weatherKind(weather)} />
        <SitePanel key={site.id} site={site} onBack={() => {
          window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
          setSite(undefined);
        }} />
      </main>
    );
  }

  if (!home) {
    const stopDist = registerNearby?.stop?.dist_m;
    const clinicDist = registerNearby?.places.find((item) => item.kind === "clinic")?.dist_m ?? candidate.clinic;
    const libraryDist = registerNearby?.places.find((item) => item.kind === "library")?.dist_m ?? candidate.library;
    const registerMarkers: HomeMarker[] = [
      ...mapPlaces(registerNearby).flatMap((item) => item.lat == null || item.lon == null ? [] : [{
        id: item.id,
        kind: item.kind,
        lat: item.lat,
        lon: item.lon,
        label: placeLabel(item),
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
        <div className="register-bar">
          <button className="icon-btn" type="button" aria-label="처음 위치" onClick={() => setPin({ lat: fallback.lat, lon: fallback.lon })}>‹</button>
          <input className="search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="아파트·주소 검색" />
        </div>
        {matches.length ? (
          <div className="search-hits">
            {matches.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  if (item.lat == null || item.lon == null) return;
                  setPin({ lat: item.lat, lon: item.lon });
                  setQuery("");
                }}
              >
                {item.name}
              </button>
            ))}
          </div>
        ) : null}
        <CityMap variant="register" focus={pin} busMode="off" weather={weatherKind(weather)} markers={registerMarkers} onCenterChange={setPin} />
        <section className="home-sheet register-sheet">
          <div className="sheet-handle" />
          <div className="home-title">
            <strong>{candidate.name}</strong>
            <span>{candidate.dong}</span>
          </div>
          <p className="small muted">{candidate.address}</p>
          <div className="dist-row">
            {stopDist != null ? <span>버스 {stopDist}m</span> : null}
            {clinicDist != null ? <span>병원 {clinicDist}m</span> : null}
            {libraryDist != null ? <span>도서관 {libraryDist}m</span> : null}
          </div>
          <p className="small">아침엔 집 앞 버스와 날씨를, 잠들기 전엔 내일 일정과 신청 마감을 확인하세요.</p>
          <button className="home-save" type="button" onClick={saveHome}>집 등록</button>
        </section>
      </main>
    );
  }

  const openPlaces = nearby?.open_places ?? [];
  const raining = weatherKind(weather) === "rain";
  const markers: HomeMarker[] = [
    { id: "home", kind: "home", lat: home.lat, lon: home.lon, label: "", image: clayIcon("home") },
    ...mapPlaces(nearby).flatMap((item) => item.lat == null || item.lon == null ? [] : [{
      id: item.id,
      kind: item.kind,
      lat: item.lat,
      lon: item.lon,
      label: placeLabel(item),
      image: markerImage(item),
      open: Boolean(item.open),
      closingSoon: item.closing_soon,
    }]),
    ...(nearby?.stop ? [{
      id: "stop",
      kind: "stop" as const,
      lat: nearby.stop.lat,
      lon: nearby.stop.lon,
      label: nearby.stop.name,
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
      id: place.id, kind: "library", lat, lon, label: placeLabel(place), image: markerImage(place),
      open: Boolean(place.open), closingSoon: place.closing_soon,
    });
  }
  const venueGroups = groupVenueNews(lifeItems, markers, [
    ...openPlaces, ...(nearby?.places ?? []), ...(nearby?.life_places ?? []),
  ]);
  for (const [id, group] of venueGroups) {
    const shortName = group.name.replace(/등학교/g, "").replace("중학교", "중").replace("행정복지센터", "센터");
    const title = shortName.length > 8 ? shortName.slice(0, 7) + "…" : shortName;
    markers.push({
      id, kind: "event", lat: group.lat, lon: group.lon,
      newsCount: group.items.length, venue: group.venue,
      label: `${title} · 소식 ${group.items.length}건`, image: clayIcon("news"),
    });
  }
  const onMarker = (marker: HomeMarker) => {
    const news = venueGroups.get(marker.id);
    if (news) {
      setVenueNews(news);
      setSheet("venue");
      return;
    }
    if (marker.id.startsWith("civic:")) {
      const [name,addr,note] = marker.lines ?? [];
      openPlace({ id: marker.id, name, addr, summary: note, kind: "shop", lat: marker.lat, lon: marker.lon,
        dist_m: home ? Math.round(haversineM(home.lat,home.lon,marker.lat,marker.lon)) : null,
        open: null, closes_at: null, closing_soon: false, source: "", checked_at: "", traits: [] });
      return;
    }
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
      description: "지역 행사와 학교 일정, 공공기관 안내를 모았어요.",
      items: (nearby?.local_events ?? []).filter(item => !isApplication(item)),
    },
    apply: {
      title: "모집·지원", icon: "recruitment",
      description: "강좌와 참여자 모집, 생활 지원 사업의 신청 방법을 확인하세요.",
      items: [...(nearby?.local_events ?? []).filter(isApplication), ...(nearby?.life?.programs ?? [])],
    },
    changes: {
      title: "동네 변화", icon: "development",
      description: "도로 공사와 개발 계획, 가게 개업·폐업 소식이에요.",
      items: [...(nearby?.changes ?? []), ...(nearby?.life?.roads ?? []), ...(nearby?.life?.businesses ?? [])],
    },
  } as const;
  const feed = sheet === "news" || sheet === "apply" || sheet === "changes" ? feeds[sheet] : null;
  const siblings = place && !place.id.startsWith("civic:") ? (nearby?.places ?? []).filter((item) => item.kind === place.kind && item.id !== place.id).slice(0, 4) : [];
  const todayWeekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", weekday: "short" }).format(new Date());
  const todayIndex = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(todayWeekday);

  return (
    <main className="map-page home-page">
      <div className="home-top">
        <button className="home-chip" type="button" onClick={() => setSheet("today")}>
          <img src={clayIcon("home")} alt="" />
          <span>
            <strong>{home.name}</strong>
            <em>{home.dong}</em>
          </span>
        </button>
        <button className="icon-btn" type="button" aria-label="집 위치" onClick={() => { localStorage.removeItem(HOME_KEY); setHome(null); setNearby(null); setSheet(null); }}>⌖</button>
      </div>
      <DailyBrief
        weather={weather} air={air} loaded={Boolean(nearby)} stop={nearby?.stop?.name}
        arrival={arrivals[0]} arrivalAt={arrivalAt} arrivalStatus={arrivalStatus}
        places={openPlaces} events={lifeItems} onSheet={setSheet}
        onEvent={item => { setLife(item); setSheet("life"); }} onPharmacy={openPlace}
      />
      <CityMap
        variant="home"
        roadFeed={roadFeed}
        focus={home}
        weather={weatherKind(weather)}
        busMode="nearby"
        nearbyRoutes={(nearby?.routes ?? []).map((route) => route.id)}
        markers={markers}
        onMarker={onMarker}
      />
      <nav className="home-dock" aria-label="동네 정보">
        {sections.map(({ id, label, icon }) => (
          <button key={id} type="button" aria-pressed={sheet === id} onClick={() => setSheet(sheet === id ? null : id)}>
            <img src={clayIcon(icon)} alt="" width={36} height={36} draggable={false} />{label}
          </button>
        ))}
      </nav>

      {sheet ? (
        <section key={sheet} className={`home-sheet detail-sheet${sections.some(({ id }) => id === sheet) ? " dock-sheet" : ""}`}>
          <div className="sheet-handle" />
          <button className="sheet-close" type="button" onClick={() => setSheet(null)}>닫기</button>
          {sheet === "traffic" && <Traffic feed={roadFeed} />}
          {sheet === "bus" && nearby?.stop ? (
            <>
              <h2><SheetIcon name="bus_stop" />집 앞 버스</h2>
              <p className="small muted">{nearby.stop.name} · {nearby.stop.dist_m}m</p>
              {arrivals.length ? arrivals.map((item, index) => (
                <p key={`${item.route_name}-${index}`} className="arrival-row">
                  <b>{item.route_name}</b>
                  <span className="arrival-dest">{item.destination ? `${item.destination} 방면` : ""}</span>
                  <span>{Number(item.predict_min) <= 1 ? "곧 도착" : `${item.predict_min}분`}</span>
                  <em>{Number(item.remain_stops) > 0 ? `${item.remain_stops}정류장 전` : ""}</em>
                </p>
              )) : <p className="small muted">{arrivalStatus === "loading" ? "도착 예정 시간을 조회하고 있습니다." : arrivalStatus === "limited" ? "버스정보 조회 한도로 실시간 예측이 일시 중단됐습니다." :
                arrivalStatus === "stale" ? "도착 정보 갱신이 늦어지고 있어요. 새 예측이 들어올 때까지 경유 노선을 보여드릴게요." :
                arrivalStatus === "unavailable" ? "현재 도착정보를 받을 수 없습니다." : "지금은 도착 예정인 버스가 없습니다."}</p>}
              {!arrivals.length && nearby.stop.routes.length > 0 && <p className="small">경유 노선 · {Array.from(new Set(nearby.stop.routes.map(route => route.route_no))).join(", ")}</p>}
              {arrivalAt ? <p className="small muted">{formatClock(arrivalAt)} 기준 · 도로 상황에 따라 달라질 수 있습니다.</p> : null}
            </>
          ) : null}
          {sheet === "place" && place ? (
            <>
              <div className="place-head">
                <img src={markerImage(place)} alt="" />
                <div>
                  <h2>{place.name}</h2>
                  <p>{joinBits([place.open ? "영업 중" : place.open === false ? "지금은 영업시간이 아닙니다" : place.hours ? "오늘 운영 여부는 매장에 문의하세요" : "", place.closes_at ? `${place.closes_at}까지` : "", place.dist_m != null ? `${place.dist_m}m` : "위치 미확인"])}</p>
                </div>
              </div>
              {place.hours ? (
                <div className="week-hours">
                  <p className="small muted">요일별 영업시간</p>
                  <div className="week-row">
                    {WEEK.map((day, index) => (
                      <span key={day} className={index === todayIndex ? "on" : ""}>
                        <b>{day}</b>
                        {hourText(place.hours?.[String(index + 1)])}
                        {place.breaks?.[String(index+1)] && <small>휴게 {hourText(place.breaks[String(index+1)])}</small>}
                      </span>
                    ))}
                  </div>
                </div>
              ) : place.hours_text ? <p className="small">{place.hours_text}</p> : null}
              {place.id === "pl-025" && <p>음식 제공은 오후 8시 30분에 끝납니다.</p>}
              {["pl-019","pl-020"].includes(place.id) && <p>장날에는 휴무일이 달라질 수 있어요.</p>}
              {place.summary ? <p className="small">{place.summary}</p> : null}
              {place.traits?.length ? <p className="small">{place.traits.join(" · ")}</p> : null}
              {place.child_ok ? <p className="small">아이 동반</p> : null}
              <p className="small muted">{place.addr || "주소 없음"}</p>
              {place.tel ? <p className="small">{place.tel}</p> : null}
              {communityEnabled && <div className="report-row">
                <button type="button" onClick={() => void sendReport("closed", place.id)}>오늘 문 닫음</button>
                <button type="button" onClick={() => void sendReport("construction", place.id)}>공사 중</button>
              </div>}
              {siblings.length ? <p className="small muted">근처 {place.kind === "pharmacy" ? "약국" : place.kind === "clinic" ? "병원" : "장소"}</p> : null}
              {siblings.map((item) => (
                <button key={item.id} className="today-row" type="button" onClick={() => openPlace(item)}>
                  {joinBits([item.name, item.open ? "영업 중" : "", item.closes_at ? `${item.closes_at}까지` : "", item.dist_m != null ? `${item.dist_m}m` : "위치 미확인"])}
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
              {posts.map((post) => (
                <p key={post.id} className="small">{post.body} · {formatClock(post.created_at)}</p>
              ))}
              {communityEnabled && <div className="owner-post">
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
              <p className="small muted">수수료와 유료 순위 없음</p>
            </>
          ) : null}
          {sheet === "venue" && venueNews ? (
            <>
              <h2><SheetIcon name="news" />{venueNews.name}</h2>
              <p className="small muted">소식 {venueNews.items.length}건</p>
              {venueNews.items.map(item => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("venueItem"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                  <span className="small muted">{joinBits([lifeWhen(item), item.category])}</span>
                </button>
              ))}
            </>
          ) : null}
          {(sheet === "life" || sheet === "venueItem") && life ? (
            <>
              {sheet === "venueItem" && <button type="button" className="chip-btn" onClick={() => setSheet("venue")}>‹ 소식 목록</button>}
              <h2><SheetIcon name={lifeIcon(life)} />{life.title}</h2>
              <p className="small muted">{joinBits([lifeWhen(life), life.place, !life.place && life.dong])}</p>
              <LifeContent item={life} />
              {life.address ? <p className="small muted">{life.address}</p> : null}
              {life.affected ? <p className="small">영향: {life.affected}</p> : null}
              {life.comment_how ? <p className="small">{life.comment_how}</p> : null}
              {(life.positions ?? []).map((position, index) => (
                <p key={index} className="small">
                  {joinBits([position.who, position.stance, position.reason])}
                </p>
              ))}
            </>
          ) : null}
          {feed ? (
            <>
              <h2><SheetIcon name={feed.icon} />{feed.title}</h2>
              <p className="small muted">{feed.description}</p>
              {sheet === "news" && <><CityNotices /><CivicFeed /></>}
              {!nearby ? <p>동네 정보를 불러오는 중이에요.</p> : !feed.items.length && !(sheet === "news" && nearby.events.length) ? <p>현재 표시할 항목이 없어요.</p> : null}
              {feed.items.map(item => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                  <span className="small muted">{joinBits([
                    item.kind === "change" ? joinBits([item.affected, item.deadline && `의견 마감 ${dayText(item.deadline)}`]) : lifeWhen(item),
                    item.kind === "program" ? "오산시 지원" : item.place || item.dong,
                  ])}</span>
                </button>
              ))}
              {sheet === "news" && (nearby?.events ?? []).slice(0, 4).map((event) => (
                <p key={event.title} className="today-row"><span><SheetIcon name="news" />{event.title}</span><span className="small muted">{eventWhen(event.published_at)}</span></p>
              ))}
            </>
          ) : null}
          {sheet === "today" ? (
            <>
              <h2><SheetIcon name="today" />지금 주변</h2>
              <Neighborhood lat={home.lat} lon={home.lon} />
              <OsanCatalog />
              <p className="small muted">{weather.label} · {formatClock(weather.observed_at)}{weather.source === "kma" ? "" : " · 추정"}</p>
              {nearby?.stop ? <button className="today-row" type="button" onClick={() => setSheet("bus")}>{nearby.stop.name} · {nearby.stop.dist_m}m</button> : null}
              {raining && water ? <p className="today-row">{water.name} · {water.level}m<span className="small muted"> · {water.stale ? "오래된 값 · " : ""}{formatDateTime(water.observedAt)} 관측</span></p> : null}
              <button type="button" className="today-row" onClick={()=>setSheet("traffic")}>도로별 평균속도 보기</button>
              {incidents.map((item, index) => (
                <p key={index} className="today-row">돌발 · {item.distance}m · {joinBits([item.road, item.message])}</p>
              ))}
              {incidents.length ? <p className="small muted">{incidentAt}</p> : null}
              {traffic.length ? traffic.map((item) => (
                <p key={item.road} className="today-row">{item.road} · {item.speed}km/h</p>
              )) : null}
              {trafficAt && traffic.length ? <p className="small muted">{home.dong || "오산시"} 경유 도로 평균 · {trafficAt}</p> : null}
              {openPlaces.slice(0, 6).map((item) => (
                <button key={item.id} className="today-row" type="button" onClick={() => openPlace(item)}>
                  {joinBits([item.name, item.dist_m != null ? `${item.dist_m}m` : "", item.closes_at ? `${item.closes_at}까지` : "영업 중"])}
                </button>
              ))}
              {[...(nearby?.life_places ?? []).filter((item) => item.lat == null), ...(nearby?.life_places ?? []).filter((item) => item.lat != null)].slice(0, 8).map((item) => (
                <button key={item.id} className="today-row" type="button" onClick={() => openPlace(item)}>
                  {joinBits([item.name, item.dist_m != null ? `${item.dist_m}m` : "위치 미확인", item.hours_text])}
                </button>
              ))}
              {(nearby?.life?.waste ?? []).slice(0, 3).map((item) => (
                <button key={item.id} className="today-row" type="button" onClick={() => { setLife(item); setSheet("life"); }}>
                  <span><SheetIcon name={lifeIcon(item)} />{item.title}</span>
                </button>
              ))}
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
              {reports.filter((report) => !report.target_id).map((report) => (
                <p key={report.id} className="today-row"><SheetIcon name="report" />{kindLabel(report.kind)} · {formatClock(report.created_at)}</p>
              ))}
              {communityEnabled && <div className="report-row">
                <button type="button" onClick={() => void sendReport("closed")}>오늘 문 닫음</button>
                <button type="button" onClick={() => void sendReport("construction")}>공사 중</button>
              </div>}
              {nearby ? <p className="small muted">영업 여부는 현재 한국 시간 기준</p> : null}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
