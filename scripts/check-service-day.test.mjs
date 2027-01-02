// node --test scripts/check-service-day.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// The app imports extensionless TS modules and JSON. Resolve the same relative
// dependencies in memory so these tests need no Next server or build output.
const modules = new Map();
function load(path, base = import.meta.url) {
  const url = new URL(path.endsWith(".json") ? path : path + ".ts", base);
  if (modules.has(url.href)) return modules.get(url.href);
  const source = readFileSync(url, "utf8");
  if (url.pathname.endsWith(".json")) return JSON.parse(source);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  modules.set(url.href, exports);
  compileFunction(outputText, ["exports", "require"], { filename: url.pathname })(exports, name => load(name, url));
  return exports;
}

const { seoulDay } = load("../src/lib/service-day");
const { hourText, activity, medicalHours, openState, libraryHours } = load("../src/lib/live/hours");
const { libraryDay, isCityLibrary, libraryBreak, libraryNotes, libraryClass } = load("../src/lib/map/libraries");
const { siteActivity, siteStatus, siteSchedule, nextClosure } = load("../src/lib/map/site-status");
const { sites } = load("../src/lib/map/sites");
const kst = (date, time = "12:00") => new Date(`${date}T${time}:00+09:00`);
test("7개 도서관은 같은 월요일에도 관별로 문을 여는 날이 다르다", () => {
  for (const name of ["중앙","꿈두레","초평","햇살마루","소리울","청학","양산"]) {
    const branch = "오산시 " + name + "도서관";
    const early = ["중앙","꿈두레","초평","햇살마루"].includes(name);
    const regular = name === "햇살마루" ? "0900-2000" : "0900-2200";
    for (const [date, expected] of [
      ["2026-12-31","0900-1800"], ["2027-01-01",null], ["2027-01-03","0900-1800"],
      ["2027-01-04", early ? null : regular], ["2027-01-11", early ? regular : null],
      ["2027-02-06",null], ["2027-02-09",undefined],
    ]) {
      const at = kst(date);
      assert.equal(libraryDay(branch, at), expected, branch+" "+date);
      assert.equal(openState(libraryHours(null,at,branch),at).open, expected === undefined ? null : Boolean(expected));
    }
  }
  assert.equal(isCityLibrary("학교 중앙도서관"),false);
});
function site(id) {
  const match = sites.find(row => row.id === id);
  assert.ok(match, id);
  return match;
}

test("공립 작은도서관의 주말 개관, 정기 휴관, 점심시간이 지도와 일치한다", () => {
  const rainbow = site("rainbow-library");
  const yega = site("yega-library");
  for (const branch of [rainbow,yega]) {
    assert.equal(siteStatus(branch,kst("2027-01-01")), "오늘 휴관");
    assert.equal(siteStatus(branch,kst("2027-01-11")), "오늘 휴관");
    assert.equal(siteStatus(branch,kst("2027-01-04","12:00")), "휴게 중 · 13:00 재개");
    assert.equal(siteStatus(branch,kst("2027-01-04","13:00")), "이용 18:00까지");
    assert.equal(siteStatus(branch,kst("2027-01-04","18:00")), "오늘 이용 종료");
    assert.equal(siteSchedule(branch,kst("2027-05-05")).hours, undefined);
  }
  assert.equal(siteStatus(rainbow,kst("2027-01-02","09:59")), "10:00 이용 시작");
  assert.equal(siteStatus(yega,kst("2027-01-02","09:59")), "이용 12:00까지");
  assert.equal(libraryDay("고현초꿈키움도서관",kst("2027-01-04")), null);
  assert.equal(libraryBreak("고현초꿈키움도서관"),"1200-1300");
  assert.equal(isCityLibrary("고현초등학교"),false);
  assert.equal(libraryBreak("중앙도서관"),undefined);
});

