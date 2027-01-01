import type { EventsFile, TwinEvent } from "@/lib/data";
import { seoulDay } from "@/lib/service-day";
import { municipalCalendar } from "@/lib/municipal-calendar";
import { applicationTiming, lastCourseMonth, onMilestone, validMilestones, type DatedNotice } from "@/lib/life-timing";
import { currentNotices, manualNotices, noticeKey, type Notice } from "@/lib/live/notice-feed";
import civicLinks from "@/lib/map/civic-links.json";
import { placeProfile, roadAddress, type PlaceProfile } from "./place-format";
import {
  articleTime,
  publicHref,
  readIncoming,
  recentBusiness,
  scheduleCurrent,
  seoulToday,
  shiftSeoulDate,
  type PilotArea,
  type SourceItem,
} from "@/lib/incoming";

export type LifePosition = {
  stance: string;
  who: string;
  reason: string;
  url: string | null;
};

export type LifeRecord = DatedNotice & {
  bid_closes_at?: string;
  visible_until?: string;
  highlights?: {day:string;label:string}[];
  published_at?: string;
  profile?: PlaceProfile;
  audience?: string;
  benefit?: string;
  contact?: string;
  how_to_apply?: string;
  brief?: string;
  extra_label?: string;
  payments?: { child: string; annual: number; years: number }[];
  category?: string;
  id: string;
  kind: "event" | "program" | "waste" | "road" | "business" | "place" | "change";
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
  reference_date?: string;
  source_id?: string;
  start: string | null;
  end: string | null;
  apply_at?: string | null;
  apply_from?: string | null;
  deadline_at?: string | null;
  deadline: string | null;
  hours_text: string | null;
  traits: string[];
  child_ok: boolean | null;
  affected: string;
  comment_how: string | null;
  positions: LifePosition[];
};

type RawEvent = DatedNotice & {
  highlights?: LifeRecord["highlights"];
  notice_url?: string;
  published_at?: string;
  id: string;
  title: string;
  category?: string;
  start?: string | null;
  end?: string | null;
  apply_at?: string | null;
  apply_from?: string | null;
  deadline_at?: string | null;
  deadline?: string | null;
  place?: string | null;
  audience?: string | null;
  summary?: string | null;
  lat?: number | null;
  lon?: number | null;
  dong?: string | null;
  source?: string | null;
  url?: string | null;
  url_kind?: string | null;
  checked_at?: string | null;
  benefit?: string | null;
  contact?: string | null;
};

type RawPlace = {
  id: string;
  name: string;
  category?: string | null;
  address?: string | null;
  phone?: string | null;
  hours?: string | null;
  specialty?: string | null;
  official_designations?: string[] | null;
  kid_friendly?: boolean | null;
  context_note?: string | null;
  lat?: number | null;
  lon?: number | null;
  dong?: string | null;
  source?: string | null;
  url?: string | null;
  url_kind?: string | null;
  checked_at?: string | null;
};

type RawChange = {
  published_at?: string;
  bid_closes_at?: string;
  visible_until?: string;
  address?: string;
  place?: string;
  id: string;
  what: string;
  contact?: string;
  extra_url?: string;
  category?: string | null;
  status?: string | null;
  impact?: string | null;
  affected_groups?: string[] | null;
  positions?: Array<{ stance?: string; who?: string; reason?: string; url?: string | null; url_kind?: string | null }>;
  public_comment_deadline?: string | null;
  how_to_comment?: string | null;
  lat?: number | null;
  lon?: number | null;
  dong?: string | null;
  source?: string | null;
  url?: string | null;
  url_kind?: string | null;
  checked_at?: string | null;
};

