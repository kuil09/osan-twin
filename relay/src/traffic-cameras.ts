// ITS CCTV public directory, scoped to Osan. Never proxy viewer-provided URLs,
// expose the upstream credential, follow redirects or store a camera recording.
const HOUR=3600_000;
const REGION={minX:"126.9951", maxX:"127.1037", minY:"37.1253", maxY:"37.2005"};
const classes=["ex","its"] as const;
const MAX_CALLS=900;
type RoadClass=typeof classes[number];
type Camera={cctvName:string; coordX:number; coordY:number; cctvUrl:string};
type Group={status:string; rows:Camera[]; reported:number; rejected:Record<string,number>};
type Directory={month:string;calls:number;attemptedAt:number;next:number;groups?:Group[]};
type Credential={ITS_API_KEY?:string};
type Row=Record<string,unknown>;
const forbidden=/(?:0(?:1[016789]|2|[3-6]\d)[- .]?\d{3,4}[- .]?\d{4}|[0-9]{6}-?[1-8]\d{6}|@|token|signature|apikey|password|secret)/i;
const domains=["its.go.kr","ex.co.kr","roadplus.co.kr","gits.gg.go.kr","ktict.co.kr"];

function rejected(status:string):Group {return {status,rows:[],reported:0,rejected:{}};}
function parse(response:unknown,key:string):Group {
  if(!response || typeof response!=="object")return rejected("invalid");
  const root=response as Row;
  const data=(root.response || root) as Row;
  const header=(data.header ?? root.header ?? {}) as Row;
  const code=header.resultCode ?? data.resultCode ?? data.code;
  if (code!=null && !/^(?:0+|200)$/.test(String(code))) return rejected("denied");
  const body=(data.body ?? data) as Row;
  let items=body.items ?? body.data;
  if(items && !Array.isArray(items))items=(items as Row).item;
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
    if(!/^https:\/\/[a-z0-9.-]+\/[\w./-]+\.(?:m3u8|mp4)$/i.test(raw) || media.href!==raw || raw.length>512 || forbidden.test(raw)) {exclude("format");continue;}
    result.rows.push({cctvName,coordX,coordY,cctvUrl:raw});
  }
  return result;
}

async function read(type:RoadClass,key:string):Promise<Group>{
  const query=new URLSearchParams({apiKey:key,type,cctvType:"1",...REGION,getType:"json"});
  try{
    const res=await fetch("https://openapi.its.go.kr:9443/cctvInfo?"+query,{
      redirect:"manual",headers:{Accept:"application/json"},signal:AbortSignal.timeout(11_000),
    });
    if(res.status!==200 || Number(res.headers.get("content-length"))>1_000_000){
      await res.body?.cancel();
      return rejected("http-"+res.status);
    }
    const raw=await res.text();
    if(raw.length>1_000_000)return rejected("invalid");
    return parse(JSON.parse(raw.replace(/^\uFEFF/,"")),key);
  } catch(e){
    return rejected(e instanceof Error && ["AbortError","TimeoutError"].includes(e.name)?"timeout":"unavailable");
  }
}

export class TrafficCameraCache {
  private state:DurableObjectState;
  private env:Credential;
  private pending?:Promise<Directory>;
  constructor(state:DurableObjectState, env:Credential){ this.state=state;this.env=env; }
  private async refresh(key:string){
    const now=Date.now(), kst=new Date(now+9*HOUR);
    const month=kst.toISOString().slice(0,7);
    const st=await this.state.storage.get<Directory>("osan") ?? {month,calls:0,attemptedAt:0,next:0};
    if(st.month!==month){st.month=month;st.calls=0;}
    // Two fixed requests per successful two-hour window (744 per 31
    // days). Count failures and bound retry bursts within the same pool.
    const days=new Date(Date.UTC(kst.getUTCFullYear(),kst.getUTCMonth()+1,0)).getUTCDate();
    const allowance=Math.min(MAX_CALLS,Math.floor(MAX_CALLS*kst.getUTCDate()/days));
    if(st.next>now || st.calls+classes.length>allowance) return st;
    st.calls+=classes.length;
    st.attemptedAt=now;
    st.groups=undefined;
    st.next=now+2*HOUR;
    await this.state.storage.put("osan",st);
    st.groups=await Promise.all(classes.map(type=>read(type,key)));
    if(st.groups.every(g=>g.status==="timeout" || g.status==="unavailable" || /^http-5/.test(g.status))) st.next=now+15*60_000;
    await this.state.storage.put("osan",st);
    return st;
  }
  async fetch(request:Request){
    if(request.method!=="GET" || new URL(request.url).search)return Response.json({items:[]},{status:400});
    const key=this.env.ITS_API_KEY?.trim();
    if(!key)return Response.json({items:[]},{status:503});
    const work=this.pending ??= this.refresh(key).finally(()=>{this.pending=undefined});
    const st=await work;
    const valid=Date.now()>=st.attemptedAt && Date.now()<st.attemptedAt+2*HOUR;
    const groups=valid ? st.groups??[] : [];
    return Response.json({
      items:groups.flatMap(g=>g.rows),checkedAt:st.attemptedAt?new Date(st.attemptedAt).toISOString():null,
      reports:groups.map(({status,reported,rejected},i)=>({type:classes[i],status,reported,rejected})),
      refresh:{month:st.month,calls:st.calls,monthlyCap:MAX_CALLS},
    });
  }
}
