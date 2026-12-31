import { unstable_cache } from "next/cache";
import { sql } from "@/lib/db";
import { readDataJson } from "@/lib/data";
import { municipalCalendar } from "@/lib/municipal-calendar";
import { readIncoming, scheduleCurrent, seoulToday, shiftSeoulDate } from "@/lib/incoming";
import { civicPlaces } from "@/lib/map/civic-places";
import { applyClosure, automaticStatus, boardsFor, currentNotices, listNotices, manualNotices, noticeKey, readFields, type ClosedRegistration, type Notice, type Venue } from "./notice-feed";

const TTL = 6 * 60 * 60 * 1000;
const MAX_SNAPSHOT_AGE = 24 * 60 * 60 * 1000;
const COLD_WAIT_MS = 250;
type Health = { status:string; titles:number; last_success_at?:string; last_failure_at?:string };
type Refresh = {
  refreshed_at:string; seen:Record<string,string>; sources:Record<string,Health>; items:Notice[]; turn?:number;
  expired?:Record<string,string>;
};
const memory = globalThis as unknown as {
  osanNoticeRead?:{result:Promise<boolean>; ready:Promise<void>};
  osanNoticeState?:Refresh; osanNoticeJob?:Promise<void>; osanNextNoticeCheck?:number;
};

// Pre-migration snapshots include the centre's news board under "child".
// Do not show its rows or report its last success as a centre notice check.
function activeSources(saved?:Record<string,Health>) {
  const sources={...saved};
  delete sources.child;
  return sources;
}
function usableSnapshot() {
  const state=memory.osanNoticeState;
  if(!state)return;
  const age=Date.now()-Date.parse(state.refreshed_at);
  if(age>=0 && age<MAX_SNAPSHOT_AGE)return state;
}
export function refreshedNotices() {
  return (usableSnapshot()?.items ?? []).filter(row=>!/^notice-child-\d+$/.test(row.id));
}
// A listing sighting never replaces a verified record’s content review date.
export function refreshHealth() {
  const state=memory.osanNoticeState;
  return { refreshed_at:state?.refreshed_at ?? null, sources:activeSources(state?.sources) };
}

async function readBoard(url:string) {
  const response=await fetch(url,{
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(4000),
    headers:{"User-Agent":"osan-twin/0.1 (independent civic viewer)","Accept-Language":"ko-KR"},
  });
  if(!response.ok || !response.body)throw Error("board unavailable");
  const reader=response.body.getReader();
  const decoder=new TextDecoder(url.startsWith("https://www.osanchild.or.kr/")?"euc-kr":"utf-8");
  let size=0,html="";
  for(;;) {
    const {done,value}=await reader.read();
    if(done) break;
    if((size+=value.length)>1_000_000){await reader.cancel();throw Error("board too large");}
    html+=decoder.decode(value,{stream:true});
  }
  return html+decoder.decode();
}

