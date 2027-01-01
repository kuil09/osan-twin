import { applicationTiming, lastCourseMonth, eventSessions, onMilestone, validMilestones, waitlistFor,
  type ApplicationDates, type DatedNotice } from "./life-timing";
import { DAY_MS, seoulDay } from "./service-day";

type Article = DatedNotice & ApplicationDates & {
  id:string; kind:string; title:string; start?:string|null; end?:string|null;
  published_at?:string; highlights?:{day:string;label:string}[];
};

// A tab can cross midnight or a cutoff before the next successful poll.
// Keep subsequent confirmed actions, not the expired term they came from.
export function currentEvents<T extends Article>(rows:T[],now:Date):T[] {
  const today=seoulDay(now).date;
  const cutoff=new Date(Date.parse(today)-14*DAY_MS).toISOString().slice(0,10);
  return rows.flatMap(row=>{
    if(row.kind!=="event")return [row];
    if(row.published_at && row.published_at>today)return [];
    if((row.end || row.start || today)<today && lastCourseMonth(row)<today.slice(0,7)){
      const next=validMilestones(row).find(point=>point.day>=today);
      return next ? [onMilestone(row,next)] : [];
    }
    if(!row.start && !row.end && row.deadline && applicationTiming(row,now).expired)return [];
    // The bulletin expiry applies to undated notices regardless of ID.
    // Dated closures and booking days can outlive the publication window.
    if(!row.start && !row.end && !row.deadline && !row.apply_from && !row.highlights?.length && !row.milestones?.length &&
        row.published_at && row.published_at<cutoff)return [];
    if(!row.highlights?.length && !row.milestones?.length)return [row];
    const highlights=row.highlights?.filter(point=>point.day>=today);
    const milestones=validMilestones(row).filter(point=>point.day>=today);
    if(!row.start && !row.end && !row.deadline && !highlights?.length && !milestones.length)return [];
    return [{...row,highlights,milestones}];
  });
}

// History describes which article (and which occurrence) was opened.
// Its saved text is a fallback only until a successful feed is available.
export function currentArticle<T extends Article>(selected:T|null,events:T[]|undefined,now:Date):T|null {
  if(!selected || selected.kind!=="event")return selected;
  const record=events===undefined ? currentEvents([selected],now)[0] : events.find(row=>row.id===selected.id);
  if(!record)return null;
  const today=seoulDay(now).date;
  if(selected.event_label){
    if(!selected.start || selected.start<today)return null;
    if(record.event_label && record.start===selected.start)return record;
    const point=validMilestones(record).find(m=>m.day===selected.start && m.label===selected.event_label);
    return point ? onMilestone(record,point) : null;
  }
  if(selected.highlight_day){
    const day=selected.highlight_day;
    if(day<today || (record.start && day<record.start) || (record.end && day>record.end) ||
        !record.highlights?.some(point=>point.day===day))return null;
    return {...record,highlight_day:day};
  }
  if(selected.session_day){
    if(selected.session_day<today || !eventSessions(record,selected.session_day).length)return null;
    return {...record,session_day:selected.session_day};
  }
  if(selected.waiting)return record.waiting ? record : waitlistFor(record) ?? null;
  return record;
}

type Venue<T> = {name:string;lat:number;lon:number;venue:boolean;items:T[]};
export function currentVenue<T extends Article>(selected:(Venue<T>&{markerId:string})|null,
  groups:Map<string,Venue<T>>,loaded:boolean,now:Date):Venue<T>|null {
  if(!selected)return null;
  // A branch may acquire its official name after its directory finishes
  // loading. Keep an already opened notice attached through the ID change.
  const latest=groups.get(selected.markerId) ?? [...groups.values()].find(g=>
    (g.name===selected.name && g.lat===selected.lat && g.lon===selected.lon) ||
    (selected.name.endsWith("도서관") && g.name.endsWith("도서관") &&
      selected.items.some(prev=>g.items.some(next=>next.id===prev.id))));
  return latest ?? {...selected,items:loaded ? [] : currentEvents(selected.items,now)};
}
