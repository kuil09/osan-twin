import { DAY_MS, seoulDay } from "../service-day";
import { cachedAt } from "./cache";

export const publisherTtl = 30 * 60_000;

// Recombining overlapping feeds is not a fresh publisher check. A partial
// outage shortens the lifetime without extending any contributing source.
export function publisherExpiry(keys:string[], retry=publisherTtl, now=Date.now()) {
  const day=seoulDay(new Date(now)).date;
  const midnight=Date.parse(day+"T00:00:00+09:00")+DAY_MS;
  return Math.min(midnight,now+retry,...keys.map(k=>(cachedAt(k)??now)+publisherTtl));
}

export function publicationHeaders(until:number, partial=false) {
  const seconds=Math.max(0,Math.floor((until-Date.now())/1000));
  const browser=Math.min(partial?15:60,seconds);
  return {"Cache-Control":`public, max-age=${browser}, s-maxage=${seconds}, must-revalidate`};
}
