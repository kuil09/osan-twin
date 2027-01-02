// node --experimental-strip-types --test scripts/check-share-directory.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.startsWith(src.href) || (!id.startsWith(".") && !id.startsWith("@/"))) return next(id, ctx);
    const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href, shortCircuit:true, importAttributes:{type:"json"}};
    return next(url.href + (url.pathname.endsWith(".ts") ? "" : ".ts"), ctx);
  },
});

const {shareCode} = await import("../src/lib/share.ts");
const {resolveSharedPlace} = await import("../src/lib/share-directory.ts");
const {sites} = await import("../src/lib/map/sites.ts");
const {civicPlaces} = await import("../src/lib/map/civic-places.ts");
const {buildings, facilities} = await import("../src/app/market/osaek/guide.ts");
const {rentalPlaces} = await import("../src/lib/osan-rentals.ts");
const {payKey} = await import("../src/lib/osaek-search.ts");
const {archivedPlace, canShareRow, rentalId, sharedStreet, sharingFeed} = await import("../src/lib/share-eligibility.ts");
const {isWorkSite, workAt, works} = await import("../src/lib/map/works.ts");
const {seoulDay} = await import("../src/lib/service-day.ts");
const {loadBoardingStops} = await import("../src/lib/boarding-stops.ts");
const {stopDirection} = await import("../src/lib/stop-directory.ts");
const {nearbyShops} = await import("../src/lib/nearby-shops.ts");
const {isLocalShop} = await import("../src/lib/public-exposure.ts");
const read = async p => JSON.parse(await fs.readFile(new URL("../"+p,import.meta.url),"utf8"));
const clinics = (await read("data/clinics.json")).items;
const pharmacies = (await read("data/pharmacies.json")).items;
const libraries = (await read("data/events.json")).verified_services.libraries;
const primary = (await read("data/places.json")).items.filter(p => isLocalShop({title:p.name, category:p.category}));
const stops = await loadBoardingStops();
const boarding = await read("src/lib/live/boarding-index.json");
const platforms = stops.stops.concat(stops.collected_at === boarding.collected_at ? boarding.other_stops : []);

test("Every public identifier round trips, including separate schools, boarding directions and market units", async t => {
  const network = t.mock.method(globalThis, "fetch", () => { throw Error("No provider calls allowed"); });
  const keys = new Set();
  const verify = async (kind, id, name, available = true) => {
    const code = shareCode(kind, id);
    assert.ok(!keys.has(code), "duplicate code in " + kind);
    keys.add(code);
    const result = await resolveSharedPlace(code);
    if (!available) return assert.equal(result, undefined);
    assert.ok(result && result.id === id && result.kind === kind && result.name === name, "wrong " + kind);
    assert.ok(result.address?.trim(), "missing " + kind + " address");
    if (["clinic", "pharmacy", "library", "shop"].includes(kind)) {
      assert.ok(result.place?.id === id && result.place.kind === kind && result.place.name === name);
      assert.equal(result.place.dist_m, null);
      assert.ok(result.phone === result.place.tel);
    } else {
      assert.equal(result.place, undefined);
    }
    assert.ok(!result.phone || !/^01[016789]/.test(result.phone));
    const encoded = JSON.stringify(result);
    assert.ok(!/"(?:home|pins|origin|user|session|pilot|token)":/.test(encoded));
    assert.ok(!/01[016789][- ]\d{3,4}[- ]\d{4}|[?&](?:key|apikey|servicekey|token|secret|auth)=/i.test(encoded));
    return result;
  };
  const day = seoulDay(new Date()).date;
  for (const s of sites) await verify("site", s.id, s.name, !isWorkSite(s) || !!workAt(s.name, day));
  for (const [type, campus] of civicPlaces) {
    for (const name of campus.split(" · ")) await verify(type === "school" ? "school" : "office", name, name);
  }
  for (const row of platforms) {
    const item = await verify("stop", row.station_id, row.name);
    assert.ok(item.address.includes(stopDirection(row)));
  }
  for (const row of clinics) await verify("clinic", row.id, row.name);
  for (const row of pharmacies) await verify("pharmacy", row.id, row.name);
  for (const row of libraries) await verify("library", row.name, row.name);
  for (const row of primary) await verify("shop", row.id, row.name);
  for (const row of nearbyShops) await verify("shop", row.id, row.title);
  for (const b of buildings) for (const s of b.shops) await verify("market", b.id + "/" + s.name, s.name);
  assert.equal(rentalPlaces.length, 12);
  assert.equal(facilities.length, 5);
  for (const site of rentalPlaces) await verify("rental", rentalId(site), site.name);
  for (const site of facilities) await verify("visit", site.id, site.name);
  assert.equal(network.mock.calls.length, 0);
  assert.ok(keys.size > 1400);
});

