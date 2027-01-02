import { providerKey } from "./provider-request";
import { sites } from "../map/sites";
import type { PlaceVideo } from "../map/post-label";
import { DAY_MS, seoulDay } from "../service-day";
import { municipalCalendar } from "../municipal-calendar";
import { cached, cachedAt, peekCache } from "./cache";
import { publisherExpiry } from "./publisher-cache";
import { mapLibraries } from "./map-libraries";
import { channels, channelUploads, checkVideos, reviewedTitle, videoAccess, watchUrl, type Channel, type Upload } from "./youtube";

type Selection = Omit<Upload,"title"> & {
  venue:string; alsoAt?:string; caption:string; category?:PlaceVideo["video"]["category"];
  event?:string;
};

// Independently reviewed links (2027-01-01). Captions are our own map
// labels. Fetch current titles from the publisher, never copy a description.
const selection:Selection[]=[
  {id:"T1e8fB3jU3E",channel:"culture",date:"2026-01-02",venue:"osaek-market",caption:"오색시장 골목 둘러보기"},
  {id:"JqrcJ64m1_I",channel:"culture",date:"2025-12-25",venue:"malgeumteo-park",alsoAt:"ecorium",caption:"맑음터공원과 에코리움 산책"},
  {id:"WCA6EgL9xPs",channel:"culture",date:"2025-12-19",venue:"오산시 소리울도서관",caption:"책과 악기가 만나는 도서관"},
  {id:"h5XguDws-LA",channel:"culture",date:"2025-12-17",venue:"osan-miniature-village",caption:"작은 모형 속 도시 여행"},
  {id:"rKOrbGjhzZc",channel:"city",date:"2024-10-29",venue:"mulhyanggi-arboretum",caption:"하늘에서 본 수목원의 가을"},
  {id:"c7jpq-dqPcI",channel:"city",date:"2021-10-18",venue:"osan-art-museum",caption:"2분 만에 둘러보는 미술관"},
  {id:"qBBD4dQfYPM",channel:"city",date:"2019-08-29",venue:"goindol-park",caption:"금암동에서 고인돌 찾기"},
  {id:"jtnyiI3jrwY",channel:"city",date:"2018-12-06",venue:"gwollisa",caption:"궐리사에 담긴 공자 이야기"},
  {id:"BO0531HXx-M",channel:"city",date:"2026-12-24",venue:"osan-city-hall",category:"report",caption:"시청에서 받는 건축민원 무료 상담"},
  {id:"SENSHMtFSd0",channel:"city",date:"2026-12-17",venue:"un-memorial",category:"report",caption:"경기역사로드 체험처로 선정된 기념관"},
  {id:"vptda58wjdU",channel:"art",date:"2026-12-01",venue:"osan-art-museum",category:"report",event:"art-5926",caption:"인상주의 거장들의 작품을 만나는 전시"},
  {id:"vPPoZu5nEOY",channel:"city",date:"2021-04-26",venue:"오산시 중앙도서관",category:"archive",caption:"중앙도서관의 한국도서관상 수상"},
  {id:"_faMrkY1IPY",channel:"city",date:"2020-10-22",venue:"doksanseong",category:"archive",caption:"독산성에서 열린 첫 문화재 야행"},
  {id:"LbpBxTGTzoc",channel:"city",date:"2020-07-09",venue:"jukmiryeong-peace-park",category:"archive",caption:"죽미령평화공원이 문을 연 날"},
  {id:"wWhXrC4Zv_4",channel:"city",date:"2014-04-13",venue:"오산시 꿈두레도서관",category:"archive",caption:"개관 당시의 꿈두레도서관"},
];

type Location = {name:string; address?:string; lat?:number|null; lon?:number|null; id?:string};
function venues(libraries:Location[]){
  const places=new Map<string,Location>();
  for(const p of sites) {
    if(!["grocery","mart","vet","station","post"].includes(p.model))places.set(p.id,p);
  }
  for(const p of libraries)places.set(p.name,{name:p.name,address:p.address,lat:p.lat,lon:p.lon});
  return places;
}

// Uploads do not assert coordinates. Only a unique named public venue in
// the title qualifies. Reject directions, compound names and promotions
// whose deadlines/corrections are unknown. Keep event dates in the calendar.
function matchTitles(places:Map<string,Location>) {
  const patterns=[...places].map(([id,place])=>{
    const name=place.name.replace(/^오산시 (?=.+도서관$)/,"").replace(/^오산(?=오색시장|미니어처빌리지)/,"");
    const pattern=[...name.replace(/\s/g,"")].map(char=>char.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,"\\$&")).join("\\s*");
    const exact=new RegExp("(?<![가-힣])(?:오산\\s*)?"+pattern+
      "(?=(?:에서는|에서|으로|에는|에서의|부터|까지|과|와|에|은|는|의|을|를|이|가|도)?(?![가-힣]))","u");
    return {id,exact};
  });
  return (title:string)=>{
    if(/취소|중단|연기|모집|신청|예약|행사|이벤트|기간|축제|마켓|개최|마감|개막|공연|휴관|통제|후원|구독|공천|선거|투표|당선|지지호소|광고|협찬|#shorts|주차장|정류장|오시는\s*길/i.test(title))return;
    const matches=patterns.filter(({exact})=>exact.test(title));
    if(matches.length===1)return matches[0].id;
  };
}
const expires=(date:string)=>new Date(Date.parse(date)+29*DAY_MS).toISOString().slice(0,10);

