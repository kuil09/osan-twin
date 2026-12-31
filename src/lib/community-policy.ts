import { NextResponse } from "next/server";
import pilot from "../../data/places.json";
import nearby from "./nearby-shops.json";
import { isLocalShop } from "./public-exposure";

type Shop = { id:string; name:string; lat:number; lon:number };
const shops = new Map<string,Shop>();
for (const {id,name,category,lat,lon} of [...pilot.items,...nearby]) {
  if (isLocalShop({title:name,category}) && Number.isFinite(lat) && Number.isFinite(lon)) {
    shops.set(id,{id,name,lat,lon});
  }
}
export const publicShop = (id:unknown) => typeof id==="string" ? shops.get(id) : undefined;
export const shopIds = [...shops.keys()];
export const reportKinds = ["closed","construction"];
export const isId = (v:unknown):v is string => typeof v==="string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
type Input = Record<string,unknown>;
export function exactFields(value:Input,...names:string[]) {
  return Object.keys(value).length===names.length && names.every(k=>Object.hasOwn(value,k));
}

export function json(data:object,status=200) {
  return NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
}
export function error(status:number,message:string) {
  return json({error:message},status);
}
export const invalid = () => error(400,"입력한 내용을 확인해 주세요.");
export const unavailable = () => error(503,"현재 등록할 수 없습니다.");
export const limited = () => error(429,"잠시 후 다시 올려 주세요.");

// Keep requests tiny even when the client streams the body without a length.
export async function communityInput(request:Request):Promise<Input|NextResponse> {
  const {headers}=request;
  const site=headers.get("sec-fetch-site");
  const origin=headers.get("origin");
  const url=new URL(request.url);
  // Next normalizes the development loopback address to localhost. Only
  // accept that alias when both the browser and Host agree, port included.
  const loopback=process.env.NODE_ENV==="development" && url.hostname==="localhost" &&
    site==="same-origin" && headers.get("host")===url.host.replace("localhost","127.0.0.1") &&
    origin===url.origin.replace("localhost","127.0.0.1");
  if ((site && site!=="same-origin") ||
      (origin!==url.origin && !loopback && !(site==="same-origin" && (!origin || origin==="null")))) {
    return error(403,"앱에서 다시 시도해 주세요.");
  }
  if (headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json" ||
      headers.has("content-encoding")) return error(415,"JSON 형식으로 보내 주세요.");
  const max=2048;
  const oversized=()=>error(413,"입력한 내용이 너무 깁니다.");
  if (Number(headers.get("content-length"))>max) return oversized();
  const reader=request.body?.getReader();
  if (!reader) return invalid();
  try {
    const decoder=new TextDecoder("utf-8",{fatal:true});
    let text="", size=0;
    while(true) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if(size>max) {
        void reader.cancel().catch(()=>{});
        return oversized();
      }
      text+=decoder.decode(value,{stream:true});
    }
    const value=JSON.parse(text+decoder.decode());
    return value && typeof value==="object" && !Array.isArray(value) ? value : invalid();
  } catch {return invalid()}
  finally {reader.releaseLock()}
}

// A proposal is still subject to human review. Reject obvious contact details
// before storing anything and normalize whitespace for duplicate detection.
export function proposal(value:unknown) {
  if(typeof value!=="string" || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) return null;
  const text=value.normalize("NFKC").trim().replace(/\s+/g," ");
  if(!text || [...text].length>200 ||
    /@|https?:|www\.|\b[a-z0-9-]+\.(?:com|kr|net|org|io|me|app)\b/i.test(text) ||
    /(?:\d[\s().+-]*){8}|[가-힣][가-힣\d]*(?:로|길|동|리)\s*\d+(?=$|[\s,(-]|번지)|(?:위도|경도)\s*[:=]|\d{2,3}\.\d{4,}/.test(text)) return null;
  return text;
}

export async function lockSubmission(query: typeof import("./db").sql, type:"post"|"report", shop:string, visitor:string) {
  // Acquire the two namespaces in the same order, then count in a fresh
  // READ COMMITTED statement. Both locks release on commit or rollback.
  await query("select pg_advisory_xact_lock(1401, hashtext($1))",[type+":"+shop]);
  await query("select pg_advisory_xact_lock(1402, hashtext($1))",[type+":"+visitor]);
}
