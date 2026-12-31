import { checkedDay } from "@/lib/service-day";
import type { HomeMarker } from "@/components/CityMap";
import { isDining, isLocalShop } from "../public-exposure";
import { clayIcon, lifeIcon } from "../clay-icons";
import { eventDates, type DatedNotice } from "../life-timing";

type LifeItem = DatedNotice & {
  kind: string;
  category?: string;
  id: string;
  title: string;
  summary: string;
  place: string;
  address: string;
  lat: number | null;
  lon: number | null;
  source: string;
  checked_at?:string;
  url: string | null;
  start: string | null;
  end: string | null;
  deadline: string | null;
};

function when(item: LifeItem) {
  if (item.kind==="event" || item.period_parts?.length) return eventDates(item);
  return [item.start, item.end && item.end !== item.start ? item.end : "", item.deadline ? `마감 ${item.deadline}` : ""]
    .filter(Boolean)
    .join(" · ");
}

export type CityLife = Record<"places" | "events" | "changes" | "programs" | "roads" | "waste" | "businesses", LifeItem[]>;

function sourceLine(item:LifeItem) {
  const day=checkedDay(item.checked_at);
  return [item.source,day && day+" 확인"].filter(Boolean).join(" · ");
}

// These operators host public notices for municipal sites outside go.kr.
// Allow their exact hosts only, without trusting unrelated subdomains.
const operators = new Set([
  "english.osanmv.com", "www.osanidream.or.kr", "www.osansports.or.kr",
  "onycc.or.kr", "www.odycenter.or.kr", "www.osgwc.or.kr", "www.osanwelfare.co.kr",
]);

export function officialMapUrl(raw?: string | null) {
  if (!raw || !URL.canParse(raw)) return;
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port) return;
  const domains = ["go.kr", "goehs.kr", "osuc.or.kr"];
  if (operators.has(url.hostname) || domains.some(host => url.hostname === host || url.hostname.endsWith("." + host))) return url.href;
}

export function cityMarkers(payload: CityLife) {
  const markers: HomeMarker[] = [];
  // The market, arts hall, library and offices have dedicated models and
  // controls. Keep public events at those venues separate from the venue.
  for (const item of payload.places) {
    if (!isLocalShop(item) || !item.title.trim() || item.lat == null || item.lon == null || isDining(item)) continue;
    markers.push({
      id:item.id, kind:"shop", lat:item.lat, lon:item.lon, label:item.title,
      image:clayIcon(lifeIcon(item)), href:officialMapUrl(item.url),
      lines:[item.address,item.summary,sourceLine(item)].filter(Boolean),
    });
  }
  for (const section of ["events","changes","programs","roads","waste","businesses"] as const) {
    for (const item of payload[section]) {
      if (item.lat == null || item.lon == null || isDining(item)) continue;
      markers.push({
        id:item.id, kind:"event", lat:item.lat, lon:item.lon, label:item.title,
        image:clayIcon(lifeIcon(item)), href:officialMapUrl(item.url),
        lines:[when(item),item.place,item.summary,sourceLine(item)].filter(Boolean),
      });
    }
  }
  return markers;
}

export function markerCaption(marker: Pick<HomeMarker, "kind" | "label">) {
  return marker.kind === "stop" ? "정류장 · " + marker.label : marker.label;
}

export function markerDetail(marker: HomeMarker) {
  const title = markerCaption(marker) || "생활 정보";
  return {
    title,
    lines:[...new Set(marker.lines?.filter(line => !!line && line !== title))],
    href:officialMapUrl(marker.href),
  };
}