export function selectVideos(uploads:Upload[], titles:Map<string,string|null>, libraries:Location[], today:string) {
  const places=venues(libraries);
  const items:PlaceVideo[]=[];
  const namedVenue=matchTitles(places);
  const used=new Set(selection.map(row=>row.id));
  const calendar=municipalCalendar(today);
  function add(row:Upload, venue:string, review?:Selection) {
    const location=places.get(venue);
    if(!location || location.lat==null || location.lon==null || row.date>today)return;
    const category=review ? review.category ?? "guide" : "report";
    const through=review?.event ? calendar.find(e=>e.id===review.event && e.place===location.name)?.end :
      category==="report" ? expires(row.date) : undefined;
    if(category==="report" && (!through || through<today))return;
    items.push({
      id:"youtube-"+row.id, title:row.title, source:channels[row.channel].name,
      url:watchUrl(row.id),date:row.date,time:row.time,through:through??undefined,
      lat:location.lat,lon:location.lon,name:location.name,
      video:{id:row.id,category,caption:review?.caption,site:location.id,alsoAt:review?.alsoAt,
        libraryAddress:location.id ? undefined : location.address,checkPlayer:Boolean(providerKey(process.env.YOUTUBE_DATA_API_KEY))},
    });
  }
  for(const review of selection) {
    const upload=uploads.find(item=>item.id===review.id && item.channel===review.channel);
    if(upload)add(upload,review.venue,review);
    else {
      const title=titles.get(review.id);
      if(title)add({...review,title},review.venue,review);
    }
  }
  for(const row of uploads) {
    if(used.has(row.id) || row.date>today || expires(row.date)<today)continue;
    const venue=namedVenue(row.title);
    if(!venue)continue;
    used.add(row.id);
    add(row,venue);
  }
  return items.sort((a,b)=>(b.date+(b.time??"")).localeCompare(a.date+(a.time??"")));
}

async function loadPlaceVideos() {
  const today=seoulDay(new Date()).date;
  let partial=false;
  const failed=()=>{partial=true;return []};
  const entries=Object.keys(channels) as Channel[];
  const [libraries,...feeds]=await Promise.all([
    mapLibraries().catch(failed),...entries.map(channel=>channelUploads(channel).catch(()=>{partial=true;return null})),
  ] as const);
  const sources=entries.flatMap((name,i)=>feeds[i]?["place-videos:feed:"+name]:[]);
  const uploads=feeds.flatMap(rows=>rows??[]);
  const titles=new Map<string,string|null>();
  // Releases eventually roll out of Atom. Show only titles that are
  // currently public and still attributed to the reviewed account.
  await Promise.all(selection.map(async row=>{
    if(uploads.some(u=>u.id===row.id) || (row.category==="report" && !row.event && expires(row.date)<today))return;
    try {titles.set(row.id,await reviewedTitle(row.id,row.channel))}
    catch {partial=true}
  }));
  const reviewed=selection.flatMap(row=>titles.get(row.id) ?
    [(cachedAt("place-videos:title:"+row.channel+":"+row.id)??Date.now())+DAY_MS]:[]);
  const validUntil=Math.min(publisherExpiry(sources,partial?5*60_000:undefined),...reviewed);
  return {videos:selectVideos(uploads,titles,libraries,today),partial,validUntil};
}

export function placeVideos() {
  const prior=peekCache<{validUntil:number}>("place-videos");
  return cached("place-videos",prior && prior.validUntil<=Date.now()?0:5*60_000,loadPlaceVideos);
}

// Status checks happen only after the viewer has opted in. Check a single
// shared list rather than transmitting the user's selected video or place.
export async function eligiblePlayers(key:string) {
  const {videos}=await placeVideos();
  const rows=videos.slice(0,50);
  if(!rows.length)return [];
  const checks=await checkVideos(rows.map(item=>item.video.id),key);
  return rows.flatMap(({source,video})=>{
    const channel=(Object.keys(channels) as Channel[]).find(k=>channels[k].name===source);
    return channel && videoAccess(checks.get(video.id),channel)==="play" ? [video.id] : [];
  });
}