test("Only registered aliases resolve, and results cannot contaminate later requests", async () => {
  for (const code of ["", "../data/places.json", "clinic-0000", "stop:123456789", shareCode("home", "pin"),
    shareCode("school", "오산고등학교 · 오산중학교"), shareCode("shop", "pl-001")]) {
    assert.equal(await resolveSharedPlace(code), undefined);
  }
  const id = shareCode("shop", nearbyShops[0].id);
  const first = await resolveSharedPlace(id);
  const second = await resolveSharedPlace(id);
  first.place.dist_m = 123;
  first.place.profile.description.push("private draft");
  assert.equal(second.place.dist_m, null);
  assert.ok(!second.place.profile.description.includes("private draft"));
  assert.ok(!(await resolveSharedPlace(id)).place.profile.description.includes("private draft"));
});

test("Expired works disappear even when the public index stays warm", async t => {
  const w = works.find(w => w.point);
  const code = shareCode("site", w.point.id);
  t.mock.timers.enable({apis:["Date"], now:Date.parse(w.asOf + "T00:00:00+09:00")});
  assert.ok(await resolveSharedPlace(code));
  t.mock.timers.setTime(Date.parse(w.reviewBy + "T00:00:00+09:00") + 86400000);
  assert.equal(await resolveSharedPlace(code), undefined);
});

test("Conflicting entries are never resolved to the first or last site", async () => {
  const s = sites[0];
  const {resolveSharedPlace: resolve} = await import("../src/lib/share-directory.ts?collision");
  const before = sites.length;
  try {
    sites.push({...s, name:"other"}, {...s, name:"third"});
    assert.equal(await resolve(shareCode("site", s.id)), undefined);
    assert.ok(await resolve(shareCode("site", sites[1].id)));
  } finally {
    sites.splice(before);
  }
});

test("A failed build can retry and concurrent lookups share a single read of the public files", async t => {
  const {resolveSharedPlace: resolve} = await import("../src/lib/share-directory.ts?retry");
  const id = shareCode("clinic", clinics[0].id);
  const original = fs.readFile;
  let reads = 0;
  const intercepted = t.mock.method(fs, "readFile", async (file, ...rest) => {
    if (String(file).endsWith("/clinics.json") && ++reads === 1) throw Error("temporary read failure");
    return original(file, ...rest);
  });
  syncBuiltinESMExports();
  try {
    assert.ok(await resolve(shareCode("visit", facilities[0].id)));
    assert.ok(await resolve(shareCode("rental", rentalId(rentalPlaces[0]))));
    assert.equal(reads, 0);
    await assert.rejects(resolve(id), /temporary read failure/);
    const results = await Promise.all(Array.from({length:12}, () => resolve(id)));
    assert.ok(results.every(r => r?.id === clinics[0].id));
    assert.equal(reads, 2);
    assert.ok(await resolve(id));
    assert.equal(reads, 2);
  } finally {
    intercepted.mock.restore();
    syncBuiltinESMExports();
  }
});

