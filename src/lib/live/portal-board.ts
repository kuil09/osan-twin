import { cached } from "./cache";
import { seoulToday, shiftSeoulDate } from "@/lib/incoming";

// Only the public listings below are eligible, never arbitrary URLs or files.
// An individual visit supplies no search terms, home coordinates or user ID.
const boards = {
  notice: {menu:"0301010000", board:"111", hours:1, count:15, days:30},
  manual: {menu:"0112010000", board:"341", hours:24, count:4, days:550},
  minutes: {menu:"0201060000", board:"169", hours:24, count:8, days:365},
} as const;

export type PortalKind = keyof typeof boards;
export type PortalRow = {url:string; title:string; date:string; department:string};
export type PortalList = {items:PortalRow[]; fetchedAt:string; stale:boolean};

const base="https://www.osan.go.kr/portal/bbs/";
const link=(which:PortalKind, post:string)=>{
  const {menu, board}=boards[which];
  return base+"view.do?bIdx="+post+"&ptIdx="+board+"&mId="+menu;
};

function plain(html:string) {
  return html.replace(/<!--[\s\S]*?-->|<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi," ")
    .replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&")
    .replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/\s+/g," ").trim();
}

function postId(kind:PortalKind,row:string) {
  const {board,menu}=boards[kind];
  const go=row.match(/goTo\.view\(\s*['"][^'"]*['"]\s*,\s*['"](\d{1,12})['"]\s*,\s*['"](\d+)['"]\s*,\s*['"](\d+)['"]\s*\)/i);
  if(go) return go[2]===board && go[3]===menu ? go[1] : undefined;
  for(const [,value] of row.matchAll(/\b(?:href|data-action)\s*=\s*["']([^"']+)["']/gi)) {
    const url=URL.parse(value.replaceAll("&amp;","&"),base);
    if(!url || url.origin+url.pathname!==base+"view.do")continue;
    const id=url.searchParams.get("bIdx");
    if(id && /^\d{1,12}$/.test(id) && url.searchParams.get("ptIdx")===board &&
       url.searchParams.get("mId")===menu) return id;
  }
}

// Store only publication metadata. Never retain a writer field, attendance
// roster, attachment name or the source HTML itself.
export function parsePortal(kind:PortalKind,html:string,today:string):PortalRow[] {
  const {days,count}=boards[kind];
  const oldest=shiftSeoulDate(today,1-days);
  const result=new Map<string,PortalRow>();
  const body=html.replace(/<!--[\s\S]*?-->|<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi," ");
  for(const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
    const id=postId(kind,row);
    if(!id || result.has(id))continue;
    const titleCell=row.match(/<td[^>]*class=["'][^"']*\blist_tit\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    if(!titleCell)continue;
    const title=plain(titleCell[1]).replace(/\s+(?:새\s*글|새\s*게시물|NEW)$/i,"").trim();
    if(title.length<4 || title.length>180 || /명단|공시송달|개인정보|주민등록번호|연락처|@|\*{2}|\d{2,4}[-. ]?\d{3,4}[-. ]?\d{4}|https?:/i.test(title))continue;
    if(kind==="manual" && !/민원\s*(?:사무|처리)?\s*편람/.test(title))continue;
    if(kind==="minutes" && !/회의|심의|의결/.test(title))continue;
    const dateCell=row.match(/<td[^>]*class=["'][^"']*\b(?:list_date|date)\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
    const dates=dateCell ? [plain(dateCell[1])] : Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>plain(m[1])).filter(s=>/^20\d{2}[-./]\d\d[-./]\d\d$/.test(s));
    const m=dates.length===1 && dates[0].match(/^(?:등록일\s*)?(20\d\d)[-./](\d\d)[-./](\d\d)(?:\.|\s.*)?$/);
    if(!m)continue;
    const date=[m[1],m[2],m[3]].join("-");
    const time=Date.parse(date);
    if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date||date>today||date<oldest)continue;
    const dept=plain(row.match(/<td[^>]*class=["'][^"']*\blist_(?:dept|part)\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i)?.[1]??"");
    const department=/^[가-힣0-9 ·]{1,26}(?:과|실|국|센터|단|담당관|위원회|팀|동|도서관|보건소|사업소)$/.test(dept)?dept:"";
    result.set(id,{url:link(kind,id),title,date,department});
  }
  return Array.from(result.values()).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,count);
}

async function collect(kind:PortalKind) {
  const {menu,board}=boards[kind];
  const response=await fetch(base+"list.do?mId="+menu+"&ptIdx="+board,{
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500),
    headers:{"Accept-Language":"ko-KR","User-Agent":"osan-twin/0.1 (independent civic viewer)"},
  });
  if(!response.ok || !response.body) throw Error("listing unavailable");
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let html="", size=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>1_000_000){await reader.cancel();throw Error("listing too large");}
    html+=decoder.decode(value,{stream:true});
  }
  const captured=new Date();
  const items=parsePortal(kind,html+decoder.decode(),seoulToday(captured));
  if(!items.length)throw Error("no dated records");
  return {items,fetchedAt:captured.toISOString(),stale:false};
}

// Reserve an attempt before starting I/O. All deployments share the same
// clock and successful payload. A timeout cannot erase the last good list.
type Db = typeof import("@/lib/db").sql;
export async function readPortal(kind:PortalKind, sql:Db, load=collect) {
  const id="portal:"+kind;
  const interval=boards[kind].hours;
  const rows=await sql<{payload:string}>(`insert into local_refresh(id,payload,updated_at)
    values ($1,'{}',now()) on conflict(id) do update set updated_at=now()
    where local_refresh.updated_at <= now() - ($2::int * interval '1 hour') returning payload`,[id,interval]);
  if(rows.length) {
    try {
      const result=await load(kind);
      await sql("update local_refresh set payload=$2 where id=$1",[id,JSON.stringify(result)]);
      return result;
    } catch {
      // A listing format change, unsuccessful response or failed write
      // leaves the preceding verified copy in place.
    }
  }
  const [record]=rows.length ? rows : await sql<{payload:string}>("select payload from local_refresh where id=$1",[id]);
  if(!record?.payload)return null;
  const previous=JSON.parse(record.payload) as Partial<PortalList>;
  if(!previous.fetchedAt || !Array.isArray(previous.items))return null;
  const age=Date.now()-Date.parse(previous.fetchedAt);
  if(!Number.isFinite(age)||age>30*86400000)return null;
  return {items:previous.items,fetchedAt:previous.fetchedAt,stale:!!rows.length || age>=interval*3600000};
}

export async function portalList(kind:PortalKind):Promise<PortalList|null> {
  const key="municipal-board:"+kind;
  const hasStore=!!process.env.DATABASE_URL?.trim();
  // A warm instance keeps the list locally as well. Database outages never
  // permit unmetered retries. Production without the shared store stays offline.
  const cachedList=await cached(key,hasStore?600_000:boards[kind].hours*3600000,async()=>{
    try {
      if(!hasStore) return process.env.VERCEL_ENV==="production" ? null : await collect(kind);
      const {sql}=await import("@/lib/db");
      return await readPortal(kind,sql);
    } catch {
      return null;
    }
  });
  if(!cachedList)return null;
  const today=seoulToday();
  const oldest=shiftSeoulDate(today,1-boards[kind].days);
  const items=cachedList.items.filter(row=>row.date>=oldest && row.date<=today);
  return items.length?{...cachedList,items}:null;
}
