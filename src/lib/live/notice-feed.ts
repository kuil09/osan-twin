import type { DatedNotice } from "@/lib/life-timing";
import { scheduleCurrent, shiftSeoulDate } from "@/lib/incoming";
import verified from "./verified-notices.json";

export type Notice = DatedNotice & {
  id:string; title:string; source:string; category:string; url:string;
  published_at:string; checked_at:string; summary:string; place?:string;
  dong?:string; audience?:string; benefit?:string; contact?:string;
  start?:string; end?:string; apply_from?:string; apply_at?:string; deadline?:string|null; deadline_at?:string;
  lat?:number; lon?:number;
};
export type Venue = { name:string; lat:number; lon:number };
type Board = { key:string; name:string; list:string; kind:"library"|"school"|"child"|"dong"|"arts" };
const library: Board = {key:"library",name:"오산시도서관",kind:"library",list:"https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostList.do"};
const schools: Board[] = [
  {key:"unam-e",name:"운암초등학교 가정통신문",kind:"school",list:"https://unam-e.goehs.kr/unam-e/na/ntt/selectNttList.do?mi=6381&bbsId=3178"},
  {key:"woonam-m",name:"운암중학교 가정통신문",kind:"school",list:"https://woonam-m.goehs.kr/woonam-m/na/ntt/selectNttList.do?mi=13877&bbsId=7515"},
];
const services: Board[] = [
  {key:"child-center",name:"오산시육아종합지원센터",kind:"child",list:"https://www.osanchild.or.kr/board/list.asp?BoardID=0001"},
  {key:"arts",name:"오산문화재단",kind:"arts",list:"https://www.osan.go.kr/arts/contents.do?mId=0101010000"},
  ...["중앙동","대원1동","대원2동","남촌동","신장1동","신장2동","세마동","초평동"].map((dong,i)=>({
    key:"dong-"+i,name:dong+" 행정복지센터",kind:"dong" as const,
    list:"https://www.osan.go.kr/csc/bbs/list.do?ptIdx=111&mId="+["0101020100","0102070100","0107020100","0103020100","0104020100","0108020100","0105020100","0106020100"][i],
  })),
];
export function boardsFor(turn:number) {
  // Continue after the previous one-board cycle (83272 ended at 중앙동).
  const first=(turn*2+7)%services.length;
  const primary=[library,schools[1],library,schools[0]][turn%4];
  return [primary,services[first],services[(first+1)%services.length]];
}

function text(s:string) {
  return s.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ")
    .replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&#39;/g,"'")
    .replace(/&quot;/g,'"').replace(/\s+/g," ").trim();
}
function dateOf(raw:string) {
  const m=raw.trim().match(/^(20\d{2})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})[일.]?$/);
  if(!m) return;
  const day=[m[1],m[2].padStart(2,"0"),m[3].padStart(2,"0")].join("-");
  const ms=Date.parse(day+"T00:00:00Z");
  if(Number.isFinite(ms) && new Date(ms).toISOString().startsWith(day)) return day;
}

// The centre's notices and its general childcare news use the same path.
// Accept one BoardID and one serial only. Discard paging and search state.
function childPost(url:URL) {
  if(url.origin!=="https://www.osanchild.or.kr" || url.pathname!=="/board/view.asp")return;
  const params=[...url.searchParams];
  const boards=params.filter(([key])=>key.toLowerCase()==="boardid");
  const serials=params.filter(([key])=>key.toLowerCase()==="sn");
  if(boards.length!==1 || boards[0][1]!=="0001" || serials.length!==1)return;
  const id=serials[0][1];
  if(/^\d{1,12}$/.test(id))return id;
}

export function noticeKey(value?:string|null) {
  if (!value) return "";
  try {
    const u=new URL(value);
    if(u.hostname==="www.osanchild.or.kr" && u.pathname==="/board/view.asp") {
      const id=childPost(u);
      return id ? "child-center:"+id : "";
    }
    if (u.hostname==="www.osanlibrary.go.kr" && u.searchParams.get("postIdx")) return "library:"+u.searchParams.get("postIdx");
    if (u.hostname==="www.osan.go.kr" && u.searchParams.get("bIdx")) return "city:"+u.searchParams.get("bIdx");
    if (u.hostname.endsWith(".goehs.kr") && /\/selectNttInfo\.do$/.test(u.pathname) && u.searchParams.get("nttSn"))
      return "school:"+u.hostname+":"+u.searchParams.get("nttSn");
    u.hash=""; u.searchParams.sort();
    return u.href;
  } catch { return ""; }
}