test("연말연시 자료실·열람실·악기 대여가 서로의 운영 상태를 바꾸지 않는다", () => {
  const notes = (name,date) => libraryNotes(name,kst(date)).join(" ");
  assert.match(notes("중앙도서관","2026-12-31"), /종무식.*08:00~18:00/);
  assert.match(notes("중앙도서관","2027-01-02"), /열람실 09:00~22:00/);
  assert.match(notes("꿈두레도서관","2027-01-02"), /열람실 09:00~18:00/);
  assert.doesNotMatch(notes("중앙도서관","2027-01-01"), /열람실/);
  assert.match(notes("소리울도서관","2026-12-31"), /악기 대여·연장/);
  assert.match(notes("소리울도서관","2027-01-03"), /연장과 연체 반납 처리는 가능/);
  assert.doesNotMatch(notes("소리울도서관","2027-01-04"), /악기/);
  assert.equal(libraryDay("소리울도서관",kst("2027-01-03")), "0900-1800");
  assert.equal(libraryClass("꿈두레도서관","2027-01-01").start,"2027년 1월 5일 10시");
  assert.equal(libraryClass("소리울도서관","2027-01-19"),undefined);
});

test("한국 자정에 목요일 평일에서 금요일 신정으로 전환한다", () => {
  const before = seoulDay(new Date("2026-12-31T14:59:59.999Z"));
  assert.deepEqual([before.date, before.day, before.minute, before.train], ["2026-12-31", "4", 1439, "weekday"]);
  const today = seoulDay(new Date("2026-12-31T15:00:00Z"));
  assert.deepEqual([today.date, today.weekday, today.name, today.minute], ["2027-01-01", 5, "금", 0]);
  assert.deepEqual([today.holiday, today.day, today.train], ["신정", "holiday", "holiday"]);
});

test("실제 요일과 영업일 키, 전철 운행 유형을 구분한다", () => {
  for (const [date, name, day, holiday, train] of [
    ["2027-01-02", "토", "6", "", "saturday"],
    ["2027-01-03", "일", "7", "", "holiday"],
    ["2027-01-04", "월", "1", "", "weekday"],
    ["2027-02-06", "토", "holiday", "설날 전날", "holiday"],
    ["2027-02-09", "화", "holiday", "설날 대체공휴일", "holiday"],
  ]) {
    const d = seoulDay(kst(date));
    assert.deepEqual([d.name, d.day, d.holiday, d.train], [name, day, holiday, train], date);
  }
});

test("자정을 넘긴 전날 영업은 공휴일에도 종료 시각 직전까지 유지한다", () => {
  const hours = { 4: "1800-0200", holiday: null };
  assert.equal(hourText(hours[4]), "18:00–다음 날 02:00");
  const last = openState(hours, kst("2027-01-01", "01:30"));
  assert.deepEqual([last.open, last.closingSoon, last.closesAt], [true, true, "02:00"]);
  assert.equal(openState(hours, kst("2027-01-01", "02:00")).phase, "off");
  assert.equal(openState({ 4: "0800-2400" }, kst("2027-01-01", "00:00")).phase, "unknown");
});

test("의료기관의 미입력 공휴일 당직은 휴진이나 평일 진료로 간주하지 않는다", () => {
  for (const type of ["clinics", "pharmacies"]) {
    const { items } = load(`../data/${type}.json`);
    const record = items.find(({ hours }) => hours.holiday === null && hours[5]);
    assert.ok(record, type);
    const hours = medicalHours(record.hours);
    assert.equal(hours[5], record.hours[5]);
    const state = openState(hours, kst("2027-01-01"));
    assert.equal(state.open, null);
    assert.deepEqual(activity(state, type), { tone: "unknown", text: "" });
  }
});

test("엔마트 원동·은계의 요일별 참고 시간은 구분하되 출처 충돌 시 지도에 상태를 단정하지 않는다", () => {
  const won = site("nmart-wondong");
  const eun = site("nmart-eungye");
  const friday = kst("2027-01-08", "23:00");
  assert.equal(siteSchedule(won, friday).hours, "0800-2300");
  assert.equal(siteSchedule(eun, friday).hours, "0000-2400");
  assert.equal(siteSchedule(eun, kst("2027-01-09", "00:00")).hours, "0800-2400");
  assert.equal(siteSchedule(eun, kst("2027-01-10", "08:00")).hours, "0800-2400");
  for (const store of [won, eun]) {
    assert.ok(store.hoursCaution);
    for (const when of [friday, kst("2027-01-10", "23:30"), kst("2027-01-01")]) {
      assert.equal(siteSchedule(store, when).confirmed, false);
      assert.deepEqual(siteActivity(store, when), {tone:"unknown", text:""});
    }
  }
});

