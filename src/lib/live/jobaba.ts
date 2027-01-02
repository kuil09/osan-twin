import {ProviderFailure,providerJson, providerKey} from "./provider-request";
import {cached} from "./cache";
import {directoryRead,currentJobReview,type JobReview} from "./public-directory";
import {currentJobs, jobsArchiveDays, validWhen,type Job,type JobsCoverage} from "../jobs";
import {seoulDay,DAY_MS} from "../service-day";
import file from "./jobaba-open.json";

type Table="GGJOBABARECRUSTM"|"JobFndtnPublJob";
type Row=Record<string,unknown>;
const tables:Table[]=["GGJOBABARECRUSTM","JobFndtnPublJob"];
export const jobabaDate=file.date;
const region="https://job.gg.go.kr/empmn/enterpriseEmployListNew.do?srchLegalCd=4137";

// Dated editorial exceptions. The province can still list already withdrawn
// jobs, multiple versions of a posting, and jobs advertised for another city.
// Do not restore them from a later duplicate or from a different URL query.
const excluded=new Set([
  "K180622611050008","K180622611110003","KJKW002611180001","50424464",
  "K180622611300009","KJKX002612010002","KJKW002612080006","KJK6002612140016","50560712",
  "94160", // city-53693 has a more precise closing time and application link
  "93942", // office visit on a holiday, no remaining hours verified
]);
const terms:Record<string,string>={
  K180622611270003:"사무경리 담당자",K180622612150002:"온라인 쇼핑몰 운영",
  KJKW002612010003:"화장품 포장","50553328":"생산제조기사","50506630":"제형개발",
  K180012612210064:"운암대동황토방",K180012612210066:"오산역 이편한세상1단지",
  K180622612140010:"용접",K180522612140056:"오산롯데캐슬스카이파크",
};

const shortTitle:Record<string,string>={
  "94152":"베트남어 통번역 지원사", "14920":"반도체 부품 보온제품 제작 · 외국인 채용",
  "14876":"식품 생산 · 외국인 채용",
  K180012612210064:"운암대동황토방 아파트 실내 미화",K180012612210066:"오산역 이편한세상 1단지 미화",
  K180522612140056:"오산롯데캐슬스카이파크 보안", KJKW002612080005:"e편한세상 오산세교 경비",
  K180622612070017:"오산 LG생활건강 물류센터 현장직",K180622612020004:"장비 설치·해체·이설·도킹 엔지니어",
  K180622612010018:"시내버스 회사 사무직",K180622611270003:"사무·경리 담당자",
  K180622612150002:"온라인 쇼핑몰 MD·웹디자인",KJKW002612010003:"화장품 포장",
  "50553328":"화장품 생산·제조 기사","50506630":"화장품 클렌저 제형 개발",
  K180622612140010:"본사 용접 부문 신입·경력",KJKW002612080001:"드라마타워 미화",
  K180622611160002:"소방공사 관리·공무·안전관리",K180622611160006:"현장 관리·견적",
  K180622611230022:"화물차 관리 사무직",K180622612010013:"제품 설치·유지보수","50577190":"물류 수출 사무직",
};
function clean(value:unknown,max=130) {
  if (typeof value!=="string")return "";
  const text=value.normalize("NFC").replace(/\s+/g," ").trim();
  return text.length>max || /[<>@]|https?:|0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}\b|[가-힣]○/.test(text) ? "" : text;
}
function dateOf(value:unknown) {
  const raw=String(value??"");
  const day=raw.replace(/^(20\d\d)(\d\d)(\d\d)$/,"$1-$2-$3");
  return day.length===10 && validWhen(day) ? day : "";
}
function duration(text:string) {
  if (/^기간의 정함이 없는/.test(text))return "기간 제한 없음";
  if (/^기간의 정함이 있는/.test(text)) {
    const months=text.match(/(\d+)\s*개월/)?.[1];
    return months?months+"개월 계약":"기간제";
  }
  return text.split("/")[0].trim();
}
function wage(value:string) {
  // An amount with no pay period isn't comparable to a monthly salary.
  const m=value.match(/^(시급|일급|월급|연봉)\s*([\d,]+)\s*(만원|원)(?:\s*~\s*([\d,]+)\s*(만원|원))?$/);
  if (!m || (m[5] && m[5]!==m[3]))return;
  const n=(v:string)=>Number(v.replaceAll(",",""));
  const fmt=(v:string)=>n(v).toLocaleString("ko-KR");
  if (!(n(m[2])>0) || (m[4] && !(n(m[4])>=n(m[2]))))return;
  return m[1]+" "+fmt(m[2])+(m[4] && n(m[2])!==n(m[4])?"~"+fmt(m[4]):"")+m[3];
}

