// node --experimental-strip-types --test scripts/check-exposure.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// Run the real server loaders with Next's aliases, but without database/network refresh jobs.
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(new URL("../src/", import.meta.url).href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier, context);
    if (specifier === "@/lib/live/local-refresh") {
      return { url: "data:text/javascript,export function refreshedNotices(){return []}", shortCircuit: true };
    }
    const url = specifier.startsWith("@/")
      ? new URL("../src/" + specifier.slice(2), import.meta.url)
      : new URL(specifier, context.parentURL);
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});

const { readDataJson } = await import("../src/lib/data.ts");
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { nearbyAround } = await import("../src/lib/nearby.ts");
const { getOpenPlaces } = await import("../src/lib/live/places.ts");
const catalog = await import("../src/app/api/osan-catalog/route.ts");

const { readMapDataText } = await import("../src/lib/map/map-data.ts");
const { isDining } = await import("../src/lib/public-exposure.ts");

test("자료실이 열리거나 쉬는 날 모두 지도와 주변 API에 지점 대표전화를 보존한다",async t=>{
  for (const key of ["DATA_PROXY_BASE","DATA_GO_KR_KEY","GBIS_API_KEY"]) delete process.env[key];
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-31T12:00:00+09:00")});
  const {default:branches}=await import("../src/lib/map/municipal-libraries.json",{with:{type:"json"}});
  for (const open of [true,false]) {
    const live=await getOpenPlaces();
    const entries=[...live.libraries,...live.others].filter(r=>r.kind==="library");
    assert.equal(entries.length,7);
    assert.equal(new Set(entries.map(r=>r.name)).size,7);
    for(const item of entries){
      assert.equal(item.open,open);
      const branch=branches.find(r=>r.name===item.name);
      const expected=branch.phone;
      assert.equal(item.checked_at,branch.checkedAt);
      assert.ok(item.source);
      assert.match(expected,/^031-8036-\d{4}$/);
      assert.equal(item.tel,expected);
      const nearby=await nearbyAround(item.lat,item.lon,80);
      const listing=nearby.places.find(x=>x.id===item.id);
      assert.equal(listing?.tel,expected);
      assert.equal(listing.checked_at,branch.checkedAt);
      assert.equal(listing.source,item.source);
    }
    t.mock.timers.tick(86400000);
  }
});

test("병원·약국 원본 수집일을 다시 조회한 시각이나 홈 목록 생성 시각으로 바꾸지 않는다",async t=>{
  for (const key of ["DATA_PROXY_BASE","DATA_GO_KR_KEY","GBIS_API_KEY"]) delete process.env[key];
  const {homeHealth}=await import("../src/lib/home-health.ts");
  const {hoursBasis}=await import("../src/lib/live/hours.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-31T12:00:00+09:00")});
  const first=await getOpenPlaces();
  t.mock.timers.tick(86400000);
  const second=await getOpenPlaces();
  assert.notEqual(first.generated_at,second.generated_at);
  for(const [kind,field] of [["pharmacy","pharmacies"],["clinic","clinics"]]){
    const file=await readDataJson(field+".json");
    for(const response of [first,second]){
      const items=[...response[field],...response.others.filter(p=>p.kind===kind)];
      assert.equal(items.length,file.items.length);
      assert.ok(items.every(p=>p.checked_at===file.collected_at && p.source.includes("국립중앙의료원")));
      const near=homeHealth(items[0],{generated_at:response.generated_at,items},[]);
      assert.ok(near.length>0);
      assert.ok(near.every(p=>p.checked_at===file.collected_at && p.source===items[0].source));
    }
  }
  assert.equal(hoursBasis("2026-12-31T15:00:00.000Z"),"운영시간 기준 2027.01.01");
  assert.equal(hoursBasis("2026-12-31T13:58:24+09:00"),"운영시간 기준 2026.12.31");
  assert.equal(hoursBasis("2026-12-31"),"운영시간 기준 2026.12.31");
  for (const value of [undefined,"","invalid","2026-12-31T15:00:00"]) assert.equal(hoursBasis(value),"");
});