test("청호동 홈마트와 홈플러스 오산점의 등록·운영 근거를 구분한다", () => {
  const local = site("homemart-cheongho"), large = site("homeplus-osan");
  assert.equal(local.model, "grocery");
  assert.equal(large.model, "mart");
  for (const store of [local,large]) {
    assert.equal(sites.filter(s => s.id === store.id || (s.lat === store.lat && s.lon === store.lon)).length, 1);
    assert.ok(store.phone && store.checkedAt && store.referenceDate && store.coordSource);
  }
  for (const store of [local, site("market-dawon")]) {
    assert.equal(siteStatus(store, kst("2026-12-23")), "");
    assert.equal(nextClosure(store, kst("2026-12-31")), null);
  }
  assert.equal(siteStatus(large, kst("2026-12-23")), "오늘 휴점");
  assert.equal(siteStatus(large, kst("2026-12-31", "09:59")), "10:00 영업 시작");
  assert.equal(siteStatus(large, kst("2026-12-31", "22:00")), "오늘 영업 종료");
  assert.deepEqual(nextClosure(large, kst("2026-12-31")), {date:"2027-01-13", confirmed:false});
  assert.equal(siteStatus(large, kst("2027-01-27")), "오늘 정기휴무 예정");
  assert.equal(siteStatus(large, kst("2027-01-20")), "영업 22:00까지");
});

test("월별 휴점표만으로 공휴일의 시간이나 임시 단축 영업을 확정하지 않는다", () => {
  const large = site("homeplus-osan"), holiday = kst("2026-12-25");
  assert.equal(siteStatus(large, holiday), "");
  assert.equal(siteStatus({...large, hoursByDate:{"2026-12-25":"1100-1500"}}, holiday), "영업 15:00까지");
  assert.equal(siteStatus({...large, closureCalendar:{"2026-12":[9,23,25]}}, holiday), "오늘 휴점");
  const seasonal = {...large, closedHolidays:["신정"], closureCalendar:undefined, closedWednesdays:undefined};
  assert.deepEqual(nextClosure(seasonal, kst("2026-12-31")), {date:"2027-01-01", confirmed:true});
});

test("롯데슈퍼 두 지점과 노브랜드는 월별 공지 뒤 정기휴무 예정으로 이어진다", () => {
  for (const id of ["lotte-super-osan","lotte-super-segyo","no-brand-geumam"]) {
    const store = site(id);
    assert.deepEqual(nextClosure(store, kst("2026-12-31")), {
      date:"2027-01-13", confirmed:id === "no-brand-geumam",
    });
    assert.deepEqual(nextClosure(store, kst("2027-01-27")), {date:"2027-02-10", confirmed:false});
    assert.equal(siteStatus(store, kst("2027-03-31")), id === "lotte-super-segyo" ? "영업 23:00까지" : "영업 22:00까지");
  }
});

test("연중무휴와 24시간 운영은 별개다", () => {
  const holiday = kst("2027-02-09", "06:59");
  assert.equal(siteStatus(site("world-food-mart-osan"), holiday), "07:00 영업 시작");
  assert.equal(siteStatus(site("nmart-osan"), holiday), "24시간 영업");
  assert.equal(nextClosure(site("nmart-osan"), holiday), null);
});

test("오산점별 월별 휴점 공지를 구분하고 설날과 다음 달 운영을 추정하지 않는다", () => {
  const mart = site("emart-osan");
  assert.equal(mart.url, "https://store.emart.com/branch/view.do?id=1070");
  assert.equal(siteStatus(mart, kst("2027-02-01", "09:59")), "10:00 영업 시작");
  assert.equal(siteStatus(mart, kst("2027-02-01", "22:59")), "영업 23:00까지");
  assert.equal(siteStatus(mart, kst("2027-02-01", "23:00")), "오늘 영업 종료");
  for (const day of ["2027-01-13", "2027-01-27", "2027-02-10", "2027-02-24"]) {
    assert.equal(siteStatus(mart, kst(day)), "오늘 휴점");
    for (const id of ["lottemart-osan", "homeplus-osan"]) {
      assert.equal(siteStatus(site(id), kst(day)), "오늘 정기휴무 예정", id + " " + day);
    }
  }
  assert.equal(siteStatus(mart, kst("2027-02-07")), "");
  assert.deepEqual(nextClosure(mart, kst("2027-01-27")), { date: "2027-02-10", confirmed: true });
  assert.deepEqual(nextClosure(mart, kst("2027-02-24")), { date: "2027-03-10", confirmed: false });
});

