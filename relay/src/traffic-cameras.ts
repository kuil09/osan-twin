import { xmlToJson } from "./xml.ts";
import { retryDeadline } from "./relay-guard.ts";

// ITS CCTV public directory, scoped to Osan. Never proxy viewer-provided URLs,
// expose the upstream credential, follow redirects or store a camera recording.
// https://www.its.go.kr/opendata/opendataList?service=cctv
// Type 4 asks for the provider's own HTTPS HLS rendition. Do not
// reconstruct secure URLs from HTTP entries (type 1).
const HLS_HTTPS="4", CLIP_HTTPS="5";
type Rendition=typeof HLS_HTTPS | typeof CLIP_HTTPS;
const HOUR=3600_000;
const REGION={minX:"126.995076", maxX:"127.103700", minY:"37.125300", maxY:"37.200500"};
const classes=["ex","its"] as const;
const MAX_CALLS=900;
type RoadClass=typeof classes[number];
type Camera={cctvName:string; coordX:number; coordY:number; cctvUrl:string; cctvType?:Rendition};
type Group={status:string; retryAt?:number; detail?:ReturnType<typeof providerDetail>; rendition?:Rendition; rows:Camera[]; reported:number; rejected:Record<string,number>};
type Directory={month:string;calls:number;attemptedAt:number;next:number;dedicated?:boolean;rendition?:string;groups?:Group[]};
type Credential={ITS_API_KEY?:string; ITS_CCTV_API_KEY?:string; ITS_CCTV_APPROVED_AT?:string};
type Row=Record<string,unknown>;
const forbidden=/(?:0(?:1[016789]|2|[3-6]\d)[- .]?\d{3,4}[- .]?\d{4}|[0-9]{6}-?[1-8]\d{6}|@|token|signature|apikey|password|secret)/i;
const domains=["its.go.kr","ex.co.kr","roadplus.co.kr","gits.gg.go.kr","ktict.co.kr"];

function rejected(status:string):Group {return {status,rows:[],reported:0,rejected:{}};}
function parse(response:unknown,key:string):Group {
  if(!response || typeof response!=="object")return rejected("invalid");
  const root=response as Row;
  const data=(root.response || root.cctvresponse || root) as Row;
  const header=(data.header ?? root.header ?? {}) as Row;
  const code=header.resultCode ?? data.resultCode ?? data.code;
  if (code!=null && !/^(?:0+|200|SUCCESS)$/.test(String(code))) {
    return {...rejected(String(code)==="4009" ? "provider-4009" : "denied"),detail:providerDetail(header)};
  }
  const body=(data.body ?? data) as Row;
  let items=body.items ?? body.data;
  if(items && !Array.isArray(items))items=(items as Row).item ?? items;
  if(items && !Array.isArray(items))items=[items];
  if(!Array.isArray(items)){
    if(Number(body.totalCount ?? body.datacount)===0)return rejected("ok");
    return rejected("invalid");
  }
  const result=rejected("ok");
  result.reported=items.length;
  const exclude=(reason:string)=>{result.rejected[reason]=(result.rejected[reason]??0)+1};
  for(const item of items.slice(0,128)){
    if (!item || typeof item!=="object") continue;
    const cctvName=String(item.cctvName??item.cctvname??"").trim();
    const coordX=Number(item.coordX??item.coordx), coordY=Number(item.coordY??item.coordy);
    const raw=String(item.cctvUrl??item.cctvurl??"").trim();
    if([key,encodeURIComponent(key),new URLSearchParams({k:key}).toString().slice(2)].some(v=>raw.includes(v)||cctvName.includes(v))) {exclude("credentials"); continue;}
    if(!cctvName || !/^[가-힣a-z0-9 ._()[\]·~/-]{1,90}$/i.test(cctvName)||forbidden.test(cctvName)) {exclude("name"); continue;}
    if(!(coordX>=+REGION.minX && coordX<=+REGION.maxX && coordY>=+REGION.minY && coordY<=+REGION.maxY)) {exclude("coordinates"); continue;}
    let media:URL;
    try {media=new URL(raw)}catch{exclude("format");continue;}
    if(!domains.some(d=>media.hostname===d || media.hostname.endsWith("."+d))) {exclude("provider");continue;}
    if(media.protocol!=="https:") {exclude("insecure");continue;}
    if(media.search || media.hash || media.password || media.username){exclude("private");continue;}
    // The 2026-08 ITS specification gives KTICT playback URLs a 24h
    // lifetime. Their opaque path is not a file extension. Forward the
    // approved HTTPS rendition unchanged, never an arbitrary redirect.
    if(/^https:\/\/cctvsec\.ktict\.co\.kr(?::8082)?\/\d{1,12}\/[A-Za-z0-9+/_-]{40,490}={0,2}$/.test(raw) &&
        media.href===raw && raw.length<=512 && !forbidden.test(raw)){
      const format=String(item.cctvFormat??item.cctvformat??"").trim().toUpperCase();
      const cctvType=String(item.cctvType??item.cctvtype??(format==="HLS"?"4":format==="MP4"?"5":""));
      if((cctvType!=="4" && cctvType!=="5") || (format==="HLS" && cctvType!=="4") ||
          (format==="MP4" && cctvType!=="5")) {exclude("format");continue;}
      result.rows.push({cctvName,coordX,coordY,cctvUrl:raw,cctvType});
      continue;
    }
    const plain=media.port==="" || (media.hostname==="cctvsec.ktict.co.kr" && media.port==="8082");
    if(!plain || !/^https:\/\/[a-z0-9.-]+(?::8082)?\/[\w./-]+\.(?:m3u8|mp4)$/i.test(raw) || media.href!==raw || raw.length>512 || forbidden.test(raw)) {exclude("format");continue;}
    result.rows.push({cctvName,coordX,coordY,cctvUrl:raw});
  }
  return result;
}