type LifeFile = {
  generated_at?: string;
  support_programs?: Array<Record<string, unknown> & { payments?: LifeRecord["payments"] }>;
  waste_rules?: Array<Record<string, unknown>>;
  constructions_and_closures?: Array<Record<string, unknown>>;
  recent_business_changes?: Array<Record<string, unknown>>;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function coord(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function blankRecord(partial: Partial<LifeRecord> & Pick<LifeRecord, "id" | "kind" | "title">): LifeRecord {
  return {
    summary: "",
    place: "",
    address: "",
    phone: "",
    lat: null,
    lon: null,
    dong: "",
    source: "",
    url: null,
    extra_url: null,
    checked_at: "",
    start: null,
    end: null,
    deadline: null,
    hours_text: null,
    traits: [],
    child_ok: null,
    affected: "",
    comment_how: null,
    positions: [],
    ...partial,
  };
}

function bagPriceText(value: unknown, standard: unknown) {
  if (!value || typeof value !== "object") return "";
  const basis = text((standard as { reference_date?: unknown } | null)?.reference_date);
  const list = Object.entries(value as Record<string, unknown>)
    .map(([group, prices]) => {
      if (typeof prices === "string") return `${group.replaceAll("_", " ")} ${prices}`;
      if (!prices || typeof prices !== "object") return "";
      const bits = Object.entries(prices as Record<string, unknown>).map(([size, price]) => `${size} ${price}원`);
      return `${group.replaceAll("_", " ")} ${bits.join(", ")}`;
    })
    .filter(Boolean)
    .join("\n");
  return basis ? `봉투·마대 가격 기준일 ${basis}\n${list}` : list;
}

export async function loadPilot() {
  return readIncoming<PilotArea>("pilot.json");
}

export function homePoint(pilot: PilotArea | null) {
  const point = pilot?.default_home_point;
  if (point && Number.isFinite(point.lat) && Number.isFinite(point.lon)) {
    return {
      lat: point.lat,
      lon: point.lon,
      name: point.name,
      dong: point.dong ?? pilot?.dong ?? "",
    };
  }
  if (pilot && Number.isFinite(pilot.lat) && Number.isFinite(pilot.lon)) {
    return { lat: pilot.lat, lon: pilot.lon, name: pilot.name, dong: pilot.dong ?? "" };
  }
  return null;
}

// Public representative or academic office numbers checked against the
// matching civic-links school homepage footers on 2026-12-31.
const schoolPhones: Record<string, string> = {
  "운암초등학교": "대표 031-376-1595",
  "성호초등학교": "대표 031-374-2046",
  "오산초등학교": "교무실 031-374-2304",
  "대호초등학교": "교무실 031-378-3182",
  "원동초등학교": "교무실 031-372-3430",
  "운암중학교": "교무실 031-376-2691",
  "오산중학교": "대표 031-371-9000",
  "성호중학교": "교무실 031-374-0146",
  "운암고등학교": "교무실 031-370-5303",
};

export async function loadNeighborhood(today = seoulToday(), notices: Notice[] = []) {
  const [pilot, eventsFile, lifeFile, placesFile, changesFile, sourcesFile] = await Promise.all([
    readIncoming<PilotArea>("pilot.json"),
    readIncoming<{ generated_at?: string; items?: RawEvent[] }>("local_events.json"),
    readIncoming<LifeFile>("osan_life.json"),
    readIncoming<{ generated_at?: string; items?: RawPlace[] }>("places.json"),
    readIncoming<{ generated_at?: string; items?: RawChange[] }>("changes.json"),
    readIncoming<{ items?: SourceItem[] }>("sources.json"),
  ]);

  const now = new Date();
  const reference = today === seoulToday(now) ? now : new Date(today + "T00:00:00+09:00");
  const snapshot = eventsFile?.items ?? [];
  const municipal = municipalCalendar(today);
  const urls = new Set(snapshot.flatMap(item => [noticeKey(item.url), noticeKey(item.notice_url)]));
  for (const item of municipal) urls.add(noticeKey(item.url));
  // Once a term ends, its remaining action replaces it instead of producing
  // a second notice for the same school or another month of the old term.
  const reviewed = manualNotices.map(item=>{
    if(!item.end || item.end>=today) return item;
    const next=validMilestones(item).find(m=>m.day>=today);
    return next ? onMilestone(item,next) : item;
  });
  const additions = currentNotices([...reviewed, ...notices], today).filter(item => !urls.has(noticeKey(item.url)));
  const events = [...additions, ...snapshot] as RawEvent[];
  const activeEvents = events
    .filter((item) => (!item.published_at || item.published_at.slice(0,10)<=today) &&
      (scheduleCurrent(item, today) || lastCourseMonth(item)>=today.slice(0,7)) &&
      (item.start || item.end || !applicationTiming(item, reference).expired))
    .map((item) => {
      const school = item.category?.includes("학사일정") || item.category==="가정통신문"
        ? civicLinks.find(entry => entry.name === item.place?.split(" (")[0]) : undefined;
      return blankRecord({
        id: item.id,
        kind: "event",
        published_at: item.published_at,
        highlights:item.highlights,
        milestones:item.milestones,
        period_parts:item.period_parts,
        visit_hours:item.visit_hours,
        enrollment:item.enrollment,
        community_term:item.community_term,
        course_months:item.course_months,
        event_booking:item.event_booking,
        event_label:item.event_label,
        event_at:item.event_at,
        sessions:item.sessions,
        category: item.category,
        title: item.title,
        summary: item.summary ?? "",
        audience: item.audience ?? "",
        benefit: item.benefit ?? "",
        contact: item.contact || (school && schoolPhones[school.name]) || "",
        place: item.place ?? "",
        lat: coord(item.lat),
        lon: coord(item.lon),
        dong: item.dong ?? "",
        source: item.source ?? "",
        url: school && item.category!=="가정통신문" ? publicHref(item.notice_url) ?? publicHref(school.url) : publicHref(item.url, item.url_kind),
        extra_url: publicHref(school?.schedule ?? (school?.label === "학사일정" ? school.menu : null)),
        checked_at: item.checked_at ?? "",
        start: item.start ?? null,
        end: item.end ?? null,
        apply_from: item.apply_from,
        apply_at: item.apply_at,
        deadline_at: item.deadline_at,
        deadline: item.deadline ?? null,
      });
    });

  const programs = (lifeFile?.support_programs ?? []).flatMap((item) => {
    // Booking and top-up services have their own destinations. Keep closed
    // rounds out of both the map feed and the welfare list.
    if (item.site_id || item.service_link || (item.valid_until && text(item.valid_until) < today)) return [];
    const benefit = item.payments?.map(({ child, annual, years }) =>
      child + " " + annual * years + "만 원" + (years > 1 ? " (매년 " + annual + "만 원씩 " + years + "년)" : "")
    ).join("\n") || text(item.benefit);
    const summary = [text(item.target), benefit, text(item.how_to_apply), text(item.contact)].filter(Boolean).join("\n");
    if (!summary) return [];
    return [blankRecord({
      id: text(item.id),
      kind: "program",
      title: text(item.name) || text(item.title),
      audience: text(item.target),
      benefit,
      payments: item.payments,
      how_to_apply: text(item.how_to_apply),
      contact: text(item.contact),
      brief: text(item.brief),
      summary,
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: text(item.dong),
      source: text(item.source),
      url: publicHref(text(item.url) || null, text(item.url_kind) || null),
      extra_url: publicHref(text(item.extra_url)),
      extra_label: text(item.extra_label),
      checked_at: text(item.checked_at),
    })];
  });

  const waste = (lifeFile?.waste_rules ?? []).map((item) =>
    blankRecord({
      id: text(item.id),
      kind: "waste",
      title: item.collector ? text(item.area) + " 수거 문의" : "쓰레기 배출 시간과 봉투 가격",
      phone: text(item.contact),
      summary: item.collector ? [text(item.collector),text(item.contact)].filter(Boolean).join(" · ") :
        [text(item.disposal_time),bagPriceText(item.bag_prices_krw, item.bag_price_standard)].filter(Boolean).join("\n"),
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: text(item.dong),
      source: text(item.source),
      url: publicHref(text(item.url) || null, text(item.url_kind) || null),
      checked_at: text(item.checked_at),
    }),
  );

  const roads = (lifeFile?.constructions_and_closures ?? [])
    .filter(item => !item.visible_until || today <= text(item.visible_until))
    .map((item) =>
      blankRecord({
        id: text(item.id),
        kind: "road",
        visible_until: text(item.visible_until) || undefined,
        title: text(item.title),
        summary: [
          text(item.status), text(item.impact),
          text(item.period),
        ].filter(Boolean).join("\n"),
        lat: coord(item.lat),
        lon: coord(item.lon),
        dong: text(item.dong),
        source: text(item.source),
        url: publicHref(text(item.url) || null, text(item.url_kind) || null),
        extra_url: publicHref(text(item.extra_url) || null, null),
        checked_at: text(item.checked_at),
      }),
    );

  const businesses = (lifeFile?.recent_business_changes ?? [])
    .filter((item) => recentBusiness({ date: text(item.date) || null, deadline: text(item.deadline) || null }, today))
    .filter((item) => !applicationTiming({ deadline:text(item.deadline), deadline_at:text(item.deadline_at) }, reference).expired)
    .map((item) => {
      const permit = item.url === "https://file.localdata.go.kr/file/general_restaurants/info";
      return blankRecord({
        id: text(item.id),
        kind: "business",
        category: text(item.category),
        deadline_at: text(item.deadline_at) || null,
        title: text(item.title) || text(item.name),
        contact: text(item.contact),
        summary: item.url_kind === "download_page"
          ? text(item.status)
          : [text(item.status) || text(item.change), text(item.note)].filter(Boolean).join("\n"),
        place: text(item.name),
        address: text(item.address),
        lat: coord(item.lat),
        lon: coord(item.lon),
        dong: text(item.dong),
        source: permit ? "행정안전부 일반음식점 인허가정보" : text(item.source),
        source_id: permit ? "src-014" : undefined,
        url: publicHref(text(item.url) || null, text(item.url_kind) || null),
        checked_at: text(item.checked_at),
        reference_date: text(item.reference_date) || undefined,
        start: text(item.date) || null,
        deadline: text(item.deadline) || null,
      });
    });

  const places = (placesFile?.items ?? []).map((item) =>
    blankRecord({
      id: item.id,
      kind: "place",
      category: item.category ?? undefined,
      title: item.name,
      profile: placeProfile(item),
      summary: [item.specialty, item.context_note].filter(Boolean).join("\n"),
      place: item.name,
      address: roadAddress(item.address ?? ""),
      phone: item.phone ?? "",
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: item.dong ?? "",
      source: item.source ?? "",
      url: publicHref(item.url, item.url_kind),
      checked_at: item.checked_at ?? "",
      hours_text: item.hours ?? null,
      traits: [item.category, ...(item.official_designations ?? [])].filter((value): value is string => Boolean(value)),
      child_ok: item.kid_friendly ?? null,
    }),
  );

  // Procurement dates belong to vendors. Never convert them into an
  // application deadline, a public comment period or a resident outage.
  const changes = (changesFile?.items ?? []).filter(item =>
    (!item.published_at || item.published_at <= today) &&
    (!item.visible_until || today <= item.visible_until) &&
    (!item.bid_closes_at || reference.getTime() < Date.parse(item.bid_closes_at))
  ).map((item) =>
    blankRecord({
      id: item.id,
      kind: "change",
      title: item.what,
      category: item.category ?? undefined,
      published_at: item.published_at,
      bid_closes_at: item.bid_closes_at,
      visible_until: item.visible_until,
      place: item.place ?? "",
      address: item.address ?? "",
      contact: item.contact,
      extra_url: publicHref(item.extra_url ?? null, "permalink"),
      summary: [item.status, item.impact].filter(Boolean).join("\n"),
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: item.dong ?? "",
      source: item.source ?? "",
      url: publicHref(item.url, item.url_kind),
      checked_at: item.checked_at ?? "",
      deadline: item.public_comment_deadline ?? null,
      affected: (item.affected_groups ?? []).join(", "),
      comment_how: item.how_to_comment ?? null,
      positions: (item.positions ?? []).map((position) => ({
        stance: position.stance ?? "",
        who: position.who ?? "",
        reason: position.reason ?? "",
        url: publicHref(position.url, position.url_kind),
      })),
    }),
  );

  return {
    pilot,
    today,
    events: [...activeEvents, ...municipal],
    programs,
    waste,
    roads,
    businesses,
    places,
    changes,
    sources: sourcesFile?.items ?? [],
    generated_at: eventsFile?.generated_at ?? lifeFile?.generated_at ?? "",
  };
}

export function lifeSearchText(item: LifeRecord) {
  return [
    item.title,
    item.summary, item.audience, item.benefit, item.contact,
    item.place,
    item.address,
    item.dong,
    item.source,
    item.affected,
    ...item.positions.map((position) => `${position.who} ${position.stance} ${position.reason}`),
  ].join(" ");
}

// Calendar and nearby views read the archive directly. Restrict them to the
// same public institutions as the events feed, even in mixed-source files.
const publicBoards = new Map([
  ["https://www.osan.go.kr", /^오산시(?:청|보건소)?(?:\s|$)/],
  ["https://www.osancouncil.go.kr", /^오산시의회(?:\s|$)/],
  ["https://www.osuc.or.kr", /^오산도시공사(?:\s|$)/],
]);

function regionalSource({ source_type, sources }: TwinEvent) {
  if (source_type !== "official_board" && source_type !== "official_feed") return;
  return sources.find(({ publisher, url }) => {
    const link = URL.parse(url);
    if (!link || link.username || link.password) return false;
    if (source_type === "official_board") return publicBoards.get(link.origin)?.test(publisher);
    // Only accept releases already authenticated by the public feed loaders.
    return (publisher === "오산시 공식 블로그" && /^https:\/\/blog\.naver\.com\/osan_si\/\d+$/.test(url)) ||
      (/^(?:오산시|오산문화재단|오산시립미술관) 공식 유튜브$/.test(publisher) &&
        /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(url));
  });
}

function newsStamp(value: string) {
  if (!/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|\+09:00))?$/.test(value)) return;
  const day = value.slice(0, 10);
  const time = Date.parse(value.length === 10 ? day + "T00:00:00+09:00" : value);
  if (Number.isFinite(time) && new Date(day).toISOString().slice(0, 10) === day) return time;
}