export async function collectNotices(previous:Refresh|undefined,now:Date,read=readBoard):Promise<Refresh> {
  const checked=now.toISOString();
  const today=seoulToday(now);
  const turn=previous?.turn == null ? Math.floor(now.getTime()/TTL) : previous.turn+1;
  const file=await readIncoming<{items:{id:string;url?:string;notice_url?:string}[]}>("local_events.json");
  const pinned=new Map<string,string>();
  for(const x of [...(file?.items??[]),...manualNotices,...municipalCalendar(today)]) {
    for(const url of [x.url,"notice_url" in x ? x.notice_url : null]) {
      const key=noticeKey(url);
      if(key)pinned.set(key,x.id);
    }
  }
  const prior=new Map(previous?.items?.map(n=>[noticeKey(n.url),n]));
  for(const key of pinned.keys())prior.delete(key);
  // Keep just the publication date of expired posts until they age out of the
  // listing window. Otherwise a title-only pass could reopen a closed call.
  const cutoff=shiftSeoulDate(today,-14);
  const expired=Object.fromEntries(Object.entries(previous?.expired??{}).filter(([,day])=>day>=cutoff));
  // A previously saved explicit status must not reopen on a plain title.
  for(const item of prior.values()) {
    if(item.published_at>=cutoff && automaticStatus(item))expired[item.id]=item.published_at;
  }
  const state:Refresh={turn,refreshed_at:checked,sources:activeSources(previous?.sources),seen:{...previous?.seen},items:[],expired};
  const boards=boardsFor(turn);
  // Three independent lists plus at most one permalink. Never retry, follow
  // redirects or download attachments. Existing 4-request budget per cycle.
  let budget=4;
  const get=(url:string)=>{
    if(--budget<0)throw Error("request limit");
    return read(url);
  };
  const batches=await Promise.all(boards.map(async board=>{
    const old=state.sources[board.key];
    try {
      const closed:ClosedRegistration[]=[];
      const posts=listNotices(board,await get(board.list),checked,today,closed);
      state.sources[board.key]={...old,status:"ok",titles:posts.length,last_success_at:checked};
      return {posts,closed};
    } catch {
      state.sources[board.key]={...old,status:"failed",titles:old?.titles??0,last_failure_at:checked};
      return {posts:[],closed:[]};
    }
  }));
  const pending:Notice[]=[];
  const listed=new Set<string>();
  for(const post of batches.flatMap(batch=>batch.posts)) {
    const key=noticeKey(post.url);
    if(listed.has(key) || expired[post.id]===post.published_at)continue;
    listed.add(key);
    const existing=pinned.get(key);
    if(existing){state.seen[existing]=checked;continue;}
    const old=prior.get(key);
    const same=old?.title===post.title && old?.published_at===post.published_at;
    const row=same?{...old}:post;
    state.items.push(row);
    if(!row.start && !row.deadline && !row.apply_from && /osanlibrary\.go\.kr|\.goehs\.kr/.test(new URL(row.url).hostname))pending.push(row);
  }
  // A matching title may withdraw signup alone or the whole automatic event.
  // A missing row proves nothing. Pinned records never enter this map.
  for(const closed of batches.flatMap(batch=>batch.closed)) {
    const key=noticeKey(closed.url);
    const old=prior.get(key);
    if(!old || listed.has(key) || old.id!==closed.id || old.published_at!==closed.published_at)continue;
    const status=automaticStatus(old);
    if((status?.title??old.title.normalize("NFKC").trim())!==closed.title || status?.status==="cancelled")continue;
    // Include older cancellations for this generation too: otherwise the
    // cache merge could reattach an earlier, still ongoing class.
    expired[old.id]=old.published_at;
    const updated=applyClosure(old,closed);
    if(updated)prior.set(key,updated);
    else prior.delete(key);
  }
  // Count turns of this board, not global turns (schools recur every fourth turn).
  const visit=Math.floor(turn/(boards[0].kind==="library"?2:4));
  const target=pending.find(p=>!prior.has(noticeKey(p.url))) ?? (pending.length ? pending[visit % pending.length] : undefined);
  if(target){
    try {
      const [html,events]=await Promise.all([get(target.url),readDataJson<{verified_services:{libraries:Venue[]}}>("events.json")]);
      const venues=[...events.verified_services.libraries,...civicPlaces.map(([,name,,lon,lat])=>({name,lon,lat}))];
      Object.assign(target,readFields(target,html,venues),{checked_at:checked});
      state.sources.detail={...state.sources.detail,status:"ok",titles:1,last_success_at:checked};
    } catch {
      state.sources.detail={...state.sources.detail,status:"failed",titles:0,last_failure_at:checked};
    }
  }
  const merged=[...state.items,...[...prior.values()].filter(n=>!listed.has(noticeKey(n.url)))];
  for(const row of merged) {
    if(row.published_at>=cutoff && !scheduleCurrent(row,today))expired[row.id]=row.published_at;
  }
  state.items=currentNotices(merged,today).slice(0,64);
  return state;
}

// Production without Postgres uses the shared Next Data Cache. Keep the key
// stable across cold starts; never capture a user's location or a query.
const shared = unstable_cache(async()=>{
  const next=await collectNotices(memory.osanNoticeState,new Date());
  if(!Object.values(next.sources).some(s=>s.last_success_at===next.refreshed_at)) {
    memory.osanNoticeState=next;
    throw Error("No local boards available");
  }
  return next;
},["osan-public-notices-v1"],{revalidate:TTL/1000});