// Different versions of the public endpoint return XML data rows or JSON
// envelopes. Never forward arbitrary provider text, especially on failure.
function decode(text:string):unknown {
  const raw=text.replace(/^\uFEFF/,"").trimStart();
  return raw.startsWith("<") ? xmlToJson(raw) : JSON.parse(raw);
}
// The provider uses HTTP 401 for very different kinds of errors. Keep
// only predefined diagnostics from the official response table.
function providerDetail(header:Row) {
  const value=header.resultMsg ?? header.resultMessage ?? header.message;
  if(typeof value!=="string")return;
  const msg=value.replace(/\s+/g,"");
  if(msg.includes("CCTVOpenAPI연계중오류"))return "cctv-relay";
  if(msg.includes("알수없는오류"))return "provider-error";
  if(msg.includes("신청항목에포함되어있지않"))return "service-not-enabled";
  if(msg.includes("승인되지않은URL"))return "origin-not-approved";
  if(msg.includes("승인되지않은상태"))return "approval-pending";
  if(msg.includes("중복으로요청"))return "duplicate-request";
  if(msg.includes("월간API호출한도"))return "quota";
}
function denied(status:number,raw:string):Group{
  const result=rejected("http-"+status);
  try{
    const root=decode(raw) as Row;
    const data=(root.response ?? root.cctvresponse ?? root) as Row;
    const header=(data.header ?? root.header ?? data) as Row;
    const code=header.resultCode;
    if(/^[1-9]\d{3}$/.test(String(code))) result.status+="-"+code;
    result.detail=providerDetail(header);
  }catch{ /* Never forward an HTML error page or its URL. */ }
  return result;
}

async function read(type:RoadClass,key:string,rendition:Rendition):Promise<Group>{
  // The official example uses XML. Parsing both envelopes also covers
  // JSON failure responses sent despite an explicit XML request.
  const query=new URLSearchParams({apiKey:key,type,cctvType:rendition,...REGION,getType:"xml"});
  try{
    const res=await fetch("https://openapi.its.go.kr:9443/cctvInfo?"+query,{
      redirect:"manual",headers:{"User-Agent":"osan-digital-twin/2.0",Accept:"application/xml, text/xml, application/json;q=0.8","Content-Type":"text/xml;charset=UTF-8"},signal:AbortSignal.timeout(6_000),
    });
    if(res.status===429 || (res.status===503 && res.headers.has("Retry-After"))){
      await res.body?.cancel().catch(()=>{});
      const wait=res.status===429 ? 2*HOUR : 15*60_000;
      return {...rejected("http-"+res.status),retryAt:retryDeadline(res.headers.get("Retry-After"),Date.now(),wait)};
    }
    const auth=res.status===401 || res.status===403;
    if((!auth && res.status!==200) || Number(res.headers.get("content-length"))>1_000_000){
      await res.body?.cancel();
      return rejected("http-"+res.status);
    }
    const raw=await res.text();
    if(raw.length>1_000_000)return rejected("invalid");
    if(auth)return denied(res.status,raw);
    try {return parse(decode(raw),key);} catch {return rejected("invalid");}
  } catch(e){
    return rejected(e instanceof Error && ["AbortError","TimeoutError"].includes(e.name)?"timeout":"unavailable");
  }
}