// Numeric identifiers only. Never follow a URL supplied by an untrusted row.
function detail(board:Board,row:string,tag:string) {
  const url=new URL(board.list);
  switch (board.kind) {
    case "library": {
      const id=tag.match(/fnDetail\(['"](\d{1,12})['"]\)/)?.[1];
      if (id) return [id,board.list.replace("List.do","Detail.do?postIdx="+id)];
      break;
    }
    case "school": {
      const id=tag.includes("nttInfoBtn") && tag.match(/data-id="(\d{1,12})"/)?.[1];
      if (id) return [id,board.list.replace("List.do","Info.do")+"&nttSn="+id];
      break;
    }
    case "child": {
      const href=tag.match(/\shref=['"](view\.asp\?[^'"]+)['"]/i)?.[1];
      const id=href && childPost(new URL(href.replace(/&amp;/gi,"&"),url));
      if(id)return [id,url.origin+"/board/view.asp?BoardID=0001&sn="+id];
      break;
    }
    case "dong": {
      const m=row.match(/goTo\.view\('[^']*','(\d{1,12})','111','(\d+)'\)/);
      if (m && m[2]===url.searchParams.get("mId")) return [m[1],url.origin+"/csc/bbs/view.do?bIdx="+m[1]+"&ptIdx=111&mId="+m[2]];
      break;
    }
    case "arts": {
      const id=tag.match(/\/arts\/program\/view\.do\?mId=0101010000&(?:amp;)?idx=(\d{1,12})['"]/)?.[1];
      if (id) return [id,url.origin+"/arts/program/view.do?mId=0101010000&idx="+id];
    }
  }
}

const privateOrExpired = /개인정보|명단|선정결과|합격|배정결과|채용|공시송달|입찰|징계|수납|징수|스쿨뱅킹|\*\*|@|\d{2,4}[- .]\d{3,4}[- .]\d{4}|\d{7,}|https?:|\.\.$|…$/;
function withheld(title:string) {
  const normalized=title.normalize("NFKC").replace(/[\u200B-\u200F\uFEFF]/g,"");
  const compact=normalized.replace(/\s/g,"");
  return privateOrExpired.test(normalized) || /개인정보|명단|선정(?:결과|자)|당첨(?:결과|자)|합격|배정결과|추첨결과|채용|입찰|모집완료|접수종료|&#|[가-힣][*○◯●][가-힣*○◯●]/.test(compact)
    || /01[016789]\D?\d{3,4}\D?\d{4}/.test(compact);
}
type Closure = { title:string; status:"registration"|"cancelled" };
export type ClosedRegistration = Pick<Notice,"id"|"url"|"published_at"> & Closure;

// A complete bracketed status at either edge only. A deadline, instructions
// for cancelling a reservation, or a later correction are not such a status.
function closedTitle(title:string):Closure|undefined {
  const value=title.normalize("NFKC").trim();
  const marker=/\[\s*([가-힣\s]+?)\s*\]|\(\s*([가-힣\s]+?)\s*\)/g;
  for(const match of value.matchAll(marker)) {
    if(match.index!==0 && match.index+match[0].length!==value.length)continue;
    const label=(match[1]??match[2]).replace(/\s/g,"");
    const cancelled=/^(행사|공연|강좌|강의|교육|강연|특강)취소$/.test(label);
    if(!cancelled && !/^(?:(접수|신청|모집)(종료|마감|마감완료)|모집완료)$/.test(label))continue;
    const base=(match.index===0?value.slice(match[0].length):value.slice(0,match.index)).trim();
    if(base.length<6 || withheld(base) || /연장|취소|재개|정정|변경|추가\s*모집|임박|재모집|마감|신청\s*종료|모집\s*종료/.test(base))return;
    return {title:base,status:cancelled?"cancelled":"registration"};
  }
}

export function automaticStatus(item:Notice) {
  return item.id.startsWith("notice-") ? closedTitle(item.title) : undefined;
}

export function applyClosure(item:Notice, closure:Closure):Notice|undefined {
  if(closure.status==="cancelled") {
    // Build an undated notice so sessions, waitlists and booking milestones
    // can never restore either the cancelled event or its signup dates.
    const {id,source,url,published_at,checked_at}=item;
    return {id,source,url,published_at,checked_at,category:"기관 공지",
      title:"[행사 취소] "+closure.title,summary:"행사가 취소됐습니다."};
  }
  if(!item.start && !item.end)return;
  return {...item,title:"[접수 마감] "+closure.title,summary:"접수가 끝났습니다.",
    apply_from:undefined,apply_at:undefined,deadline:undefined,deadline_at:undefined,
    waitlist:undefined,waiting:undefined,enrollment:undefined,event_booking:undefined};
}

// Reinterpret saved automatic items too, including snapshots predating
// status support. Never rewrite reviewed notices or infer a class date.
function normalizeNotice(item:Notice) {
  if(!item.id.startsWith("notice-"))return item;
  const status=automaticStatus(item);
  const row=status ? applyClosure(item,status) : item;
  if(!row || withheld(row.title))return;
  if(row.category==="기관 공지" && row.start &&
     /강좌|특강|강연|체험교실|독서교실|수강생|교육생/.test(row.title) &&
     !/휴관|휴강|강사|설문|수요\s*조사|만족도|시설\s*점검|강좌실|대관|대여|강연장/.test(row.title)) {
    return {...row,category:"강좌"};
  }
  return row;
}

export function listNotices(board:Board,html:string,checked:string,today:string,closed?:ClosedRegistration[]) {
  const items:Notice[]=[];
  const identifiers=new Set<string>();
  let rows=0;
  for(const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const dates=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>dateOf(text(m[1]).replace(/^등록일\s*/,""))).filter(Boolean);
    if(dates.length!==1) continue;
    const published=dates[0]!;
    for(const [,tag,inner] of row.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)) {
      const info=detail(board,row,tag);
      if(!info) continue;
      rows++;
      const [idx,url]=info;
      const title=text(inner.replace(/<span class="sr-only">[^<]*<\/span>/g,""));
      if(published>today || title.length<6 || title.length>128)break;
      const base=closedTitle(title);
      if(base) {
        // A district table sometimes puts navigation on the row instead of
        // the anchor. Do not assign a neighbouring link's status to this ID.
        if(board.kind==="dong" && (row.match(/goTo\.view\(/g)?.length!==1 ||
          row.match(/<a\b/gi)?.length!==1))break;
        closed?.push({id:"notice-"+board.key+"-"+idx,url,published_at:published,...base});
        break;
      }
      if(published<shiftSeoulDate(today,-14) || withheld(title))break;
      const performance=board.kind==="arts" && /음악회|콘서트|연주회|뮤지컬|연극|음악극|독주회|독창회/.test(title);
      if(!performance && !/교육|강좌|체험|행사|공연|강연|돌봄|학기|운영|교실|방학|등교|졸업|입학|모집|휴관|지원|부모|안전|독서|축제|특강/.test(title)) break;
      if(identifiers.has(idx))break;
      identifiers.add(idx);
      items.push({
        id:"notice-"+board.key+"-"+idx,title,url,source:board.name,
        category:board.kind==="school"?"가정통신문":board.kind==="arts"?"문화재단 공연":"기관 공지",
        checked_at:checked,published_at:published,summary:board.name+" · "+published.replaceAll("-",".")+" 게시",
      });
      break;
    }
  }
  if(!rows) throw Error("No verified board rows");
  return items.sort((a,b)=>b.published_at.localeCompare(a.published_at)).slice(0,6);
}

// Only labelled fields, never a year borrowed from the title or posted date.
export function readFields(post:Notice,html:string,venues:Venue[]):Notice {
  const body=html.match(/<section class="conArea">([\s\S]*?)<\/section>/i)?.[1]
    ?? html.match(/<div class="bbsV_cont">([\s\S]*?)<div class="bbsV_(?:atchmnfl|prne)/i)?.[1];
  if(body==null || !text(html.slice(0,html.indexOf(body))).includes(post.title)) throw Error("No matching detail");
  const lines=body.split(/<br\s*\/?>|<\/(?:p|li|div|tr)>/i).map(s=>text(s).replace(/^[-•○▶\s]*(?:\d+[.)]\s*)?/,""));
  const out={...post};
  for(const [label,apply] of [[/^(?:신청|모집|접수)\s*(?:일시|기간|마감(?:일시|일)?)\s*[:：]\s*/,true],[/^(?:운영|행사|공연|교육|강의|강연)\s*(?:일시|기간)\s*[:：]\s*/,false]] as const) {
    const matches=lines.filter(l=>label.test(l));
    if(matches.length!==1)continue;
    const raw=matches[0].replace(label,"");
    const days=[...raw.matchAll(/(20\d\d[-./년]\s*\d{1,2}[-./월]\s*\d{1,2}[일.]?)\s*\(([월화수목금토일])\)/g)];
    if(days.some(([,date,dow])=>{
      const day=dateOf(date);
      return !day || "일월화수목금토"[new Date(day+"T00:00:00Z").getUTCDay()]!==dow;
    }))continue;
    const s=raw.replace(/(20\d\d[-./년]\s*\d{1,2}[-./월]\s*\d{1,2}[일.]?)\s*\([월화수목금토일]\)/g,"$1");
    const re=/^(20\d\d[-./년]\s*\d{1,2}[-./월]\s*\d{1,2}[일.]?)(?:\s+([01]?\d|2[0-3]):([0-5]\d))?$/;
    if(apply && matches[0].split(/[:：]/,1)[0].includes("마감")) {
      const match=s.match(re);
      const day=match && dateOf(match[1]);
      if(day) {
        out.deadline=day;
        if(match?.[2])out.deadline_at=day+"T"+match[2].padStart(2,"0")+":"+match[3]+":00+09:00";
      }
      continue;
    }
    const parts=s.split(/\s*[~∼～]\s*/);
    const firstCome=apply && /부터\s*(?:[~∼～]\s*)?선착순(?:\s*마감)?$/.test(s);
    if(firstCome) {
      const match=s.split("부터")[0].match(re);
      const day=match && dateOf(match[1]);
      if(day) {
        out.apply_from=day;
        if(match?.[2])out.apply_at=day+"T"+match[2].padStart(2,"0")+":"+match[3]+":00+09:00";
        out.summary+="\n"+day.replaceAll("-",".")+(match?.[2]?" "+match[2]+":"+match[3]:"")+"부터 선착순으로 접수해요. 남은 자리는 기관에서 확인하세요.";
      }
      continue;
    }
    const from=parts[0].match(re);
    const to=parts[1]?.match(re);
    const start=from && dateOf(from[1]);
    const end=to && dateOf(to[1]);
    if(!start || parts.length>2 || (parts.length===2 && (!end || end<start)))continue;
    if(end===start && from?.[2] && to?.[2] &&
       Number(from[2]+from[3])>Number(to[2]+to[3]))continue;
    if(apply) {
      if(!end) continue;
      out.apply_from=start;out.deadline=end;
      if(from?.[2])out.apply_at=start+"T"+from[2].padStart(2,"0")+":"+from[3]+":00+09:00";
      if(to?.[2])out.deadline_at=end+"T"+to[2].padStart(2,"0")+":"+to[3]+":00+09:00";
    } else if(end || matches[0].includes("일시")) {
      out.start=start;out.end=end??start;
    }
  }
  const locations=lines.filter(l=>/^(?:운영\s*|행사\s*|교육\s*)?장소\s*[:：]/.test(l));
  if(locations.length===1 && out.start) {
    const place=locations[0].replace(/^[^:：]*[:：]/,"").trim().replace(/\s/g,"");
    const candidates=venues.filter(v=>[v.name,v.name.replace(/^오산시\s*/,"")].some(n=>n.replace(/\s/g,"")===place));
    if(candidates.length===1) {
      const {name,lat,lon}=candidates[0];
      if(Number.isFinite(lat)&&Number.isFinite(lon)) Object.assign(out,{place:name,lat,lon});
    }
  }
  return out;
}

export const manualNotices:Notice[]=verified;
export function currentNotices(items:Notice[],today:string) {
  const keys=new Set<string>();
  return items.map(normalizeNotice).filter((row):row is Notice=>{
    if(!row)return false;
    const key=noticeKey(row.url);
    if(!key || keys.has(key))return false;
    keys.add(key);
    return row.published_at<=today && scheduleCurrent(row,today) &&
      (!!row.end || !!row.deadline || row.published_at>=shiftSeoulDate(today,-14));
  });
}