test("음식점은 원본 상가와 통계에 유지하고 지도 상가·건물 전용 표기에서만 뺀다",async()=>{
  const all=await readDataJson("stores.json");
  const map=JSON.parse(await readMapDataText("stores.json"));
  assert.ok(all.rows.filter(([,type])=>type==="음식").length>3000);
  assert.deepEqual(map.rows,all.rows.filter(([,type])=>type!=="음식"));
  assert.equal(map.count,map.rows.length);
  const city=await readDataJson("city_stats.json");
  assert.ok(city.commercial_stores_2026_09.by_major_category["음식"]>0);
  const base=JSON.parse(await readMapDataText("buildings.geojson"));
  const raw=await readDataJson("buildings.geojson");
  assert.equal(base.features.length,raw.features.length);
  assert.ok(raw.features.some(f=>/제일식당|버거킹|카페봄|갈비/.test(f.properties.n)));
  assert.ok(!base.features.some(f=>/제일식당|버거킹|카페봄|갈비/.test(f.properties.n)));
});

test("착한가격업소·놀이터·영업시간·개폐업은 유지하고 맵에만 업종 필터를 적용한다",async()=>{
  const {items}=await catalog.GET().json();
  const price=items.find(x=>x.id==="3082153");
  assert.ok(price.rows.some(([name])=>name.includes("정옥숯불갈비")));
  const play=items.find(x=>x.id==="15128240");
  assert.ok(play.rows.some(([,text])=>text.includes("식품접객")));
  const geo=JSON.parse(await readMapDataText("facilities.geojson"));
  assert.ok(geo.features.some(f=>f.properties.n==="파티놀터"));
  assert.ok(!geo.features.some(f=>f.properties.n==="푸주옥(오산점)"));
  const local=await loadNeighborhood("2026-12-31");
  assert.ok(local.businesses.some(isDining));
  assert.ok(local.businesses.some(i=>!isDining(i)));
  const around=await nearbyAround(37.15,127.07,15000);
  assert.ok(!around.life_places.some(p=>/^pl-00[1-5]$/.test(p.id)));
  assert.ok(around.life_places.some(p=>p.name==="조아미용실"&&!isDining(p)));
  assert.ok(around.life_places.some(p=>p.name==="정옥숯불갈비"&&isDining(p)));
  for(const key of ["DATA_PROXY_BASE","DATA_GO_KR_KEY","GBIS_API_KEY"]) delete process.env[key];
  const live=await getOpenPlaces();
  assert.ok([...live.restaurants,...live.others].some(p=>p.kind==="restaurant"&&isDining(p)&&p.hours));
});

const section=await import("../src/app/api/osan-catalog/[category]/route.ts");
const { sellerDistrict,addressGroup,sellerAddress }=await import("../src/lib/catalog-sections.ts");
test("생활정보는 자료가 있는 9개 분야만 제공하고 분야 하나씩 내려준다",async()=>{
  const params=section.generateStaticParams();
  assert.equal(new Set(params.map(p=>p.category)).size,9);
  const get=category=>section.GET(new Request("http://localhost"),{params:Promise.resolve({category})});
  for(const category of ["stats","__proto__","", "all"]) assert.equal((await get(category)).status,404);
  for(const {category} of params) {
    const response=await get(category);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.id,category);
    assert.ok(data.name && data.updated && data.rows.length>0);
    assert.ok(data.rows.every(row=>row[0] && row[1]));
    if(category!=="bag-stores")continue;
    assert.equal(data.rows.length,462);
    assert.ok(Buffer.byteLength(JSON.stringify(data))<65_536);
    const grouped=data.rows.map(row=>row[3]);
    assert.equal(new Set(grouped).size,6);
    for(const name of ["신장1동","신장2동","대원1동","대원2동","세마동","초평동","남촌동","중앙동"])
      assert.ok(grouped.includes(sellerDistrict(name)));
    const linked=data.rows.filter(row=>row[5]||row[6]);
    assert.equal(linked.length,171);
    assert.equal(new Set(linked.map(row=>row.slice(5).join(","))).size,169);
    assert.ok(linked.every(row=>Number(row[5])>37 && Number(row[5])<37.3 && Number(row[6])>126.95 && Number(row[6])<127.25));
  }
  assert.equal(addressGroup("경기도 오산시 수목원로 618"),"수목원로");
  assert.equal(addressGroup("경기 오산시 밀머리로1번길33"),"밀머리로1번길");
  assert.equal(sellerAddress("기도 오산시 수청로 16"),"경기도 오산시 수청로 16");
  assert.equal(sellerAddress("오산 세교동 349-3"),"오산시 세교동 349-3");
  assert.equal(addressGroup("오산동920-5주공2단지상가101호"),"오산동 · 지번");
});