// ITS distinguishes a failed relay (4009) from credential errors (4005)
// even when both use HTTP 401. Never retry an authorization or quota error
// with another media type. For an outage try the HTTPS clip on the next
// scheduled refresh, without spending a third request in this window.
function blocked(group: Group) {
  // The live gateway also sends 4009 with a service-enrolment denial.
  // A known denial takes precedence over that ambiguous numeric code.
  return group.detail==="service-not-enabled" || group.detail==="approval-pending" ||
    group.detail==="origin-not-approved" || group.detail==="quota";
}
function outage(group: Group) {
  return !blocked(group) && (group.status==="http-401-4009" || group.status==="provider-4009");
}
function transient(group:Group){
  const status=group.status;
  return outage(group) || status==="timeout" || status==="unavailable" || /^http-5/.test(status);
}

function budgetPeriod(now:number){
  const kst=new Date(now+9*HOUR);
  const end=Date.UTC(kst.getUTCFullYear(),kst.getUTCMonth()+1,1);
  const days=new Date(end-1).getUTCDate();
  return {
    month:kst.toISOString().slice(0,7),
    end:end-9*HOUR,
    allowance:Math.min(MAX_CALLS,Math.floor(MAX_CALLS*kst.getUTCDate()/days)),
  };
}

// Report only the saved directory's usable row count and anonymous counters.
// attemptedAt is the reservation time. A completion timestamp is not stored.
function cameraMetric(st:Directory|undefined,now:number){
  const {month,allowance:allowed,end}=budgetPeriod(now);
  if(st!==undefined && (!st || !/^\d{4}-\d{2}$/.test(st.month) || st.month>month ||
      !Number.isSafeInteger(st.calls) || st.calls<0)) return null;
  const used=st?.month===month ? st.calls : 0;
  const attemptedAt=st && Number.isSafeInteger(st.attemptedAt) && st.attemptedAt>0 && st.attemptedAt<=now
    ? st.attemptedAt : null;
  const groups=st?.groups ?? [];
  const count=attemptedAt && now<attemptedAt+2*HOUR
    ? groups.reduce((sum,g)=>sum+(Array.isArray(g.rows) ? g.rows.length : 0),0) : 0;
  // A directory refresh reserves both road types together. The daily
  // allowance is cumulative within the Korean month.
  const limited=used+classes.length>allowed;
  const midnight=(Math.floor((now+9*HOUR)/(24*HOUR))+1)*24*HOUR-9*HOUR;
  const next=limited ? (used+classes.length>MAX_CALLS ? end : midnight) : 0;
  const retryAt=Math.max(next,st && Number.isSafeInteger(st.next) ? st.next : 0);
  const failed=groups.filter(g=>g.status!=="ok" && (g.retryAt===undefined || g.retryAt>now));
  // A day's local allocation is not a provider denial. Consumers can
  // infer pacing from used + 2 > allowed, even when a real failure overlaps.
  const reason=failed.some(g=>g.detail!=="quota" &&
    (blocked(g) || g.status==="denied" || (!outage(g) && /^http-40[13](?:-|$)/.test(g.status)))) ? "denied"
    : failed.some(g=>g.detail==="quota" || g.status==="http-429") ? "quota"
    : failed.some(g=>g.status==="timeout") ? "timeout" : failed.length ? "unavailable" : null;
  return {used,limit:MAX_CALLS,allowed,attemptedAt,retryAt:retryAt>now ? retryAt : null,count,reason};
}