function destination(link:unknown,government:boolean,company:string) {
  if(typeof link!=="string" || link.length>480)return;
  let u:URL;
  try { u=new URL(link); } catch { return; }
  if(u.username || u.password || u.port || u.hash)return;
  if(u.origin==="https://job.gg.go.kr" && u.pathname===(government ? "/pblcEmpmn/publicJobDetail.do":"/empmn/jobEntDtl.do")) {
    const id=u.searchParams.get("seq");
    if(id && /^\d{1,12}$/.test(id))return {id,url:u.origin+u.pathname+"?seq="+id,viaSearch:false};
  }
  if(government)return;
  // Partner jobs have no native detail route. Resolve only within Jobaba,
  // never forward a raw provider URL, referral parameter or insecure link.
  const work=u.hostname==="www.work.go.kr" && /^https?:$/.test(u.protocol) &&
    u.pathname==="/empInfo/empInfoSrch/detail/empDetailAuthView.do" && u.searchParams.get("wantedAuthNo");
  const korea=u.origin==="https://www.jobkorea.co.kr" && u.pathname.match(/^\/Recruit\/GI_Read\/(\d+)$/)?.[1];
  const id=work && /^K[A-Z\d]{10,22}$/.test(work) ? work : korea;
  if(!id)return;
  const keyword=terms[id] || company.replace(/\(주\)|㈜/g,"").trim();
  if(keyword.length>=2)return {id,url:region+"&schTxt="+encodeURIComponent(keyword),viaSearch:true};
}

// Inspect the provider title before replacing it with an edited one. Some
// listings keep their original ID and dates after a withdrawal. Conditions
// such as "채용 시 마감" and "조기 마감 가능" do not indicate a closure.
function closedPosting(title:string) {
  const compact=title.normalize("NFKC").replace(/[\s\u200b-\u200d\ufeff]/g,"");
  return /취소|철회/.test(compact) ||
    /(?:^|[([【<「〈《])(?:공고|모집|접수|채용|지원|신청|전형|채용공고|원서접수)?(?:조기)?(?:마감|종료)(?:완료|됨)?(?:[)\]】>」〉》]|$)/.test(compact) ||
    /(?:접수|모집|채용|지원|신청|전형|채용공고)(?:조기)?(?:마감|종료)(?:완료|됨|되었습니다|됐습니다)?[.!]?$/.test(compact);
}

export function jobabaJob(table:Table,row:Row,asOf:string):Job|undefined {
  const gov=table==="JobFndtnPublJob";
  const original=clean(gov?row.PBLANC_TITLE:row.PBANC_CONT);
  const employer=clean(gov?row.INST_NM:row.ENTRPRS_NM,80);
  if(!original || !employer || closedPosting(original) || /합격자|전형결과|개인정보|참가자|수강생|교육생/.test(original))return;
  if(gov ? !/^\[오산시\]/.test(original) :
    String(row.WORK_REGION_CD_CONT)!=="4137" || row.WORK_REGION_CONT!=="오산시")return;
  if(/(?:화성|용인|평택|수원|안성|동탄|서울)(?:시|공장|지점|근무|[)】\]])/.test(original))return;
  const dest=destination(gov?row.DETAIL_PAGE_URL:row.URL,gov,employer);
  if(!dest || excluded.has(dest.id))return;
  const start=dateOf(gov?row.RECRUT_BEGIN_DE:row.RCPT_BGNG_DE);
  const end=dateOf(gov?row.RECRUT_END_DE:row.RCPT_END_DE);
  if(!dateOf(asOf)||!start||!end||start>end||end<asOf||Date.parse(end)-Date.parse(start)>365*DAY_MS ||
    Date.parse(end)-Date.parse(asOf)>365*DAY_MS)return;
  const count=Number(row.EMPLMNT_PSNCNT);
  const career=clean(row.CAREER_DIV,24).replace(/^무관$/,"경력 무관");
  const education=clean(row.ACDMCR_DIV,32).replace(/^학력무관$/,"학력 무관");
  const title=shortTitle[dest.id] ?? original.replace(/^\[오산시\]\s*/,"").replace(/\.{2,}$/,"…");
  return {
    id:"jobaba-"+dest.id,category:gov?"공공":"민간",title,employer,start,end,
    ...(Number.isInteger(count)&&count>0&&count<=1000?{count}:{}),
    schedule:duration(clean(row.PBANC_FORM_DIV)), pay:wage(clean(row.SALARY_COND,45)),
    place:"오산시",work:clean(row.RECRUT_FIELD_NM,65),eligibility:[career,education].filter(Boolean).join(" · "),
    url:dest.url, jobaba:{date:asOf,viaSearch:dest.viaSearch,career,education},
  };
}