const {shopDirectory,orderForHome,tomorrowNotice,locationMatch}=await import("../src/lib/home-range.ts");
const {nearbyShops}=await import("../src/lib/nearby-shops.ts");
const {civicPlaces}=await import("../src/lib/map/civic-places.ts");

test("8개 동의 900m 생활권과 목록에만 쓰는 2km 직선거리 가게가 서로 다르다",async()=>{
  const first=new Set();
  for (const [kind,name,,lon,lat] of civicPlaces) {
    if(kind!=="community_center")continue;
    const home={lat,lon,dong:name.split(" ")[0]};
    const nearby=await nearbyAround(lat,lon,900,home.dong,2000);
    const all=shopDirectory(home,nearby.life_places,nearbyShops);
    assert.ok(nearby.places.every(item=>item.dist_m<=900));
    assert.ok(nearby.life_places.every(item=>item.dist_m<=2000));
    assert.ok(all.length>=10 && all.every((item,i)=>item.dist_m<=2000 && (!i || all[i-1].dist_m<=item.dist_m)));
    assert.equal(new Set(all.map(p=>p.id)).size,all.length);
    assert.ok(!JSON.stringify(nearby).includes("shop-MA"));
    assert.equal(nearby.pilot,undefined);
    first.add(all[0].id);
  }
  assert.equal(first.size,8);
  const home={lat:37.137443,lon:127.082288,dong:"대원2동"};
  const nearby=await nearbyAround(home.lat,home.lon,900,home.dong,2000);
  assert.ok(!nearby.life_places.some(i=>i.name==="미림헤어샵"));
  assert.ok(nearby.life_places.some(i=>i.name==="정옥숯불갈비"));
  assert.equal(shopDirectory(home,[],[]).length,0);
});

test("내일 준비는 가까운 접수·시 전체 마감과 행사일을 구분한다",async()=>{
  const date="2027-01-04";
  const home={lat:37.137443,lon:127.082288,dong:"대원2동"};
  const base={kind:"event",lat:null,lon:null,title:"일정",start:date,deadline:null};
  const remote={...base,dong:"중앙동(오산동)",lat:37.16,lon:127.07};
  const own={...base,dong:"대원2동(원동)"};
  const close={...base,dong:"대원1동",lat:37.1375,lon:127.0823};
  const applications={...close,apply_from:date,apply_at:date+"T09:00:00+09:00",start:"2027-01-19"};
  const deadline={...base,dong:"오산시 전역",deadline:date,deadline_at:date+"T18:00:00+09:00"};
  assert.equal(tomorrowNotice(home,[remote],date),undefined);
  assert.equal(tomorrowNotice(home,[{...own,kind:"business"}],date),undefined);
  assert.equal(tomorrowNotice(home,[remote,own,close],date).item,close);
  assert.equal(tomorrowNotice(home,[remote,close,applications],date).label,"신청 시작 09:00");
  assert.equal(tomorrowNotice(home,[applications,deadline],date).label,"신청 마감 18:00");
  assert.deepEqual(orderForHome(home,[remote,deadline,own,close]),[close,own,deadline,remote]);
  assert.equal(locationMatch(home,{...own,dong:"대원2동쪽"}).rank,3);
  const {events}=await loadNeighborhood("2027-01-03");
  const selected=tomorrowNotice(home,events,date);
  assert.ok(selected && !/운암초/.test(selected.item.title));
  const atLibrary=events.find(i=>i.apply_from===date && /소리울/.test(i.title));
  assert.ok(atLibrary);
  assert.equal(tomorrowNotice({...atLibrary,dong:"대원1동"},events,date).item.id,atLibrary.id);
});