// Only this single, position-independent SELECT may run before the response.
// The lease, public boards and optional Next Data Cache remain in after().
async function loadSnapshot() {
  const rows=await sql<{payload:string}>("select payload from local_refresh where id = $1",["sources"]);
  if(!rows[0]?.payload)return false;
  const saved=JSON.parse(rows[0].payload) as Refresh;
  const timestamp=Date.parse(saved.refreshed_at);
  const age=Date.now()-timestamp;
  const items=saved.items??[];
  if(!Number.isFinite(age) || age<0 || !Array.isArray(items) ||
    items.some(row=>typeof row?.id!=="string" || typeof row.title!=="string" || typeof row.url!=="string")) {
    throw Error("Invalid local snapshot");
  }
  // Keep rotation and expiry metadata even when the snapshot is too old to
  // present. Never carry an abandoned snapshot forward into a new generation.
  memory.osanNoticeState={...saved,items:age<MAX_SNAPSHOT_AGE ? items : []};
  if(age>=TTL)return false;
  memory.osanNextNoticeCheck=timestamp+TTL;
  return true;
}

function snapshotRead() {
  if(memory.osanNoticeRead)return memory.osanNoticeRead;
  const result=loadSnapshot();
  // All simultaneous visitors share the same deadline. On timeout the read
  // continues for after(), including its normal failure backoff.
  const ready=new Promise<void>(resolve=>{
    const timer=setTimeout(resolve,COLD_WAIT_MS);
    const done=()=>{clearTimeout(timer);resolve();};
    result.then(done,done);
  });
  memory.osanNoticeRead={result,ready};
  return memory.osanNoticeRead;
}

export async function prepareLocalNotices() {
  if(!process.env.DATABASE_URL?.trim() || usableSnapshot() || memory.osanNoticeJob ||
      (memory.osanNextNoticeCheck??0)>Date.now())return;
  await snapshotRead().ready;
}

async function refresh() {
  if(!process.env.DATABASE_URL?.trim()) {
    memory.osanNextNoticeCheck=Date.now()+TTL;
    const state=await shared();
    const old=memory.osanNoticeState;
    // A stale-while-revalidate hit may return the preceding generation.
    // Re-read that cache shortly after expiry instead of waiting another 6h.
    memory.osanNextNoticeCheck=Math.max(Date.now()+60_000,Date.parse(state.refreshed_at)+TTL);
    const retained=(old?.items??[]).filter(item=>state.expired?.[item.id]!==item.published_at);
    memory.osanNoticeState={...state,items:currentNotices([...state.items,...retained],seoulToday()).slice(0,64)};
    return;
  }
  // Separate the lease from the payload: losing a worker must never overwrite
  // a successful snapshot with an empty one. No paid or credentialed APIs.
  if(await snapshotRead().result)return;
  const lease=await sql(`insert into local_refresh (id,payload,updated_at) values ('boards-lease','{}',now())
    on conflict (id) do update set updated_at=now()
    where local_refresh.updated_at <= now()-interval '6 hours' returning id`);
  if(!lease.length){
    // Another instance may still be populating the shared snapshot.
    // Read its result on the next visit instead of remaining empty for 6h.
    memory.osanNextNoticeCheck=Date.now()+60_000;
    return;
  }
  memory.osanNextNoticeCheck=Date.now()+TTL;
  const next=await collectNotices(memory.osanNoticeState,new Date());
  memory.osanNoticeState=next;
  await sql(`insert into local_refresh (id,payload,updated_at) values ($1,$2,now())
    on conflict (id) do update set payload=excluded.payload,updated_at=now()`,["sources",JSON.stringify(next)]);
}

export function kickLocalRefresh() {
  if(memory.osanNoticeJob)return memory.osanNoticeJob;
  if(!memory.osanNoticeRead && (memory.osanNextNoticeCheck??0)>Date.now())return Promise.resolve();
  memory.osanNoticeJob=refresh().catch(()=>{
    // Back off database reads after an outage. Only the DB lease holder
    // can contact boards, so this does not bypass the six-hour source cap.
    if(process.env.DATABASE_URL?.trim())memory.osanNextNoticeCheck=Date.now()+5*60_000;
  }).finally(()=>{memory.osanNoticeRead=undefined;memory.osanNoticeJob=undefined;});
  return memory.osanNoticeJob;
}
