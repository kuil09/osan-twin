import { placeProfile, roadAddress, type PlaceProfile } from "./place-format";
import {
  articleTime,
  publicHref,
  readIncoming,
  recentBusiness,
  scheduleCurrent,
  seoulToday,
  type PilotArea,
  type SourceItem,
} from "@/lib/incoming";

export type LifePosition = {
  stance: string;
  who: string;
  reason: string;
  url: string | null;
};

export type LifeRecord = {
  profile?: PlaceProfile;
  audience?: string;
  benefit?: string;
  contact?: string;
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
  start: string | null;
  end: string | null;
  deadline: string | null;
  hours_text: string | null;
  traits: string[];
  child_ok: boolean | null;
  affected: string;
  comment_how: string | null;
  positions: LifePosition[];
};

type RawEvent = {
  id: string;
  title: string;
  category?: string;
  start?: string | null;
  end?: string | null;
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
  id: string;
  what: string;
  category?: string | null;
  status?: string | null;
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
  support_programs?: Array<Record<string, unknown>>;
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

function bagPriceText(value: unknown) {
  if (!value || typeof value !== "object") return "";
  return Object.entries(value as Record<string, unknown>)
    .map(([group, prices]) => {
      if (typeof prices === "string") return `${group.replaceAll("_", " ")} ${prices}`;
      if (!prices || typeof prices !== "object") return "";
      const bits = Object.entries(prices as Record<string, unknown>).map(([size, price]) => `${size} ${price}원`);
      return `${group.replaceAll("_", " ")} ${bits.join(", ")}`;
    })
    .filter(Boolean)
    .join(" · ");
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

export async function loadNeighborhood(today = seoulToday()) {
  const [pilot, eventsFile, lifeFile, placesFile, changesFile, sourcesFile] = await Promise.all([
    readIncoming<PilotArea>("pilot.json"),
    readIncoming<{ generated_at?: string; items?: RawEvent[] }>("local_events.json"),
    readIncoming<LifeFile>("osan_life.json"),
    readIncoming<{ generated_at?: string; items?: RawPlace[] }>("places.json"),
    readIncoming<{ generated_at?: string; items?: RawChange[] }>("changes.json"),
    readIncoming<{ items?: SourceItem[] }>("sources.json"),
  ]);

  const events = (eventsFile?.items ?? [])
    .filter((item) => scheduleCurrent(item, today))
    .map((item) =>
      blankRecord({
        id: item.id,
        kind: "event",
        category: item.category,
        title: item.title,
        summary: item.summary ?? "",
        audience: item.audience ?? "",
        benefit: item.benefit ?? "",
        contact: item.contact ?? "",
        place: item.place ?? "",
        lat: coord(item.lat),
        lon: coord(item.lon),
        dong: item.dong ?? "",
        source: item.source ?? "",
        url: item.url_kind === "api_query" && item.url?.startsWith("https://open.neis.go.kr/hub/SchoolSchedule?")
          ? "https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=1"
          : publicHref(item.url, item.url_kind),
        checked_at: item.checked_at ?? eventsFile?.generated_at ?? "",
        start: item.start ?? null,
        end: item.end ?? null,
        deadline: item.deadline ?? null,
      }),
    );

  const programs = (lifeFile?.support_programs ?? []).map((item) =>
    blankRecord({
      id: text(item.id),
      kind: "program",
      title: text(item.name) || text(item.title),
      summary: [text(item.target), text(item.benefit), text(item.how_to_apply), text(item.contact)].filter(Boolean).join(" "),
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: text(item.dong),
      source: text(item.source),
      url: publicHref(text(item.url) || null, text(item.url_kind) || null),
      checked_at: text(item.checked_at),
    }),
  );

  const waste = (lifeFile?.waste_rules ?? []).map((item) =>
    blankRecord({
      id: text(item.id),
      kind: "waste",
      title: item.collector ? text(item.area) + " 수거 문의" : "쓰레기 배출 시간과 봉투 가격",
      phone: text(item.contact),
      summary: item.collector ? [text(item.collector),text(item.contact)].filter(Boolean).join(" · ") :
        [text(item.disposal_time),bagPriceText(item.bag_prices_krw)].filter(Boolean).join("\n"),
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: text(item.dong),
      source: text(item.source),
      url: publicHref(text(item.url) || null, text(item.url_kind) || null),
      checked_at: text(item.checked_at),
    }),
  );

  const roads = (lifeFile?.constructions_and_closures ?? []).map((item) =>
    blankRecord({
      id: text(item.id),
      kind: "road",
      title: text(item.title),
      summary: [text(item.status), text(item.impact), text(item.period)].filter(Boolean).join(" "),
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
    .map((item) =>
      blankRecord({
        id: text(item.id),
        kind: "business",
        title: text(item.title) || text(item.name),
        summary: [text(item.status), text(item.change), text(item.note), text(item.contact)].filter(Boolean).join(" "),
        place: text(item.name),
        address: text(item.address),
        lat: coord(item.lat),
        lon: coord(item.lon),
        dong: text(item.dong),
        source: text(item.source),
        url: publicHref(text(item.url) || null, text(item.url_kind) || null),
        checked_at: text(item.checked_at),
        start: text(item.date) || null,
        deadline: text(item.deadline) || null,
      }),
    );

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
      checked_at: item.checked_at ?? placesFile?.generated_at ?? "",
      hours_text: item.hours ?? null,
      traits: [item.category, ...(item.official_designations ?? [])].filter((value): value is string => Boolean(value)),
      child_ok: item.kid_friendly ?? null,
    }),
  );

  const changes = (changesFile?.items ?? []).map((item) =>
    blankRecord({
      id: item.id,
      kind: "change",
      title: item.what,
      summary: [item.category, item.status].filter(Boolean).join(" "),
      lat: coord(item.lat),
      lon: coord(item.lon),
      dong: item.dong ?? "",
      source: item.source ?? "",
      url: publicHref(item.url, item.url_kind),
      checked_at: item.checked_at ?? changesFile?.generated_at ?? "",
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
    events,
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

export { articleTime };
