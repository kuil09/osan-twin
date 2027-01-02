// node --experimental-strip-types --test scripts/check-home-health.test.mjs
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {test} from "node:test";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href) || (!id.startsWith(".")&&!id.startsWith("@/"))) return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+(url.href.endsWith(".ts")?"":".ts"),ctx);
  }
});
const {currentMedicalPlace,homeHealth,mergeMedicalBatch,healthTime,healthSummary}=await import("../src/lib/home-health.ts");
const home={lat:37.15,lon:127.07};
const old="2027-01-01T09:00:00+09:00", current="2027-01-02T09:00:00+09:00";
const clinic={...home,kind:"clinic",id:"same",name:"의원",addr:"옛 주소",dist_m:0,tel:"의원 연락처",
  checked_at:old,open:true,closing_soon:false,closes_at:"20:00",hours:{"6":"0900-2000"}};
const pharmacy={...clinic,kind:"pharmacy",name:"약국"};
const moved={...clinic,addr:"변경 주소",lon:127.09,hours:{"6":"1000-1400"},checked_at:current,shareable:false};
const other={...clinic,id:"other",name:"다른 의원",checked_at:current};
const library={...clinic,kind:"library",name:"도서관"};
const near=[clinic,pharmacy,library];

test("처음 명부가 없으면 주변 자료를 쓰고 종류별 전체 명부가 오면 이사한 기관을 반경에서 제외한다",()=>{
  assert.deepEqual(homeHealth(home,null,near),[clinic,pharmacy]);
  assert.equal(currentMedicalPlace(clinic,null),clinic);
  const list={items:[moved,other]};
  assert.deepEqual(homeHealth(home,list,near),[pharmacy,other]);
  const detail=currentMedicalPlace(clinic,list,home);
  assert.ok(detail.dist_m>900);
  assert.equal(detail.addr,moved.addr);
  assert.equal(detail.hours,moved.hours);
  assert.equal(detail.checked_at,current);
  assert.equal(detail.shareable,false);
  assert.equal(currentMedicalPlace(clinic,list).dist_m,null);
  assert.equal(currentMedicalPlace(pharmacy,list,home),pharmacy);
  assert.equal(currentMedicalPlace(library,list,home),library);
});

test("최근 수집일은 응답 생성일과 별개이며 한쪽 명부만 교체할 수 있다",()=>{
  const first={items:[other,pharmacy]};
  const newPharmacy={...pharmacy,checked_at:current};
  const next=mergeMedicalBatch(first,{items:[clinic,newPharmacy],generated_at:"2027-01-03T06:00:00Z"},new Date("2027-01-02T20:30:00+09:00"));
  assert.equal(currentMedicalPlace(clinic,next,home),null);
  assert.deepEqual(currentMedicalPlace(pharmacy,next,home),newPharmacy);
  const rows=homeHealth(home,next,near);
  assert.deepEqual(rows.map(row=>row.id),[other.id,newPharmacy.id]);
  assert.equal(rows[0].checked_at,current);
  assert.equal(rows[0].open,false);
  assert.equal(rows[0].activity.tone,"closed");
  const minute=mergeMedicalBatch(next,{items:[other,{...newPharmacy,open:false}]});
  assert.equal(currentMedicalPlace(pharmacy,minute,home).open,false);
});

test("주변 재조회·선택 복원·일시 장애 때 삭제한 기관을 다시 노출하지 않는다",()=>{
  const latest={items:[moved,pharmacy,library]};
  const unavailable=mergeMedicalBatch(latest,{items:[library]});
  const retained=currentMedicalPlace(clinic,unavailable,home);
  assert.equal(retained.addr,moved.addr);
  assert.equal(retained.shareable,false);
  assert.equal(retained.open,null);
  assert.equal(retained.tel,"");
  assert.equal(retained.hours,undefined);
  assert.equal(retained.activity.text,"");
  assert.equal(unavailable.items.find(p=>p.kind==="library").tel,library.tel);
  assert.equal(healthTime(retained,new Date(current),false).available,false);
  assert.equal(healthSummary(homeHealth(home,unavailable,near),new Date(current),false),"집 근처 위치와 운영시간");
  assert.equal(healthSummary(homeHealth(home,latest,near),new Date(current),false),"영업 중 1곳");
  const deleted=mergeMedicalBatch(unavailable,{items:[other,pharmacy]});
  for (const batch of [deleted,mergeMedicalBatch(deleted,null)]) {
    assert.equal(currentMedicalPlace(moved,batch,home),null);
    assert.equal(homeHealth(home,batch,near).some(p=>p.kind==="clinic"&&p.id===clinic.id),false);
  }
  assert.equal(currentMedicalPlace(pharmacy,deleted,home).name,pharmacy.name);
});

test("같은 식별자를 가진 약국·의원이 함께 보이고 독립적으로 교체되며 일시 장애 후 정상 응답으로 복구한다",()=>{
  const list={items:[clinic,pharmacy]};
  assert.deepEqual(homeHealth(home,list,near).map(p=>p.kind),["clinic","pharmacy"]);
  const offline=mergeMedicalBatch(list,null);
  assert.ok(offline.items.every(p=>p.shareable===false && !p.tel && !p.hours && p.open===null));
  const next={items:[moved,pharmacy]};
  const restored=mergeMedicalBatch(offline,next);
  assert.equal(currentMedicalPlace(clinic,restored,home).addr,moved.addr);
  assert.equal(currentMedicalPlace(pharmacy,restored,home).shareable,undefined);
  assert.equal(currentMedicalPlace(pharmacy,restored,home).tel,pharmacy.tel);
  const stale=mergeMedicalBatch(restored,{items:[{...clinic,checked_at:""},pharmacy]});
  assert.equal(currentMedicalPlace(clinic,stale,home).addr,moved.addr);
});
