import { unstable_cache } from "next/cache";
import { sql } from "@/lib/db";
import { readDataJson } from "@/lib/data";
import { readIncoming, seoulToday } from "@/lib/incoming";
import { civicPlaces } from "@/lib/map/civic-places";
import { boardsFor, currentNotices, listNotices, manualNotices, noticeKey, readFields, type Notice, type Venue } from "./notice-feed";

const TTL = 6 * 60 * 60 * 1000;
type Health = { status:string; titles:number; last_success_at?:string; last_failure_at?:string };
type Refresh = {
  refreshed_at:string; seen:Record<string,string>; sources:Record<string,Health>; items:Notice[]; turn?:number;
};
const memory = globalThis as unknown as {
  osanNoticeState?:Refresh; osanNoticeJob?:Promise<void>; osanNextNoticeCheck?:number;
};

// The first response reads only the in-process snapshot. Neither a slow board
// nor the optional database is on the critical path for a home request.
export function refreshedNotices() { return memory.osanNoticeState?.items ?? []; }
export function refreshedCheckedAt(id:string,fallback:string) {
  return memory.osanNoticeState?.seen[id] ?? fallback;
}
export function refreshHealth() {
  const state=memory.osanNoticeState;
  return { refreshed_at:state?.refreshed_at ?? null, sources:state?.sources ?? {} };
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
  const file=await readIncoming<{items:{id:string;url?:string}[]}>("local_events.json");
  const pinned=new Map([...(file?.items??[]),...manualNotices].map(x=>[noticeKey(x.url),x.id]));
  const prior=new Map(previous?.items?.map(n=>[noticeKey(n.url),n]));
  const state:Refresh={turn,refreshed_at:checked,sources:{...previous?.sources},seen:{...previous?.seen},items:[]};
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
      const posts=listNotices(board,await get(board.list),checked,today);
      state.sources[board.key]={...old,status:"ok",titles:posts.length,last_success_at:checked};
      return posts;
    } catch {
      state.sources[board.key]={...old,status:"failed",titles:old?.titles??0,last_failure_at:checked};
      return [];
    }
  }));
  const pending:Notice[]=[];
  for(const post of batches.flat()) {
    const key=noticeKey(post.url);
    const existing=pinned.get(key);
    if(existing){state.seen[existing]=checked;continue;}
    const old=prior.get(key);
    const same=old?.title===post.title && old?.published_at===post.published_at;
    const row=same?{...old,checked_at:checked}:post;
    state.items.push(row);
    if(!row.start && !row.deadline && !row.apply_from && /osanlibrary\.go\.kr|\.goehs\.kr/.test(new URL(row.url).hostname))pending.push(row);
  }
  const target=pending.find(p=>!prior.has(noticeKey(p.url))) ?? (pending.length ? pending[turn % pending.length] : undefined);
  if(target){
    try {
      const [html,events]=await Promise.all([get(target.url),readDataJson<{verified_services:{libraries:Venue[]}}>("events.json")]);
      const venues=[...events.verified_services.libraries,...civicPlaces.map(([,name,,lon,lat])=>({name,lon,lat}))];
      Object.assign(target,readFields(target,html,venues));
      state.sources.detail={...state.sources.detail,status:"ok",titles:1,last_success_at:checked};
    } catch {
      state.sources.detail={...state.sources.detail,status:"failed",titles:0,last_failure_at:checked};
    }
  }
  state.items=currentNotices([...state.items,...prior.values()],today).slice(0,64);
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

async function refresh() {
  if(!process.env.DATABASE_URL?.trim()) {
    const state=await shared();
    const old=memory.osanNoticeState;
    // A stale-while-revalidate hit may return the preceding generation.
    // Re-read that cache shortly after expiry instead of waiting another 6h.
    memory.osanNextNoticeCheck=Math.max(Date.now()+60_000,Date.parse(state.refreshed_at)+TTL);
    memory.osanNoticeState={...state,items:currentNotices([...state.items,...(old?.items??[])],seoulToday()).slice(0,64)};
    return;
  }
  // Separate the lease from the payload: losing a worker must never overwrite
  // a successful snapshot with an empty one. No paid or credentialed APIs.
  const rows=await sql<{payload:string}>("select payload from local_refresh where id = $1",["sources"]);
  if(rows[0]?.payload){
    const saved=JSON.parse(rows[0].payload) as Refresh;
    memory.osanNoticeState={...saved,items:saved.items??[]};
    if(Date.now()-Date.parse(saved.refreshed_at)<TTL){
      memory.osanNextNoticeCheck=Date.parse(saved.refreshed_at)+TTL;
      return;
    }
  }
  const lease=await sql(`insert into local_refresh (id,payload,updated_at) values ('boards-lease','{}',now())
    on conflict (id) do update set updated_at=now()
    where local_refresh.updated_at <= now()-interval '6 hours' returning id`);
  if(!lease.length){
    // Another instance may still be populating the shared snapshot.
    // Read its result on the next visit instead of remaining empty for 6h.
    memory.osanNextNoticeCheck=Date.now()+60_000;
    return;
  }
  const next=await collectNotices(memory.osanNoticeState,new Date());
  memory.osanNoticeState=next;
  await sql(`insert into local_refresh (id,payload,updated_at) values ($1,$2,now())
    on conflict (id) do update set payload=excluded.payload,updated_at=now()`,["sources",JSON.stringify(next)]);
}

export function kickLocalRefresh() {
  if(memory.osanNoticeJob)return memory.osanNoticeJob;
  if((memory.osanNextNoticeCheck??0)>Date.now())return Promise.resolve();
  memory.osanNextNoticeCheck=Date.now()+TTL;
  memory.osanNoticeJob=refresh().catch(()=>{
    // Back off database reads after an outage. Only the DB lease holder
    // can contact boards, so this does not bypass the six-hour source cap.
    if(process.env.DATABASE_URL?.trim())memory.osanNextNoticeCheck=Date.now()+5*60_000;
  }).finally(()=>{memory.osanNoticeJob=undefined;});
  return memory.osanNoticeJob;
}
