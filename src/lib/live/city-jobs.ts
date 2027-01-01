import {cityHiring,cityNotice,validWhen,type Job} from "../jobs";

type Announcement = {id:string;posted:string;title:string;employer:string;url:string};
function plain(s:string) {
  return s.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ")
    .replace(/<[^>]*>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/g,"&")
    .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g," ").trim();
}
const excluded=/합격|선정|결과|발표|취소|철회|부적격|인사발령|선발자|공시송달|모집종료|접수종료|개인정보|필기시험|면접|교육생|수강생|훈련생|참가자|타지역|수원시|평택시|화성시|용인시|봉사자|청렴|명단|[○〇*]|@|https?:|&#|\.{2}|…|\d{7,}|\d{2,4}[.-]\d{3,4}[.-]\d{4}/i;

// Accept only the city's hiring board. A title alone does not establish
// when a person can submit an application. Never publish list HTML or files.
export function cityCandidates(body:string,today:string) {
  if(!body.includes("list_tit")||!body.includes("list_date")) throw new Error("Missing hiring board");
  const out=new Map<string,Announcement>();
  for (const [tr] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cell=(key:string)=>tr.match(new RegExp('<td[^>]*class=["\\x27][^"\\x27]*\\b'+key+'\\b[^"\\x27]*["\\x27][^>]*>([\\s\\S]*?)</td>',"i"))?.[1]??"";
    const title=plain(cell("list_tit"));
    const text=title.replace(/\s+/g,"");
    const posted=plain(cell("list_date"));
    if(!validWhen(posted)||posted.length!==10||posted>today||Date.parse(today)-Date.parse(posted)>45*86400000) continue;
    if(title.length<5||title.length>110||excluded.test(text)||!/(채용|모집|임용)/.test(text)||
      !/(기간제|근로자|직원|일자리|인턴|공무원|공무직|채용|조리사|교사|상담사|관리원)/.test(text)) continue;
    const href=cell("list_tit").match(/data-action=["']([^"']+)["']/i)?.[1];
    if(!href) continue;
    const url=URL.parse(href.replaceAll("&amp;","&"),cityHiring);
    const n=url?.searchParams.get("notAncmtMgtNo")??"";
    if(!/^\d{1,12}$/.test(n)||url?.href!==cityNotice(n)) continue;
    const dept=plain(cell("list_dept"));
    const employer="오산시 공고"+(/^[가-힣]{2,18}(과|실|센터|사업소|도서관)$/.test(dept) ? " "+dept : "");
    const id="city-"+n;
    out.set(id,{id,title,posted,employer,url:cityNotice(n)});
  }
  return Array.from(out.values());
}

function readDate(raw:string,defaultYear:string) {
  const match=raw.match(/^\s*(?:(20\d\d)\s*[.년/-]\s*)?(\d{1,2})\s*[.월/-]\s*(\d{1,2})\s*[.일]?\s*(?:\([월화수목금토일]\))?\s*(?:(\d{1,2}):(\d\d))?/);
  if(!match || /오전|오후|\d\s*시|\d:/.test(raw.slice(match[0].length,match[0].length+10))) return;
  const [,year=defaultYear,month,day,hour,minute]=match;
  const value=year+"-"+month.padStart(2,"0")+"-"+day.padStart(2,"0")+(hour?"T"+hour.padStart(2,"0")+":"+minute:"");
  return validWhen(value) ? value : undefined;
}

export function cityApplication(row:Announcement,html:string):Job|undefined {
  const content=plain(html.match(/<div[^>]*class=["']view_cont["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]??"");
  if(!content || /채용취소|모집중단|조기마감|선착순|마감시까지|타지역근무/.test(content.replace(/\s+/g,"")))return;
  // Deliberately ignore 공고기간 / 사업기간 / 근무기간 and dates in attachments.
  const ranges=[...content.matchAll(/(?:접\s*수|신\s*청)\s*기\s*간\s*[:：]?\s*(20\d\d[^~∼～]{2,36})[~∼～]([^~∼～]{3,40})/g)];
  if (ranges.length!==1) return;
  const [,a,b]=ranges[0];
  let start=readDate(a,"");
  let end=readDate(b,start?.slice(0,4)??"");
  if(!start||!end||start.slice(0,10)<row.posted||end<start.slice(0,10) ||
    Date.parse(end.slice(0,10))-Date.parse(start.slice(0,10))>90*86400000)return;
  // The board can give dates first, then specific window hours separately.
  const time=content.match(/(?:접수시간|접수방법\s*[:：]?\s*근무시간)[^0-9]{0,16}(\d{1,2}:\d\d)\s*[~∼～]\s*(\d{1,2}:\d\d)/);
  if(time) {
    if(start.length===10) start+="T"+time[1].padStart(5,"0");
    if(end.length===10) end+="T"+time[2].padStart(5,"0");
  }
  if(!validWhen(start)||!validWhen(end))return;
  return {...row,category:"공공",start,end};
}