test("내일 준비는 반납일과 학교·도서관 예외를 지역 일정 한 건으로 연결한다",async()=>{
  for(const [id,date,label,title] of [
    ["letter-woonam-m-1354553","2027-01-06","등교 시각 변경",/9시 55분/],
    ["letter-kseong-e-1354395","2027-03-02","등교 09:00",/새 2학년/],
    ["letter-maehol-m-1353472","2027-03-05","도서 반납일",/반납/],
    ["letter-maru-h-1354460","2027-01-28","도서관 휴관",/임시 휴관/],
    ["ev-005","2027-01-01","도서관 휴관",/도서관/],
  ]) {
    const {events}=await loadNeighborhood("2026-12-31");
    const source=events.find(e=>e.id===id);
    const before=JSON.stringify(source);
    const chosen=tomorrowNotice(source,[source],date);
    assert.equal(chosen?.label,label);
    assert.match(chosen.item.title,title);
    assert.equal(chosen.item.url,source.url);
    assert.equal(JSON.stringify(source),before);
  }
});

test("같은 학교의 일반 학사일정보다 등교 시각 변경을 먼저 안내한다",async()=>{
  const {events}=await loadNeighborhood("2027-01-05");
  const home={lat:37.144685,lon:127.077494,dong:"중앙동"};
  const chosen=tomorrowNotice(home,events,"2027-01-06");
  assert.equal(chosen?.label,"등교 시각 변경");
  assert.equal(chosen.item.id,"letter-woonam-m-1354553");
});

test("내일 준비는 대기 접수와 이튿날 공연을 해당 날짜에 맞게 고른다",async()=>{
  const {events}=await loadNeighborhood("2026-12-31");
  const course=events.find(i=>i.waitlist);
  const home={lat:course.lat,lon:course.lon,dong:"중앙동"};
  const waiting=tomorrowNotice(home,[course],"2027-01-06");
  assert.equal(waiting?.label,"대기 신청 06:00–20:00");
  assert.equal(waiting.item.waiting,true);
  const musical=events.find(i=>i.id==="ev-009");
  const next=tomorrowNotice(musical,[musical],"2027-01-17");
  assert.equal(next?.label,"공연 11:00");
  assert.equal(next.item.session_day,"2027-01-17");
});

test("내일 준비에 첫 수업과 학교도서관 휴관·이용 제한 첫날을 각각 표시한다",async()=>{
  const {events}=await loadNeighborhood("2026-12-31");
  for(const [name,day,label] of [
    [/청학·초평/,"2027-01-12","수업 시작"],[/소리울도서관 겨울독서/,"2027-01-19","수업 시작"],
    [/세담초 겨울방학 학교도서관/,"2027-02-18","휴관 시작"],[/운암초 겨울방학 학교도서관/,"2027-02-19","이용 제한 시작"],
  ]){
    const row=events.find(item=>name.test(item.title));
    assert.ok(row,name.source);
    const home=row.lat ? row : {lat:37.15,lon:127.07,dong:"초평동"};
    const chosen=tomorrowNotice(home,[row],day);
    assert.equal(chosen.label,label);
    assert.doesNotMatch(chosen.item.title,/수강생 모집/);
    if(label==="수업 시작")assert.match(row.title,/수강생 모집/);
    const next=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
    assert.equal(tomorrowNotice(home,[row],next),undefined);
  }
});

