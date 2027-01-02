// Offline. No videos, images or external players are requested.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(specifier,context,next) {
    if (!context.parentURL?.startsWith(src.href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier,context);
    const url=specifier.startsWith("@/") ? new URL(specifier.slice(2),src) : new URL(specifier,context.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",context);
  },
});


const {channels,parseUploads,reviewedTitle,videoAccess,watchUrl}=await import("../src/lib/live/youtube.ts");
const {selectVideos}=await import("../src/lib/live/place-videos.ts");
const {focusedPost}=await import("../src/lib/map/post-label.ts");
const {GET:listRoute}=await import("../src/app/api/place-videos/route.ts");
const {GET:playerRoute}=await import("../src/app/api/place-videos/players/route.ts");
const list=()=>listRoute(new Request("https://example.invalid/api/place-videos"));
const players=()=>playerRoute(new Request("https://example.invalid/api/place-videos/players"));
const now=new Date("2027-01-01T00:02:00+09:00");
const account=channels.city;
const videoId="a23b56c89_d";
const author=ch=>"<author><name>"+ch.name+"</name><uri>https://www.youtube.com/channel/"+ch.id+"</uri></author>";
const xml=(entries,ch=account)=>'<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">'+author(ch)+entries+"</feed>";
function entry({id=videoId,ch=account,title="오산오색시장의 아침 &amp; 저녁",date="2026-12-31T15:01:00+00:00"}={}) {
  return "<entry><id>yt:video:"+id+"</id><yt:videoId>"+id+"</yt:videoId><yt:channelId>"+ch.id+"</yt:channelId>"+
    author(ch)+"<title>"+title+"</title><published>"+date+"</published><media:description>개인 전화와 장소는 버림</media:description></entry>";
}

test("영상 피드 채널과 영상 ID 검증, 서울 날짜, 설명·추가 링크·중복·미래 게시 제외",()=>{
  const parse=s=>parseUploads(s,"city",now);
  const rows=parse(xml(entry()+entry()));
  assert.deepEqual(rows,[{id:videoId,channel:"city",title:"오산오색시장의 아침 & 저녁",date:"2027-01-01",time:"00:01"}]);
  for(const bad of [xml(entry(),channels.art),xml(entry()).replace(account.name,"다른 이름"),xml(entry()).slice(0,-3)])assert.throws(()=>parse(bad));
  for(const bad of [{id:"abcdefghijk?x"},{id:"../path.mp4"},{ch:channels.art},{date:"2026-12-31T15:03:00Z"},
    {date:"2026-02-30T00:00:00Z"},{date:"2026-12-31"},{title:""},{title:"<script>임의 HTML</script>"},
    {title:"오산시청 010-1234-5678"},{title:"오산시청 https://example.org/"},{title:"오산시청 &#x202e; 외부"}])
    assert.deepEqual(parse(xml(entry(bad))),[]);
  assert.deepEqual(parse(xml(entry().replace("yt:video:"+videoId,"yt:video:other"))),[]);
});

test("공식 영상에서 한 곳만 명시된 시설 연결, 사적 위치·불명확한 대상·기한 없는 행사 보류",()=>{
  function direct(title,date="2026-12-03") {
    return selectVideos([{channel:"city",id:videoId,title,date}],new Map(),[],"2027-01-01");
  }
  assert.equal(direct("오산 오색시장에 가다")[0].video.site,"osaek-market");
  assert.equal(direct("오산시립미술관 소장품 이야기")[0].through,"2027-01-01");
  for(const title of ["오산시청역 이야기","오색시장과 고인돌공원","오산시립미술관 전시 행사","맑음터공원 캠핑장","우리 동네 소식",
    "오색시장 다녀왔어요 #shorts","오색시장 캠페인 참여자 모집","구독하고 오산시청 가자","사전선거 오색시장"])
    assert.deepEqual(direct(title),[],title);
  assert.deepEqual(direct("고인돌공원","2026-12-02"),[]);
  assert.deepEqual(direct("고인돌공원","2027-01-02"),[]);
});

test("장기 소개·기록을 최근 글과 구분하고 시립미술관 전시 종료일을 따른다",()=>{
  const lib={name:"오산시 소리울도서관",lat:37.1,lon:127.04,address:"도서관 주소"};
  const ids=["T1e8fB3jU3E","JqrcJ64m1_I","WCA6EgL9xPs","vptda58wjdU","_faMrkY1IPY","BO0531HXx-M"];
  const titles=new Map(ids.map(id=>[id,"공식 제목"]));
  const select=day=>selectVideos([],titles,[lib],day);
  const rows=select("2027-01-01");
  assert.equal(rows.length,ids.length);
  const park=rows.find(p=>p.video.id===ids[1]);
  assert.equal(park.video.site,"malgeumteo-park");
  assert.equal(park.video.alsoAt,"ecorium");
  assert.equal(park.url,watchUrl(ids[1]));
  assert.equal(park.through,undefined);
  const library=rows.find(p=>p.video.id===ids[2]);
  assert.deepEqual([library.lat,library.lon,library.video.libraryAddress],[lib.lat,lib.lon,lib.address]);
  assert.equal(rows.find(p=>p.video.id===ids[3]).through,"2027-02-28");
  assert.equal(rows.find(p=>p.video.id===ids[4]).video.category,"archive");
  assert.equal(select("2027-02-28").length,5);
  assert.equal(select("2027-03-01").length,4);
  titles.set(ids[0],null);
  assert.equal(select("2027-01-01").some(p=>p.video.id===ids[0]),false);
  assert.deepEqual(selectVideos([],new Map(),[lib],"2027-01-01"),[]);
});

