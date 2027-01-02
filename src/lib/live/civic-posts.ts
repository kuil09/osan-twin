import { publisherTtl } from "./publisher-cache";
import { assertEntries, readFeedXml } from "./feed-xml";
import { blogQuote, blogSummary } from "./civic-reading";
import { field } from "./feed-field";
import { duringTerm, type Entry } from "../civic-feed";
import { sites } from "../map/sites";
import { civicPlaces } from "../map/civic-places";
import { facilities } from "../map/municipal";
import { DAY_MS, seoulDay } from "../service-day";
import { cached } from "./cache";
import leaders from "./civic-leaders.json";

type Post = Entry & { mentions?: string[] };
const feeds = {
  "오산시장": {
    id:"yooa0618", name:"오산시장 조용호", source:"조용호 시장 블로그",
    categories:["오산 소식","조용호의 현장노트","열린 뉴스"],
  },
  "국회의원": {
    id:"chajiho5301", name:"경기도 오산시 국회의원 차지호", source:"차지호 의원 블로그",
    categories:["국회 활동","오산 활동"],
  },
  // https://m.blog.naver.com/osan_si displays Naver's official account mark.
  "오산시청": {
    id:"osan_si", name:"오산시 블로그", source:"오산시 공식 블로그",
    categories:["오산소식","보도자료","시민e기자"],
  },
};
type Role = keyof typeof feeds;

// Only a catalogue name can leave the parser. A mention is not proof of
// an event's location or date. Do not infer an address from a byline.
const names = new Map<string,string>();
for (const name of [
  ...sites.filter(site=>!["mart","grocery","vet"].includes(site.model)).map(site=>site.name),
  ...facilities.map(f=>f.name),
  ...civicPlaces.map(([,name])=>name),
  ...civicPlaces.filter(([kind])=>kind==="community_center").map(([,name])=>name.split(" ")[0]),
]) {
  names.set(name.replace(/\s/g,""),name);
  if (/^오산시 .*도서관$/.test(name)) names.set(name.slice(4),name);
}
names.set("독산성","독산성과 세마대지");
names.set("오색시장","오산오색시장");
const vocabulary = [...names.keys()].sort((a,b)=>b.length-a.length)
  .map(name=>Array.from(name,c=>c.replace(/[.*+?^$()|[\]\\]/g,"\\$&")).join("\\s*"));
const places = new RegExp("(?<![가-힣])(?:"+vocabulary.join("|")+")(?=(?:에서|으로|까지|부터|에는|과|와|에|로|을|를|이|가|은|는|의|도|앞)?(?![가-힣]))","gu");

function mentions(text:string) {
  const found = new Set<string>();
  for (const match of text.matchAll(places)) {
    const name=names.get(match[0].replace(/\s/g,""));
    if (name) found.add(name);
    if (found.size===5) break;
  }
  return [...found];
}

// A passing reference in a roundup, signature or city-wide budget does not
// place the story at that building. In a route announcement, named stations
// can be actual endpoints even when only the body lists them.
function mapMentions(title:string,tags:string,description:string) {
  if (/예산안|현장노트|주간\s*소식|한눈에\s*보는/.test(title)) return [];
  const anchors=mentions(title+" "+tags);
  if (/버스|셔틀|운행\s*노선/.test(title) && /노선|경유|승차|정차/.test(description)) {
    const compact=description.replace(/\s/g,"");
    for(const station of mentions(description)) {
      if (!station.endsWith("역") || anchors.includes(station) || anchors.length>=5) continue;
      if (["에서","으로","→","정류장","출발","도착","승차"].some(w=>compact.includes(station+w))) anchors.push(station);
    }
  }
  return anchors;
}