test("달력과 동별 소식은 실제 게시일이 있는 최근 30일 공식 글만 보여 준다", async () => {
  const {regionalNews}=await import("../src/lib/local-data.ts");
  const city={publisher:"오산시청 공지사항",url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=100"};
  const row=(title,published_at_kst,dong="오산시 전체")=>({
    title,published_at_kst,dongs:[dong],source_type:"official_board",sources:[city],
  });
  const file={generated_at_kst:"2026-12-31T04:30:00+09:00",freshness_window_days:30,events:[
    row("미래","2027-01-01"),row("월말","2026-12-31","대원1동"),row("30일","2026-12-02"),
    row("31일","2026-12-01"),row("수집일","2026-12-31T04:30:00+09:00"),
    row("게시일 누락",null),row("저장 이후","2026-12-31T06:30:00+09:00"),
    row("존재하지 않는 날","2026-11-31"),row("존재하지 않는 시간","2026-12-30T24:00:00+09:00"),
    row("한국 시각 30일","2026-12-01T15:00:00Z"),row("공시송달 공고","2026-12-31"),
  ]};
  const all=regionalNews(file,"","2026-12-31");
  assert.deepEqual(all.map(a=>a.title),["월말","30일","한국 시각 30일"]);
  assert.deepEqual(regionalNews(file,"중앙동","2026-12-31").map(a=>a.title),["30일","한국 시각 30일"]);
  assert.deepEqual(regionalNews(file,"","2027-01-31"),[]);
  assert.deepEqual(regionalNews({...file,generated_at_kst:"잘못된 날짜"},"","2026-12-31"),[]);
});

test("공식 게시판·기관 피드만 허용하고 URL이나 출처 유형을 바꾼 사설 기사는 제외한다", async () => {
  const {regionalNews}=await import("../src/lib/local-data.ts");
  const row=(publisher,url,source_type="official_board")=>({
    title:publisher,published_at_kst:"2026-12-02",dongs:["전체"],source_type,sources:[{publisher,url}],
  });
  const file={generated_at_kst:"2026-12-30T04:30:35+09:00",freshness_window_days:30,
    board_fetch_status:{"오산시 공식 블로그":{status:"ok",asOf:"2026-12-31T11:00:00+09:00"}},events:[
    row("오산시청 보도자료","https://www.osan.go.kr/portal/bbs/view.do?bIdx=33","news_clustered"),
    row("오산시의회 언론보도","https://www.osancouncil.go.kr/council/kr/pressBBSview.do?uid=533"),
    row("오산시청 보도자료","https://www.osan.go.kr.example.org/portal"),
    row("오산시청 공지사항","https://private.example@www.osan.go.kr/"),
    row("민간 언론","https://www.osan.go.kr/"),
    row("오산도시공사 소식알림","https://www.osuc.or.kr/brd/board/385/L/menu/269"),
    {...row("오산시 공식 블로그","https://blog.naver.com/osan_si/22345","official_feed"),published_at_kst:"2026-12-31T10:00:00+09:00"},
    {...row("오산시 공식 블로그","https://blog.naver.com/osan_si/22346","official_feed"),published_at_kst:"2026-12-31T12:00:00+09:00"},
    row("오산시 공식 블로그","https://blog.naver.com/unverified/22345","official_feed"),
    row("오산문화재단 공식 유튜브","https://www.youtube.com/watch?v=012345abcde","official_feed"),
    row("개인 유튜브","https://www.youtube.com/watch?v=012345abcde","official_feed"),
  ]};
  assert.deepEqual(regionalNews(file,"","2026-12-31").map(a=>a.source),
    ["오산시의회 언론보도","오산도시공사 소식알림","오산시 공식 블로그","오산문화재단 공식 유튜브"]);
});

test("실제 저장본의 민간 기사가 달력과 8개 동의 지역 소식에 섞이지 않는다",async t=>{
  const {regionalNews}=await import("../src/lib/local-data.ts");
  const archive=await readDataJson("events.json");
  const media=new Set(archive.events.filter(row=>row.source_type==="news_clustered").map(row=>row.title));
  assert.ok(media.size>0);
  const calls=t.mock.method(globalThis,"fetch",()=>{throw Error("network not allowed");});
  for(const dong of ["","중앙동","대원1동","대원2동","남촌동","신장1동","신장2동","세마동","초평동"]){
    const items=regionalNews(archive,dong,"2027-01-01");
    assert.ok(items.length>0 && items.length<=8,dong);
    assert.ok(items.every(row=>!media.has(row.title) && row.published_at));
    assert.ok(items.every(row=>/^https:\/\/www\.(osan\.go|osancouncil\.go|osuc\.or)\.kr\//.test(row.url)));
  }
  assert.equal(calls.mock.callCount(),0);
});


test("운영에서 중계를 우회하지 않고 수집 시각이 유효한 완전한 의료 목록만 반영한다",async t=>{
  const env = ["VERCEL","OSAN_RELAY_TOKEN","VERCEL_ENV","DATA_GO_KR_KEY","GBIS_API_KEY","ITS_API_KEY","AIRKOREA_API_KEY","KMA_AUTHKEY","HRFCO_API_KEY","DATA_PROXY_BASE"];
  const before=env.map(key=>process.env[key]);
  t.after(()=>env.forEach((key,i)=>{if(before[i]==null) delete process.env[key];else process.env[key]=before[i]}));
  for(const name of env) process.env[name]="fixture";
  delete process.env.DATA_PROXY_BASE;
  process.env.VERCEL_ENV="production";
  process.env.VERCEL="1";
  process.env.OSAN_RELAY_TOKEN="c".repeat(64);
  const keys=await import("../src/lib/live/keys.ts");
  for(const get of Object.values(keys)) assert.equal(get(),"");
  const {getOpenPlaces: read}=await import("../src/lib/live/places.ts?relay-test");
  const now=Date.parse("2027-02-10T12:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now});
  const fetched=new Date(now-5*3600_000).toISOString();
  const calls=t.mock.method(globalThis,"fetch",async address=>{
    const {origin,pathname,search}=new URL(address);
    assert.equal(origin,"https://osan-twin-data.under-09.workers.dev");
    assert.equal(search,"?pageNo=1&numOfRows=500");
    const item={hpid:"fixture",dutyName:"테스트",dutyAddr:"경기도 오산시",wgs84Lat:37.15,wgs84Lon:127.07};
    const totalCount=pathname==="/nmc/clinic" ? 2 : 1;
    return Response.json({response:{body:{items:{item},totalCount}}},{headers:{"X-Fetched-At":fetched}});
  });
  const jobs=[];
  const save=job=>jobs.push(job());
  const initial=await read("preview.invalid",save);
  assert.equal(calls.mock.callCount(),0);
  for (const host of ["osan-twin.vercel.app","osan-twin.vercel.app:443"]) await read(host,save);
  await Promise.all(jobs);
  const updated=await read("osan-twin.vercel.app",save);
  assert.equal(calls.mock.callCount(),2);
  const directory=(data,kind)=>[...data[kind+"s"],...data.others.filter(r=>r.kind===kind)];
  assert.deepEqual(directory(updated,"clinic"),directory(initial,"clinic"));
  const list=[...updated.pharmacies,...updated.others.filter(p=>p.kind==="pharmacy")];
  assert.equal(list.length,1);
  assert.equal(list[0].checked_at,fetched);
  assert.equal(list[0].shareable,false,"new relay-only rows must not create broken QR links");
  assert.ok(!initial.pharmacies.some(row=>row.shareable===false));
});