test("Reviewed pay and academy rows round trip without contact, units or user location, then expire at KST midnight", async t => {
  const network = t.mock.method(globalThis, "fetch", () => { throw Error("No provider calls allowed"); });
  t.mock.timers.enable({apis:["Date"]});
  for (const [kind, file, days] of [["pay","osaek-reviewed",30], ["academy","academy-directory",90]]) {
    const archive = await read("src/lib/live/" + file + ".json");
    const start = Date.parse(archive.asOf + "T00:00:00+09:00");
    t.mock.timers.setTime(start);
    const {items, shareThrough} = sharingFeed(kind, archive, archive.items, archive.asOf);
    assert.ok(items === archive.items, "A vetted list must pass through unchanged");
    assert.ok(items.length > 500);
    const codes = new Set();
    for (const row of items) {
      if (kind === "pay") assert.ok(sharedStreet(row.address) === "경기도 오산시 " + row.address);
      const id = kind === "pay" ? payKey(row) : row.id;
      const code = shareCode(kind, id);
      assert.ok(canShareRow(shareThrough, row) && !codes.has(code));
      codes.add(code);
      const result = await resolveSharedPlace(code);
      assert.ok(result?.name === row.name && result?.id === id && result?.kind === kind);
      assert.ok(result.address === sharedStreet(row.address) && result.address.startsWith("경기도 오산시 "));
      assert.deepEqual(Object.keys(result).sort(), ["address", "description", "id", "kind", "name"]);
      assert.ok(!/\d+(?:호|층)|\d+동\s*\d+|01[016789][- ]?\d{3,4}[- ]?\d{4}/.test(result.address));
      assert.ok(result.description.includes(archive.asOf));
    }
    const code = codes.values().next().value;
    t.mock.timers.setTime(start + (days + 1) * 86400000 - 1);
    assert.ok(await resolveSharedPlace(code));
    assert.ok(canShareRow(shareThrough, items[0]));
    t.mock.timers.tick(1);
    assert.equal(await resolveSharedPlace(code), undefined);
    assert.equal(canShareRow(shareThrough, items[0]), false);
    assert.ok(!sharingFeed(kind,archive,items,seoulDay(new Date()).date).shareThrough);
    t.mock.timers.setTime(start - 1);
    assert.equal(await resolveSharedPlace(code), undefined);
  }
  assert.equal(network.mock.calls.length, 0);
});

test("Live-only, moved, renamed or ambiguous rows cannot issue a broken link", t => {
  const asOf = "2027-01-01";
  t.mock.timers.enable({apis:["Date"], now:Date.parse(asOf)});
  const original = Object.freeze({id:"01234", name:"예시 학원", address:"오산시 예시로 11-1 101동 102호", kind:"학원", category:"수학"});
  const archive = {asOf,items:[original]};
  const rows = Object.freeze([original,{...original, id:"12345"},{...original,name:"다른 곳"},{...original,address:"오산시 예시로 99"}]);
  const feed = sharingFeed("academy",archive,rows,asOf);
  assert.deepEqual(feed.items.map(row=>canShareRow(feed.shareThrough,row)),[true,false,false,false]);
  assert.ok(feed.items.every((item,i)=>item.name===rows[i].name && item.id===rows[i].id && !("shareable" in rows[i])));
  assert.equal(canShareRow(undefined,original), false);
  assert.equal(sharedStreet(original.address), "경기도 오산시 예시로 11-1");
  assert.equal(sharedStreet("경기도 화성시 예시로 12"), "");
  assert.equal(sharedStreet("오산시 원동 33-2 105호"), "");
  const raw = {name:"예시 상점",address:"예시로 12 상가 103호",industry:"편의점"};
  const unsafe = {asOf,items:[raw]};
  assert.equal(archivedPlace("pay",unsafe,shareCode("pay",payKey(raw))),undefined);
  assert.equal(sharingFeed("pay",unsafe,[raw],asOf).items[0].shareable,false);
  const collision = {asOf, items:[...rows, original]};
  const code = shareCode("academy",original.id);
  assert.equal(archivedPlace("academy",collision,code),undefined);
  assert.equal(sharingFeed("academy",collision,[original],asOf).items[0].shareable,false);
  assert.equal(archivedPlace("academy",archive,code).address,"경기도 오산시 예시로 11-1");
});