export function jobabaRows(table:Table,payload:unknown) {
  const data=(payload as Partial<Record<Table,unknown[]>>)?.[table];
  if((payload as {RESULT?:{CODE?:string}})?.RESULT?.CODE==="INFO-200")return {count:0,rows:[]};
  if(!Array.isArray(data))throw Error("Missing regional jobs table");
  const head=data.find(v=>v && typeof v==="object" && "head" in v) as {head:Row[]}|undefined;
  const count=Number(head?.head?.find(h=>"list_total_count" in h)?.list_total_count);
  const result=head?.head?.find(h=>"RESULT" in h)?.RESULT as {CODE?:string}|undefined;
  const rows=(data.find(v=>v && typeof v==="object" && "row" in v) as {row:Row[]}|undefined)?.row;
  if(result?.CODE!=="INFO-000" || !Number.isSafeInteger(count) || count<0 || !Array.isArray(rows) ||
    rows.length>1000 || rows.length>count || rows.some(row=>!row || typeof row!=="object" || Array.isArray(row)) ||
    (!rows.length && count>0)) throw Error("Invalid regional job data");
  return {count,rows};
}

function selection(table:Table,rows:Row[],day:string,complete:boolean) {
  // An explicit cancellation, shortened deadline or change of workplace must
  // also supersede the archive. Compare trusted source IDs before filtering.
  const government=table==="JobFndtnPublJob";
  const seen=new Set<string>();
  const invalid=new Set<string>();
  const items=new Map<string,Job>();
  for (const row of rows) {
    const dest=destination(government?row.DETAIL_PAGE_URL:row.URL,government,"잡아바");
    if (!dest) continue;
    const id="jobaba-"+dest.id;
    seen.add(id);
    const job=jobabaJob(table,row,day);
    const prior=items.get(id);
    // There is no row revision or guaranteed ordering. Conflicting windows
    // for one ID cannot tell us whether residents can still apply.
    if (!job || (prior && (prior.start!==job.start || prior.end!==job.end))) {
      invalid.add(id);
      items.delete(id);
    } else if (!invalid.has(id)) items.set(id,job);
  }
  return {items:Array.from(items.values()),seen,complete};
}

// The enterprise API has only company and title filters. "오산" in a title
// supplements the bulk release, never replaces the region check. Search newer
// openings only within a fixed page budget, independent of visits or UI filters.
async function load(table:Table,apiKey:string,date:string) {
  const rows:Row[]=[];
  const started=Date.now();
  const signal=AbortSignal.timeout(15_000);
  let total:number|undefined;
  for(let page=1;page<=3;page++){
    const query=new URLSearchParams({KEY:apiKey,Type:"json",pIndex:String(page),pSize:"1000"});
    if(table==="GGJOBABARECRUSTM")query.set("PBANC_CONT","오산");
    // The first filter can span pages. Bound total wait instead of giving
    // each page a fresh budget. Never include a request URL in diagnostics.
    let phase="connect",status=0;
    try {
      if (Date.now() - started >= 15_000) throw Error("Regional jobs deadline");
      const payload=await providerJson("gg",table,"https://openapi.gg.go.kr/"+table+"?"+query,{
        cache:"no-store",redirect:"error",signal,
        // This API mislabels its JSON as HTML and fails on a strict Accept.
        // Ask for JSON via Type and validate the body and rows below.
        headers:{"Accept":"*/*"},
      },async response=>{
        status=response.status;
        phase="headers";
        if(Number(response.headers.get("content-length"))>4_000_000)throw Error("Regional jobs unavailable");
        phase="body";
        const raw=await response.text();
        if(raw.length>3_500_000 || !raw.trimStart().startsWith("{"))throw Error("Unexpected jobs response");
        return JSON.parse(raw);
      });
      phase="schema";
      const result=jobabaRows(table,payload);
      total ??= result.count;
      if(result.count!==total || result.rows.length!==Math.min(1000,total-rows.length))
        throw Error("Unexpected jobs page");
      rows.push(...result.rows);
      if(rows.length===total)return selection(table,rows,date,true);
    } catch (error) {
      const reason=error instanceof ProviderFailure ? error.reason : "invalid";
      const code=error instanceof ProviderFailure ? error.status || status : status;
      // Include network timeouts (no HTTP status). Never log a URL, key,
      // requester, response text, raw error or stack.
      console.warn("[jobs-feed]", table, page, phase, code, signal.aborted?"timeout":reason, Date.now()-started);
      // Retain validated pages, never mark an interrupted scan complete.
      if (rows.length) break;
      if (signal.aborted) throw new DOMException("Job feed timeout","TimeoutError");
      if (error instanceof ProviderFailure) throw error;
      throw Error("Regional jobs unavailable");
    }
  }
  return selection(table,rows,date,false);
}

