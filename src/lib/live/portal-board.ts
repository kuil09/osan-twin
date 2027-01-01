import { handbook, writtenDecisions } from "../municipal-minutes";
import { checkedDay, DAY_MS, seoulDay } from "../service-day";

// The publication boards do not expose a verified listing API. The public
// endpoint serves the same reviewed editions as the guide. No HTML retrieval,
// old parser cache, attachments or client-supplied links are used here.
const boards = {
  manual: {menu:"0112010000", board:"341", days:550, docs:[handbook]},
  minutes: {menu:"0201060000", board:"169", days:365, docs:writtenDecisions},
} as const;
export type PortalKind = keyof typeof boards;
export type PortalRow = {url:string; title:string; date:string; department:string};
export type PortalList = {items:PortalRow[]; fetchedAt:string|null; reviewedAt:string; stale:boolean};

export function portalList(kind:PortalKind,now=new Date()):PortalList|null {
  if (!Object.hasOwn(boards,kind)) return null;
  const {board,menu,days,docs}=boards[kind];
  const today=seoulDay(now).date;
  const rows=docs.filter(({url,posted,checked})=>{
    const u=URL.parse(url);
    return u && u.origin==="https://www.osan.go.kr" && u.pathname==="/portal/bbs/view.do" &&
      !u.username && !u.password && !u.hash && u.searchParams.size===3 &&
      u.searchParams.get("ptIdx")===board && u.searchParams.get("mId")===menu &&
      /^\d+$/.test(u.searchParams.get("bIdx")??"") && checkedDay(posted) && checkedDay(checked) &&
      posted<=checked && checked<=today && Date.parse(today)-Date.parse(posted)<days*DAY_MS;
  });
  if (!rows.length) return null;
  const items=rows.map(({url,title,posted,department})=>({url,title,date:posted,department}))
    .sort((a,b)=>b.date.localeCompare(a.date));
  return {items,fetchedAt:null,reviewedAt:rows.map(d=>d.checked).sort()[0],stale:true};
}