const {siteShare,civicShare,nearbyShare}=await import("../src/lib/share-visit.ts");
const {visitDay}=await import("../src/lib/visit-day.ts");
const {publicPhone}=await import("../src/lib/share.ts");
const when=date=>new Date(date+"T12:00:00+09:00");

test("안내 이미지에는 공개한 시설 연락처와 선택한 진료 일정만 담는다",()=>{
  assert.equal(publicPhone("010-1111-2222"),undefined);
  assert.equal(publicPhone("031-000-1234 내선 5"),undefined);
  assert.equal(publicPhone("1588-1234"),"1588-1234");
  const clinic={kind:"clinic",name:"의원",tel:"031-000-1234",checked_at:"2026-12-01",hours:{"1":"0930-1830","6":"0800-1100"},breaks:{"1":"1230-1330"}};
  const make=(place,date)=>nearbyShare(place,visitDay(when(date),undefined,place));
  const card=make(clinic,"2027-01-04");
  assert.deepEqual(card.facts.map(r=>r.value),["2027.01.04 (월)  09:30–18:30","12:30–13:30","031-000-1234"]);
  assert.deepEqual(make({...clinic,lat:37,lon:127,dist_m:4,query:"secret",open:true,activity:{text:"30분 남음"}},"2027-01-04"),card);
  assert.match(make(clinic,"2027-01-02").facts[0].value,/08:00–11:00/);
  const holiday=make(clinic,"2027-01-01");
  assert.doesNotMatch(JSON.stringify(holiday),/휴진|휴무|09:30/);
  assert.match(JSON.stringify(holiday),/전화 문의/);
  assert.doesNotMatch(JSON.stringify(make({...clinic,tel:"010-1234-5678"},"2027-01-04")),/010-/);
});

test("시설 종류에 따라 제각각인 창구, 공휴일 예외와 확정 휴점일을 구별한다",()=>{
  const regular=sites.find(s=>s.model==="mart");
  const site={...regular,closureCalendar:{"2027-01":[13]},hoursByDate:{"2027-01-01":"1200-1700"}};
  const rows=date=>siteShare(site,visitDay(when(date),site)).facts;
  assert.match(rows("2027-01-13")[0].value,/2027\.01\.13 .+휴점$/);
  assert.match(rows("2027-01-01")[0].value,/12:00–17:00/);
  const office=civicShare("중앙동 행정복지센터",false);
  assert.deepEqual(office.facts.at(-1),{label:"오산시 대표",value:"031-8036-8036"});
  assert.match(office.facts[0].value,/공휴일 제외/);
  const station=sites.find(s=>s.id==="sema-station");
  assert.equal(siteShare(station).facts.at(-1).label,"역 유실물");
});

test("지도 시설의 카드에는 오래 남기기 적절한 이용 정보를 세 행 이내로 제공한다",()=>{
  const at=when("2027-01-02");
  for(const site of sites) {
    if(isWorkSite(site)&&!workAt(site.name,seoulDay(at).date))continue;
    const info=siteShare(site,visitDay(at,site));
    assert.ok(info.facts.length>=1&&info.facts.length<=3,site.name);
    for(const row of info.facts){
      assert.ok(row.label && row.value,site.name);
      assert.doesNotMatch(row.value,/010-\d{3,4}-\d{4}|우리집|집에서|미확인|undefined|영업 중|분 후 도착/);
    }
  }
});
