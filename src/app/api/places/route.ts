import { after } from "next/server";
import { getOpenPlaces } from "@/lib/live/places";

export const preferredRegion = "icn1";
export const dynamic = "force-dynamic";

const minute = 60_000;
const productionHost = "osan-twin.vercel.app";
// Cache only the public city directory, including its serialization. Collapse
// simultaneous edge misses. Never key by raw host, query, cookies or user data.
type Snapshot = { until: number; body: Promise<string> };
const snapshots = new Map<boolean, Snapshot>();

function directory(production: boolean) {
  const now = Date.now();
  const last = snapshots.get(production);
  if (last && now >= last.until - minute && now < last.until) return last;
  const snapshot:Snapshot = {
    until: (Math.floor(now / minute) + 1) * minute,
    body: getOpenPlaces(production ? productionHost : "", job => after(job))
      .then(places => {
        if (Number.isSafeInteger(places.validUntil)) snapshot.until=Math.min(snapshot.until,places.validUntil);
        return JSON.stringify(places);
      })
      .catch(error => {
        if (snapshots.get(production) === snapshot) snapshots.delete(production);
        throw error;
      }),
  };
  snapshots.set(production, snapshot);
  return snapshot;
}

export async function GET(request: Request) {
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const production = host.split(",")[0].trim().toLowerCase().replace(/:443$/, "") === productionHost;
  let snapshot = directory(production);
  let body = await snapshot.body;
  // A slow initial read may have crossed a change in opening hours.
  if (Date.now() >= snapshot.until) {
    snapshot = directory(production);
    body = await snapshot.body;
  }
  const ttl = Math.min(30, Math.floor((snapshot.until - Date.now()) / 1000));
  return new Response(body, { headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store",
  } });
}