export function regionalNews(file: EventsFile, dong: string, today: string) {
  const saved = newsStamp(file.generated_at_kst);
  if (saved === undefined) return [];
  const local = dong.trim();
  const start = shiftSeoulDate(today, 1 - Math.min(30, Math.max(1, file.freshness_window_days || 30)));
  const news = [];
  for (const event of file.events) {
    if (local && !event.dongs.some(name => name.includes(local) || name.includes("전체"))) continue;
    if (/공시송달|선거운동|후원계좌/.test(event.title)) continue;
    const source = regionalSource(event);
    const posted = articleTime(event.published_at_kst, file.generated_at_kst);
    if (!source || !posted) continue;
    const time = newsStamp(posted);
    // Live feed rows can be newer than the accompanying board archive.
    const status = file.board_fetch_status?.[source.publisher];
    const limit = event.source_type === "official_feed" && status?.status === "ok" &&
      "asOf" in status && typeof status.asOf === "string" ? newsStamp(status.asOf) : saved;
    if (time === undefined || limit === undefined || time > limit) continue;
    const date = seoulDay(new Date(time)).date;
    if (date < start || date > today) continue;
    news.push({
      title: event.title,
      category: event.category,
      published_at: posted,
      dongs: event.dongs,
      source: source.publisher,
      url: source.url,
      summary: event.summary ?? "",
    });
    if (news.length === 8) break;
  }
  return news;
}