test("월별 공지가 정기휴무 규칙을 대체하고 휴점일은 특별 시간보다 우선한다", () => {
  const mart = site("emart-osan");
  assert.deepEqual(nextClosure(mart, kst("2026-12-31")), { date: "2027-01-13", confirmed: true });
  assert.equal(siteStatus(mart, kst("2027-01-13")), "오늘 휴점");
  const shifted = {
    ...mart, closureCalendar: { "2027-01": [14] },
    hoursByDate: { "2027-01-14": "1000-1600", "2027-01-15": "1000-1700" },
  };
  assert.equal(siteSchedule(shifted, kst("2027-01-13")).closed, false);
  assert.equal(siteSchedule(shifted, kst("2027-01-14")).closed, true);
  assert.equal(siteSchedule(shifted, kst("2027-01-15")).hours, "1000-1700");
  const unscheduled = { ...mart, closureCalendar: undefined };
  assert.deepEqual(nextClosure(unscheduled, kst("2027-01-01")), { date: "2027-01-13", confirmed: false });
  assert.equal(siteStatus(unscheduled, kst("2027-01-13")), "오늘 정기휴무 예정");
});

test("네스트동물의료센터의 휴게 시작·재개·마감 경계를 분 단위로 적용한다", () => {
  const vet = site("vet-nest");
  for (const [time, tone, text] of [
    ["12:29", "open", "진료 13:00까지"],
    ["12:30", "soon", "진료 13:00까지"],
    ["13:00", "later", "휴게 중 · 14:00 재개"],
    ["14:00", "open", "진료 22:00까지"],
    ["22:00", "closed", "오늘 진료 종료"],
  ]) assert.deepEqual(siteActivity(vet, kst("2027-01-04", time)), { tone, text }, time);
});

test("동물병원 명절 휴진과 대체공휴일 진료를 구분한다", () => {
  const vet = site("vet-miso");
  for (const date of ["2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08"]) {
    assert.equal(siteStatus(vet, kst(date)), "오늘 휴진", date);
  }
  assert.equal(siteStatus(vet, kst("2027-02-09")), "진료 17:00까지");
  assert.equal(siteStatus(site("vet-meongnyang"), kst("2027-01-03")), "오늘 휴진");
});

test("한 날짜만 공지된 GS더프레시 휴점은 같은 달 전체나 이후 수요일에 확대하지 않는다", () => {
  const sky = load("../src/lib/map/local-groceries.json").find(item => item.id === "gs-fresh-sky");
  const at = date => new Date(date+"T12:00:00+09:00");
  assert.equal(siteStatus(sky,at("2026-12-23")), "오늘 휴점 예정");
  assert.equal(siteSchedule(sky,at("2026-12-23")).confirmed, false);
  assert.deepEqual(nextClosure(sky,at("2026-12-22")), {date:"2026-12-23",confirmed:false});
  for (const date of ["2026-12-22","2026-12-30","2027-01-13"]) assert.equal(siteStatus(sky,at(date)), "영업 23:00까지");
  assert.equal(siteStatus(sky,at("2027-01-01")), "");
  assert.equal(nextClosure(sky,at("2026-12-24")), null);
});