test("가까운 영상이 취소 공지를 밀어내지 않는다",()=>{
  const post={id:"b",name:"현장",title:"취소",lat:0,lon:72,date:"2027-01-01"};
  const video={...post,id:"v",date:"2026-01-01",lon:2,video:{id:videoId}};
  const focus=rows=>focusedPost(rows,{x:0,z:0},500,(x,z)=>({x,z}),"2027-01-01");
  assert.equal(focus([post,video]),post);
  assert.equal(focus([video,post]),post);
  assert.equal(focus([video,{...post,lon:130}]),video);
  assert.equal(focus([video,{...video,lon:2,date:"2026-10-31",id:"new"}]).id,"new");
});

const valid={
  id:videoId,snippet:{channelId:account.id,liveBroadcastContent:"none"},
  status:{embeddable:true,privacyStatus:"public",madeForKids:false,uploadStatus:"processed"},
};
test("퍼가기 가능·공개·아동용 아님을 모두 검사하고 연령·지역·생방송을 확인한다",()=>{
  assert.equal(videoAccess(valid,"city"),"play");
  for(const override of [{madeForKids:true},{madeForKids:undefined},{embeddable:false},{uploadStatus:"failed"},{privacyStatus:"unlisted"}])
    assert.notEqual(videoAccess({...valid,status:{...valid.status,...override}},"city"),"play");
  assert.equal(videoAccess(undefined,"city"),"remove");
  assert.equal(videoAccess(valid,"art"),"remove");
  assert.equal(videoAccess({...valid,snippet:{...valid.snippet,liveBroadcastContent:"live"}},"city"),"link");
  for(const contentDetails of [{regionRestriction:{blocked:["KR"]}},{regionRestriction:{allowed:[]}},{contentRating:{ytRating:"ytAgeRestricted"}}])
    assert.equal(videoAccess({...valid,contentDetails},"city"),"link");
});

test("oEmbed 게시자 대조, 비공개·삭제는 숨기고 응답 HTML 미사용",async t=>{
  const metadata={title:"자료 영상",author_name:account.name,author_url:"https://www.youtube.com/@"+account.handle,html:"<iframe src='https://example.org'>"};
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  for(const status of [401,404,410]){
    response=new Response(null,{status});
    assert.equal(await reviewedTitle("removed0"+status,"city"),null);
  }
  response=Response.json(metadata);
  assert.equal(await reviewedTitle("different01","art"),null);
  response=Response.json(metadata);
  assert.equal(await reviewedTitle("goodtitle01","city"),metadata.title);
  response=new Response(null,{status:503});
  await assert.rejects(reviewedTitle("outaged0001","city"));
});

test("위치나 키가 없는 공용 목록, 동시 요청 병합, 명시적 재생 선택 후에만 묶음 상태 조회",async t=>{
  const at=Date.parse("2027-01-02T12:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:at});
  const key=process.env.YOUTUBE_DATA_API_KEY;
  t.after(()=>{if(key==null)delete process.env.YOUTUBE_DATA_API_KEY;else process.env.YOUTUBE_DATA_API_KEY=key});
  delete process.env.YOUTUBE_DATA_API_KEY;
  assert.deepEqual(await (await players()).json(),{ids:[]});
  process.env.YOUTUBE_DATA_API_KEY="test-only-key";
  const calls=[];
  const current=new Date(Date.now()-86400000).toISOString().replace(/\.\d{3}/,"");
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const u=new URL(url);
    calls.push(u);
    assert.ok(!url.includes("test-only-key"));
    if(u.pathname==="/feeds/videos.xml") {
      const ch=Object.values(channels).find(c=>c.id===u.searchParams.get("channel_id"));
      assert.ok(ch);
      return new Response(xml(entry({date:current,ch,title:ch===account?"오색시장 이야기":"도시 소식",id:ch===account?videoId:ch.id.slice(-11)}),ch));
    }
    if(u.pathname==="/oembed")return new Response(null,{status:404});
    assert.equal(u.pathname,"/youtube/v3/videos");
    assert.equal(init.headers["X-Goog-Api-Key"],"test-only-key");
    assert.equal(u.searchParams.get("id"),videoId);
    return Response.json({items:[valid]});
  });
  const responses=await Promise.all([list(),list()]);
  assert.equal(calls.filter(u=>u.pathname.includes("/feeds/")).length,3);
  assert.ok(!calls.some(u=>u.hostname.includes("googleapis")));
  const data=await responses[0].json();
  assert.equal(data.partial,false);
  assert.deepEqual(data.videos.map(v=>v.video.id),[videoId]);
  assert.equal(data.videos[0].video.checkPlayer,true);
  assert.equal(JSON.stringify(data).includes("test-only-key"),false);
  assert.match(responses[0].headers.get("cache-control"),/s-maxage=1800/);
  assert.equal(data.validUntil,at+1800_000);
  t.mock.timers.tick(1798_900);
  const late=await list();
  assert.match(late.headers.get("cache-control"),/max-age=1, s-maxage=1,/);
  assert.equal((await late.json()).validUntil,data.validUntil);
  assert.equal(calls.filter(u=>u.pathname.includes("/feeds/")).length,3);
  assert.deepEqual(await (await players()).json(),{ids:[videoId]});
  assert.deepEqual(await (await players()).json(),{ids:[videoId]});
  assert.equal(calls.filter(u=>u.hostname.includes("googleapis")).length,1);
});