export class TrafficCameraCache {
  private state:DurableObjectState;
  private env:Credential;
  private pending?:Promise<Directory>;
  constructor(state:DurableObjectState, env:Credential){ this.state=state;this.env=env; }
  private async refresh(key:string){
    const saved=await this.state.storage.get<Directory>("osan");
    const now=Date.now(), {month,allowance}=budgetPeriod(now);
    const st=saved ?? {month,calls:0,attemptedAt:0,next:0};
    if(st.month>month)return st;
    if(st.month<month){st.month=month;st.calls=0;}
    // Two fixed requests per successful two-hour window (744 per 31
    // days). Count failures and bound retry bursts within the same pool.
    const dedicated=Boolean(this.env.ITS_CCTV_API_KEY?.trim());
    // A newly provisioned, separate service key must not be held back by
    // the previous service's denial. Never reset the call budget.
    const sameSource=(st.dedicated ?? false)===dedicated && st.rendition===HLS_HTTPS;
    // An approval timestamp is not permission to ignore a provider hold.
    const hold=st.groups?.find(group=>group.retryAt)?.retryAt;
    if(hold) st.next=hold;
    else if(st.groups?.length && st.groups.every(blocked)) {
      // One inexpensive check per day while the account lacks this service.
      // A newly approved service on the same key invalidates only denials
      // predating approval. No public request parameter can force a refresh.
      const approvedAt=Date.parse(this.env.ITS_CCTV_APPROVED_AT ?? "");
      st.next=st.attemptedAt<approvedAt && approvedAt<=now
        ? now : Math.max(st.next,st.attemptedAt+24*HOUR);
    } else if(st.groups?.length && st.groups.every(transient)) {
      st.next=Math.min(st.next,st.attemptedAt+15*60_000);
    }
    if((sameSource && st.next>now) || st.calls+classes.length>allowance) return st;
    const previous=sameSource ? st.groups : undefined;
    st.rendition=HLS_HTTPS;
    st.dedicated=dedicated;
    st.calls+=classes.length;
    st.attemptedAt=now;
    st.groups=undefined;
    st.next=now+2*HOUR;
    await this.state.storage.put("osan",st);
    // The service disallows overlapping requests on one key.
    st.groups=[];
    for (const [index,type] of classes.entries()) {
      // The first response or the durable reservation may cross KST
      // midnight. The old month's reservation cannot pay for a new send.
      const period=budgetPeriod(Date.now());
      if(period.month!==st.month){
        const remaining=classes.length-index;
        if(period.month<st.month || remaining>period.allowance)break;
        st.month=period.month;
        st.calls=remaining;
        await this.state.storage.put("osan",st);
      }
      const old=previous?.[index];
      const rendition=old && outage(old) && old.rendition!==CLIP_HTTPS ? CLIP_HTTPS : HLS_HTTPS;
      const group=await read(type,key,rendition);
      if(group.detail==="quota"){
        // Only the provider's explicit monthly-limit message reaches this case.
        group.retryAt=period.end;
      }
      st.groups.push({...group,rendition});
      if(group.retryAt){
        // The whole pair was reserved before I/O. Release only an unsent class.
        st.calls-=classes.length-index-1;
        st.next=group.retryAt;
        break;
      }
    }
    if(st.groups.length && !st.groups.some(group=>group.retryAt)){
      if(st.groups.every(blocked)) st.next=now+24*HOUR;
      else if(st.groups.every(transient)) st.next=now+15*60_000;
    }
    const current=budgetPeriod(Date.now()).month;
    if(current>st.month){st.month=current;st.calls=0;}
    await this.state.storage.put("osan",st);
    return st;
  }
  async fetch(request:Request){
    const url=new URL(request.url);
    if(request.method==="GET" && url.href==="https://camera-cache/status"){
      const headers={"Cache-Control":"private, no-store"};
      try{
        const saved=await this.state.storage.get<Directory>("osan");
        return Response.json({cameras:cameraMetric(saved,Date.now())},{headers});
      }catch{return new Response(null,{status:503,headers});}
    }
    if(url.pathname!=="/" || request.method!=="GET" || url.search)return Response.json({items:[]},{status:400});
    const key=this.env.ITS_CCTV_API_KEY?.trim() || this.env.ITS_API_KEY?.trim();
    if(!key)return Response.json({items:[]},{status:503});
    const work=this.pending ??= this.refresh(key).finally(()=>{this.pending=undefined});
    const st=await work;
    const valid=Date.now()>=st.attemptedAt && Date.now()<st.attemptedAt+2*HOUR;
    const groups=st.groups??[];
    return Response.json({
      items:valid ? groups.flatMap(g=>g.rows) : [],checkedAt:st.attemptedAt?new Date(st.attemptedAt).toISOString():null,
      reports:groups.map(({status,detail,reported,rejected,rendition},i)=>({type:classes[i],status,detail,reported,rejected,rendition})),
      refresh:{month:st.month,calls:st.calls,monthlyCap:MAX_CALLS},
    });
  }
}
