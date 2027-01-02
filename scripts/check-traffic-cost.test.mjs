// No network or provider keys. Exercise the clock and public-input boundaries.
import assert from "node:assert/strict";
import {test} from "node:test";
import {registerHooks} from "node:module";

const src = new URL("../src/",import.meta.url);
registerHooks({resolve(id,ctx,next){
  if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
  if (id==="next/server")return {shortCircuit:true,url:"data:text/javascript,export const NextResponse=Response;export const after=()=>{throw Error('unexpected job')}"};
  if (id==="@/lib/live/local-refresh") return {shortCircuit:true,url:"data:text/javascript,export function refreshedNotices(){return []}"};
  if (id.startsWith("@/") || id.startsWith(".")) {
    const path=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if (id.endsWith(".json"))return {shortCircuit:true,url:path.href,importAttributes:{type:"json"}};
    return next(path.href+".ts",ctx);
  }
  return next(id,ctx);
}});
const {readShipped}=await import("../src/lib/incoming.ts");
const {atLocalMinute,nearbyHighlights,onScheduleMinute}=await import("../src/lib/live/schedule-clock.ts");

test("only immutable shipped inputs are shared across concurrent neighborhood lookups",async()=>{
  const pending=Array.from({length:100},()=>readShipped("clinics.json"));
  assert.equal(new Set(pending).size,1);
  const data=await pending[0];
  assert.ok(Object.isFrozen(data.items[0].hours));
  const {nearbyAround}=await import("../src/lib/nearby.ts");
  const [a,b,c]=await Promise.all([
    nearbyAround(37.1498,127.0772), nearbyAround(37.179,127.046),nearbyAround(37.1498,127.0772),
  ]);
  assert.notEqual(a,c);
  assert.notEqual(a.places,c.places);
  assert.notEqual(a.stop.station_id,b.stop.station_id);
  assert.deepEqual(a.places.map(p=>p.id),c.places.map(p=>p.id));
  assert.equal(await readShipped("clinics.json"),data);
});

test("the local minute switches KST, holiday, overnight, lunch, closing and unknown hours",()=>{
  const at=stamp=>new Date("2027-01-"+stamp+"+09:00");
  const clinic={name:"의원",kind:"clinic",hours:{5:"0900-1900",6:"0900-1700",holiday:null},breaks:{6:"1200-1300"}};
  assert.equal(atLocalMinute(clinic,at("01T10:00")).activity.text,"오늘 휴진");
  assert.equal(atLocalMinute(clinic,at("02T11:59")).closes_at,"12:00");
  assert.equal(atLocalMinute(clinic,at("02T12:00")).open,false);
  assert.equal(atLocalMinute(clinic,at("02T13:00")).open,true);
  assert.equal(atLocalMinute(clinic,at("02T16:30")).closing_soon,true);
  assert.equal(atLocalMinute(clinic,at("02T17:00")).open,false);
  assert.equal(atLocalMinute(clinic,at("03T11:00")).open,null);
  assert.equal(atLocalMinute({...clinic,hours:{6:"2000-0200"}},at("03T01:59")).open,true);
  const branch={name:"소리울도서관",kind:"library",hours:{6:"0000-2400"}};
  assert.notEqual(atLocalMinute(branch,at("02T02:00")).open,true);
  assert.deepEqual(nearbyHighlights([{open:false,kind:"clinic"},{open:true,kind:"pharmacy"}]),[{open:true,kind:"pharmacy"}]);
});

test("minute updates stop while hidden and catch up exactly once without fetching",t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.parse("2027-01-02T11:59:59+09:00")});
  globalThis.window=globalThis;
  globalThis.document=Object.assign(new EventTarget(),{hidden:false});
  t.after(()=>{delete globalThis.window;delete globalThis.document});
  const calls=t.mock.method(globalThis,"fetch",()=>assert.fail("network"));
  let count=0;
  const stop=onScheduleMinute(()=>count++);
  t.mock.timers.tick(999);assert.equal(count,0);
  t.mock.timers.tick(1);assert.equal(count,1);
  const visible=show=>{document.hidden=!show;document.dispatchEvent(new Event("visibilitychange"));};
  visible(false);t.mock.timers.tick(600_000);assert.equal(count,1);
  visible(true);visible(true);assert.equal(count,2);
  stop();t.mock.timers.tick(60_000);assert.equal(count,2);
  assert.equal(calls.mock.callCount(),0);
});

test("noncanonical city feed URLs never reach the provider or schedule a refresh",async t=>{
  const calls=t.mock.method(globalThis,"fetch",()=>assert.fail("network"));
  for(const name of ["places","traffic","live","local-posts","place-videos","place-videos/players","feeds"]) {
    const {GET}=await import("../src/app/api/"+name+"/route.ts");
    for (const query of ["?extra=1","?only=water&only=water"]) {
      const res=await GET(new Request("https://example.invalid/api/"+name+query));
      assert.equal(res.status,400,name);
      assert.equal(res.headers.get("cache-control"),"no-store");
    }
  }
  assert.equal(calls.mock.callCount(),0);
});
