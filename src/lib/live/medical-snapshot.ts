// Server only. Only the two complete public NMC projections can enter this
// cache. Neither household coordinates nor a provider payload are accepted.
import { gzipSync, gunzipSync } from "node:zlib";
import { publicPhone } from "@/lib/share";
import type { HoursMap } from "@/lib/live/hours";

export type MedicalKind = "clinic" | "pharmacy";
export type MedicalRow = {
  id:string; name:string; addr:string; tel:string; lat:number; lon:number;
  hours:HoursMap; category?:string;
};
export type MedicalList = { collected_at:string; items:MedicalRow[] };
type Directories = Partial<Record<MedicalKind,MedicalList>>;
const ids = {clinic:"medical-directory-v1-clinic",pharmacy:"medical-directory-v1-pharmacy"};
const LIMIT = 2_000_000;
export const MEDICAL_TTL = 12*3600_000;
const stored:Directories = {};
let readAfter = 0;
let pending:Promise<void>|undefined;

function shared() {
  return process.env.VERCEL==="1" && process.env.VERCEL_ENV==="production" && !!process.env.DATABASE_URL?.trim();
}

export function cleanMedical(file:MedicalList):MedicalList {
  const seen = new Set<string>();
  const at = Date.parse(file.collected_at);
  if (!Number.isFinite(at) || at<=0 || at>Date.now()+60_000 || !Array.isArray(file.items) ||
      file.items.length<1 || file.items.length>2000) throw Error("Invalid medical list");
  const items = file.items.map(row=>{
    const id = row.id.trim();
    if (!id || seen.has(id) || !row.name.trim() || !row.addr.includes("오산시") ||
        !Number.isFinite(row.lat) || !Number.isFinite(row.lon) || !(row.lat>0 && row.lat<=90) ||
        !(row.lon>0 && row.lon<=180)) throw Error("Invalid medical row");
    seen.add(id);
    const hours = Object.fromEntries(Object.entries(row.hours).filter(([key,val])=>
      /^(?:[1-7]|holiday)$/.test(key) && typeof val==="string" && /^\d{4}-\d{4}$/.test(val)));
    return {id,name:row.name,addr:row.addr,tel:publicPhone(row.tel) ?? "",lat:row.lat,lon:row.lon,hours,
      category:typeof row.category==="string" ? row.category : undefined};
  });
  return {items,collected_at:new Date(at).toISOString()};
}

export function newerMedical(kind:MedicalKind, base:MedicalList, lists:Directories) {
  const saved=lists[kind];
  return saved && Date.parse(saved.collected_at)>Date.parse(base.collected_at) ? saved : base;
}

function accept(kind:MedicalKind,file:MedicalList) {
  const at=Date.parse(file.collected_at);
  if (!stored[kind] || at>Date.parse(stored[kind].collected_at)) stored[kind]=file;
}

async function load() {
  const { sql }=await import("@/lib/db");
  const rows=await sql<{id:string; payload:string}>(`select id,payload from local_refresh
    where id in ('medical-directory-v1-clinic','medical-directory-v1-pharmacy')
      and octet_length(payload)<=$1`,[LIMIT]);
  for (const {id,payload} of rows) {
    try {
      const {body,count,at}=JSON.parse(payload);
      const data=gunzipSync(Buffer.from(body,"base64"),{maxOutputLength:LIMIT});
      const file=cleanMedical(JSON.parse(data.toString("utf8")));
      if (count!==file.items.length || Date.parse(file.collected_at)!==at) continue;
      accept(id===ids.clinic?"clinic":"pharmacy",file);
    } catch { /* One corrupted row must never hide the other provider. */ }
  }
  const now=Date.now();
  readAfter=Math.max(now+60_000,Math.min(...[stored.clinic,stored.pharmacy].map(file=>
    file ? Date.parse(file.collected_at)+MEDICAL_TTL : 0)));
}

// Cold homes and shared links only read the last verified city list. They
// never start a provider fetch. A database outage must not hold up the map.
export async function readMedical(wait=250):Promise<Directories> {
  if (!shared()) return {};
  if (Date.now()>=readAfter) {
    pending ??= load().catch(()=>{readAfter=Date.now()+60_000;}).finally(()=>{pending=undefined;});
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      await Promise.race([pending,new Promise<void>(resolve=>{timer=setTimeout(resolve,wait);})]);
    } finally {clearTimeout(timer);}
  }
  return {...stored};
}

// Arrival time is never substituted for the original collection time. Old
// responses finishing late cannot overwrite a more recent accepted list.
export async function publishMedical(kind:MedicalKind,value:MedicalList) {
  if (!shared()) return;
  const file=cleanMedical(value);
  const at=Date.parse(file.collected_at);
  if (stored[kind] && Date.parse(stored[kind].collected_at)>=at) return;
  const bytes=Buffer.from(JSON.stringify(file));
  if (bytes.length>LIMIT) throw Error("Medical list too large");
  const payload=JSON.stringify({at,count:file.items.length,body:gzipSync(bytes,{level:2}).toString("base64")});
  if (payload.length>LIMIT) throw Error("Medical cache too large");
  const {sql}=await import("@/lib/db");
  const written=await sql(`insert into local_refresh as prior (id,payload,updated_at)
    values ($1,$2,now()) on conflict (id) do update set payload=excluded.payload,updated_at=excluded.updated_at
    where coalesce((prior.payload::jsonb->>'at')::bigint,0)<$3::bigint returning id`,
    [ids[kind],payload,at]);
  if (written.length) accept(kind,file);
  else readAfter=0;
}