const tracking="(?:\\?fromRss=true&trackingCode=rss)?";
const excluded=/후원|선거|공천|출마|지지선언|당원|정치자금|입당|탈당|후보자|선대위|개인(?:일상|소식|적인|일기|여행|사진|일정|모임)|사생활|가족여행|일상기록|사적모임|정당행사|정치후원금/;
const unsafe=/https?:|www\.|[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|<\/?[a-z][^>]*>|0(?:1[016789])[- .]?\d{3,4}[- .]?\d{4}|[\w.+-]+@[\w.-]+\.\w+/i;

function published(raw:string) {
  // Naver emits Korean RFC 822 timestamps. Reject malformed calendar days
  // that Date.parse would otherwise roll into the following month.
  if (!/^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d \+0900$/.test(raw)) return;
  const stamp=Date.parse(raw);
  if (!Number.isFinite(stamp)) return;
  const local=new Date(stamp+9*3600000);
  if (local.toUTCString().replace("GMT","+0900")!==raw.replace(/, (\d) /,", 0$1 ")) return;
  return {stamp,date:local.toISOString().slice(0,10),time:local.toISOString().slice(11,16)};
}

export function parseCivicPosts(xml:string,role:Role,now:Date):Post[] {
  const {id,name,source,categories}=feeds[role];
  if (xml.length>1_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || !/^(?:<\?xml[^>]*>\s*)?<rss(?:\s[^>]*)?>/.test(xml.trimStart())) throw new Error("Invalid civic RSS");
  // Keep text that resembles XML inside a CDATA block out of the tag parser.
  const channel=xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,(_,s:string)=>
    s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"))
    .match(/<channel>([\s\S]*?)<\/channel>\s*<\/rss>\s*$/)?.[1];
  const header=channel?.split(/<image>|<item>/,1)[0];
  const base="https://blog\\.naver\\.com/"+id;
  if (!channel || !header || field(header,"title")!==name ||
      !new RegExp("^"+base+tracking+"$").test(field(header,"link"))) throw new Error("Unexpected civic RSS channel");
  assertEntries(channel,"item");
  const today=seoulDay(now).date;
  // The MP's blog is less frequent than the daily city and mayor feeds.
  // The older posts are dated and confined to the individual's reading view.
  const days=role==="국회의원" ? 180 : 30;
  const cutoff=seoulDay(new Date(now.getTime()-(days-1)*DAY_MS)).date;
  const link=new RegExp("^("+base+"/[1-9]\\d{0,14})"+tracking+"$");
  const result=new Map<string,Post>();
  for (const [,item] of channel.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const post=published(field(item,"pubDate"));
    if (!post || post.stamp>now.getTime() || post.date<cutoff ||
        (role!=="오산시청" && (!duringTerm(role,post.date) || !duringTerm(role,today)))) continue;
    const url=link.exec(field(item,"link"))?.[1];
    if (!url || result.has(url) || field(item,"guid")!==url || field(item,"author")!==id ||
        !categories.includes(field(item,"category"))) continue;
    const title=field(item,"title").replace(/\s*[<〈]시민(?:e)?기자(?:단)?\s+[^>〉]+[>〉]$/,"").trim();
    if (!title || title.length>180 || unsafe.test(title) || /^\[?(?:사적|개인|일상)(?:[\s\]:]|$)/.test(title)) continue;
    const description=field(item,"description").replace(/<[^>]*>/g," ");
    const tags=field(item,"tag");
    const text=[title,tags,description].join(" ");
    if (excluded.test(text.replace(/\s/g,""))) continue;
    const found=role==="국회의원" ? [] : mapMentions(title,tags,description);
    const quote=blogQuote(url,description);
    result.set(url,{role,title,url,date:post.date,time:post.time,source,stage:"블로그 게시",summary:blogSummary(url,post.date),
      ...(quote ? {quote} : {}),
      ...(found.length ? {mentions:found} : {})});
  }
  return [...result.values()].sort((a,b)=>b.date.localeCompare(a.date) || b.time!.localeCompare(a.time!));
}

async function recent(role:Role,now:Date):Promise<Post[]> {
  const url="https://rss.blog.naver.com/"+feeds[role].id+".xml";
  if (role!=="오산시청" && !leaders.some(person=>person.role===role && person.channels.some(c=>c.feed===url)))
    throw new Error("Unverified member feed");
  const response=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(3000)});
  return parseCivicPosts(await readFeedXml(response),role,now);
}

export async function recentMayorPosts(now=new Date()) { return recent("오산시장",now); }
export async function recentCityPosts(now=new Date()) { return recent("오산시청",now); }

// Both public endpoints reuse a source response even on concurrent cold starts
// inside the same process. A failed fetch must not replace a valid empty feed.
export const mayorFeed=()=>cached("civic:blog:mayor",publisherTtl,()=>recentMayorPosts());
export const mpBlogFeed=()=>cached("civic:blog:mp",publisherTtl,()=>recent("국회의원",new Date()));
export const cityFeed=()=>cached("civic:blog:city",publisherTtl,()=>recentCityPosts());