test("#55 오산시 장보기 지점은 같은 상호라도 주소와 좌표로 구분한다", () => {
  const stores = load("../data/stores.json").rows;
  const sellers = load("../src/lib/bag-stores.json").rows;
  const groceries = sites.filter(s => s.model === "mart" || s.model === "grocery");
  for (const [id,name,road] of [
    ["no-brand-sucheong","노브랜드오산","오산대역로 214"],
    ["jinro-gwol","진로마트D.C아울렛","궐리사로 67"],
    ["hyeongje-nueup","형제농산물마트","수목원로49번길 33"],
    ["hansalim-osan","한살림경기서남부오산매장","경기대로 278"],
  ]) {
    const item = site(id);
    assert.equal(item.model, "grocery");
    assert.equal(item.address, "경기도 오산시 " + road);
    assert.equal(item.referenceDate, "2026-09-30");
    assert.ok(stores.some(([n,kind,lat,lon])=>n===name && kind==="소매" &&
      Math.abs(lat-item.lat)<0.000006 && Math.abs(lon-item.lon)<0.000006));
    assert.equal(groceries.filter(s => s.address.split(" (")[0] === item.address).length,1);
    if (id !== "no-brand-sucheong") {
      assert.ok(sellers.some(s=>s.road === item.address));
      assert.equal(siteActivity(item,kst("2026-12-31")).tone,"unknown");
    }
  }
  assert.equal(groceries.filter(s=>s.id.startsWith("nmart-")).length,4);
  assert.equal(site("market-dawon").address.split(" (")[0],"경기도 오산시 동부대로 384");
  const sucheong = site("no-brand-sucheong");
  assert.equal(site("no-brand-geumam").address,"경기도 오산시 문헌공로 9");
  assert.equal(siteStatus(sucheong,kst("2026-12-31","09:59")),"10:00 영업 시작");
  assert.equal(siteStatus(sucheong,kst("2026-12-31","10:00")),"영업 22:00까지");
  assert.equal(siteActivity(sucheong,kst("2027-01-01")).tone,"unknown");
  for (const date of ["2027-01-13","2027-01-27"]) assert.equal(siteStatus(sucheong,kst(date)),"오늘 휴점");
});

test("오산 다이소 6곳은 고정 가능한 별개 목적지이며 같은 주소의 두 지점은 기존 건물을 쓴다", () => {
  const { daisoTenants, daisoStores } = load("../src/lib/map/daiso");
  assert.equal(daisoStores.length,6);
  assert.deepEqual([...daisoTenants.keys()].sort(), ["callmart","homeplus-osan"]);
  assert.equal(new Set(sites.map(s=>s.id)).size,sites.length);
  assert.equal(new Set(daisoStores.map(s=>s.name)).size,6);
  for (const s of daisoStores) {
    assert.ok(sites.includes(s));
    assert.match(s.address,/^경기도 오산시 /);
    assert.match(s.checkedAt,/^\d{4}-\d\d-\d\d$/);
    assert.equal(s.checkedAt,s.coordDate);
    assert.equal(s.coordSource,"https://www.daiso.co.kr/cs/shop");
    assert.equal(s.hoursSource,s.coordSource);
    assert.ok(s.lat>37.11 && s.lat<37.21 && s.lon>127.02 && s.lon<127.11);
    if (s.daiso.hostId) {
      const host=sites.find(shop=>shop.id===s.daiso.hostId);
      assert.equal(daisoTenants.get(host.id),s);
      assert.equal(s.address.split(" (")[0],host.address.split(" (")[0]);
      assert.ok(Math.hypot(host.lat-s.lat,host.lon-s.lon)<.00003);
      assert.equal(s.daiso.floors,"1");
    } else assert.equal(s.daiso.floors,s.id==="daiso-gwol"?"1~2":"1~3");
  }
});

test("다이소의 지점별 개점 시각과 마감, 공휴일, 입점 마트 휴무 예정이 섞이지 않는다", () => {
  const stores=sites.filter(s=>s.model==="daiso");
  const tone=(s,time)=>siteActivity(s,kst("2027-01-02",time)).tone;
  for(const s of stores) {
    assert.equal(tone(s,"08:59"),"later");
    assert.equal(tone(s,"09:00"),s.id==="daiso-nongmin"?"open":"later");
    assert.equal(tone(s,"09:30"),["daiso-gwol","daiso-nongmin"].includes(s.id)?"open":"later");
    assert.equal(tone(s,"10:00"),"open");
    assert.equal(tone(s,"21:59"),"soon");
    assert.equal(tone(s,"22:00"),"closed");
    assert.equal(siteStatus(s,kst("2027-01-01")),"");
    const jan=siteSchedule(s,kst("2027-01-13"));
    assert.equal(jan.closed,s.id==="daiso-homeplus");
    if (jan.closed) assert.equal(jan.reason,"정기휴무 예정");
    assert.equal(siteSchedule(s,kst("2027-01-20")).hours,s.hours);
  }
});
