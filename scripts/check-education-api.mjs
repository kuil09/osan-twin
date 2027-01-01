// Read-only public API verification on a configured server. Default = 4 schools.
import assert from "node:assert/strict";
import directory from "../src/lib/school-directory.json" with {type:"json"};
const host = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost","127.0.0.1"].includes(host.hostname) || host.origin==="https://osan-twin.vercel.app");
const all=process.argv.includes("--all");
const schools=directory.schools.filter(s=>all || ["운암초등학교","오산원일중학교","경기오산소프트웨어고등학교","성심학교"].includes(s.name));
assert.equal(schools.length,all?directory.schools.length:4);
const stats={};
let failures=0;
async function request(path) {
  const res=await fetch(new URL(path,host),{redirect:"error",signal:AbortSignal.timeout(20000)});
  if (!res.ok) throw Error("HTTP "+res.status);
  const text=await res.text();
  if (/serviceKey=|[?&]KEY=|(?:01[016789]-\d{3,4}-\d{4})|REPRSNTV_NM|EVENT_CNTNT|FA_TELNO/.test(text))
    throw Error("공개 항목 검토 필요");
  return JSON.parse(text);
}
function count(name) { stats[name]=(stats[name]??0)+1; }
async function checkOne(label,school,path,read) {
  try {
    const data=await request("/api/"+path);
    if(data.source!=="neis") throw Error("나이스 자료 연결 필요");
    count(label+(read(data)?"_published":"_empty"));
  } catch(e) {
    failures++;
    console.error(label,school.code,/^(HTTP \d+|공개 항목 검토 필요|나이스 자료 연결 필요)$/.test(e.message) ? e.message : "연결·구조 대조 필요");
  }
}
async function one(school) {
  const code=school.code;
  await checkOne("menu",school,"school-meals?school="+code,d=>{
    assert.ok(Array.isArray(d.today) && Array.isArray(d.next));
    return d.today.length+d.next.length;
  });
  await checkOne("calendar",school,"school-calendar?school="+code,d=>{
    assert.ok(d.items.every(s=>s.start>=d.from && s.end<=d.to && s.start<=s.end && s.title && Array.isArray(s.grades)));
    return d.items.length;
  });
  for(const week of [0,1]) await checkOne("week"+week,school,"school-classes?school="+code+"&week="+week,d=>{
    if (!Array.isArray(d.classes))count("class_failure");
    if (school.kind==="고등학교" && !Array.isArray(d.majors))count("major_failure");
    if (!Array.isArray(d.timetables))count("timetable_failure");
    assert.ok(Array.isArray(d.classes) && Array.isArray(d.timetables) &&
      (school.kind!=="고등학교" || Array.isArray(d.majors)));
    assert.ok(d.timetables.every(t=>t.periods.every(p=>p.date>=d.from && p.date<=d.to && p.period>0)));
    if (d.timetables.length && !d.timetables.some(t=>t.periods.some(p=>p.subject))) count("week"+week+"_periods_only");
    return d.timetables.length;
  });
}
for(let i=0;i<schools.length;i+=2) await Promise.all(schools.slice(i,i+2).map(one));
console.log("학교",schools.length,stats,"실패",failures);
const directoryFeed=await request("/api/academies");
const rows=directoryFeed.items;
console.log("학원·교습소",directoryFeed.asOf,"저장본",directoryFeed.stale,"기관",rows.length,
  "금액 제공",rows.filter(a=>a.fees?.length).length,"위치",rows.filter(a=>a.site).length);
assert.equal(directoryFeed.stale,false);
assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
assert.ok(rows.length && rows.every(x=>x.address.startsWith("경기도 오산시 ")));
assert.equal(failures,0);