const baseline=tables.map(table=>selection(table,file[table],file.date,true).items);
export async function jobabaFeed(now:number, reviewedOnly=false, review?:JobReview) {
  const today=seoulDay(new Date(now)).date;
  const key=reviewedOnly ? undefined : providerKey(process.env.GG_OPENAPI_KEY);
  const prior=review ?? (reviewedOnly ? currentJobReview(today) : undefined);
  // A cold process cannot assume that no postings were withdrawn. If the
  // production journal is unavailable, keep the independent city listings.
  const trusted=process.env.VERCEL_ENV!=="production" ||
    (!!providerKey(process.env.GG_OPENAPI_KEY) && !!process.env.DATABASE_URL?.trim() && prior?.edition===file.date);
  const usable=trusted && file.date<=today && Date.parse(today)-Date.parse(file.date)<jobsArchiveDays*DAY_MS;
  const omitted=new Set(prior?.edition===file.date ? prior.excluded : []);
  const failures:unknown[]=[];
  const sources=await Promise.all(tables.map(async(table,i)=>{
    const saved=usable?baseline[i].filter(job=>!omitted.has(job.id)):[];
    if(!key)return {items:saved,at:null,state:"unavailable" as const};
    // The shared lease is the cache in production. Never extend a partial
    // result with a second process-level TTL.
    const scan=async()=>({...await load(table,key,today),at:Date.now()});
    const live=await (process.env.VERCEL_ENV==="production" ? scan() :
      cached("jobaba:"+table+":"+today,6*3600_000,scan)).catch(error=>{failures.push(error);return null});
    if (!live) return {items:saved,at:null,state:"unavailable" as const};
    const checkedAt=new Date(live.at).toISOString();
    const fresh=live.items.map(job=>({...job,jobaba:{...job.jobaba!,checkedAt}}));
    // Title search covers only a subset of private jobs. Only the public
    // directory is a true replacement after every page has been checked.
    const authoritative=table==="JobFndtnPublJob" && live.complete;
    // If a source withdraws or shortens a posting, its old dates must not
    // resurface during the next outage. A later live row can still appear.
    for (const job of saved) {
      if (!authoritative && !live.seen.has(job.id)) continue;
      const replacement=fresh.find(row=>row.id===job.id);
      if (!replacement || replacement.end<job.end || replacement.start>job.start) omitted.add(job.id);
    }
    const older=authoritative ? [] : saved.filter(job=>!live.seen.has(job.id));
    const state:JobsCoverage=live.complete?"complete":"partial";
    return {items:[...fresh,...older],at:live.at,state};
  }));
  const updates=sources.flatMap(s=>s.at==null?[]:[s.at]);
  // Both providers failed. Let the shared directory publish the failure.
  // The HTTP route can still serve an independently dated, unexpired export.
  if (key && !updates.length) {
    throw failures.find(e=>e instanceof ProviderFailure && (e.reason==="denied"||e.reason==="quota")) ??
      failures.find(e=>e instanceof Error && e.name==="TimeoutError") ?? failures[0] ?? new ProviderFailure("unavailable");
  }
  if (review) review.excluded=usable ? baseline.flat().filter(job=>omitted.has(job.id)).map(job=>job.id) : [];
  const api=updates.length>0;
  const items=currentJobs([],sources.flatMap(s=>s.items),now).map(row=>row.job);
  return {items,jobaba:{
    mode:api?"api" as const:"export" as const,date:api?today:file.date,
    enterprise:sources[0].state,government:sources[1].state,received:items.filter(job=>job.jobaba?.checkedAt).length,
  },checkedAt:api?new Date(Math.min(...updates)).toISOString():null,
    partial:key ? sources.some(s=>s.state!=="complete") : reviewedOnly || process.env.VERCEL_ENV==="production"};
}

export function jobabaDirectory(now:number) {
  if (!providerKey(process.env.GG_OPENAPI_KEY)) return;
  const review:JobReview={edition:file.date,excluded:[]};
  return directoryRead("jobs",seoulDay(new Date(now)).date,()=>jobabaFeed(now,false,review),value=>value.partial,review);
}
