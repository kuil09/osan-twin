import assert from "node:assert/strict";
import test from "node:test";
import {activeMerchant,readRegister} from "../src/lib/live/osaek-register.ts";
import {checkStoreList,directoryEntry,makeStoreList} from "../src/lib/live/osaek-directory.ts";
import {haversineM} from "../src/lib/format.ts";

const row = {
  SIGUN_NM:"오산시", CMPNM_NM:"한빛가게", REFINE_ROADNM_ADDR:"경기도 오산시 경기대로 99-17, 101동 202호",
  LEAD_TAX_MAN_STATE:"계속사업자", LEAD_TAX_MAN_STATE_CD:"01", CLSBIZ_DAY:null,
  INDUTYPE_NM:"편의점", REFINE_LOTNO_ADDR:"경기도 오산시 원동 250-5", FRCS_NO:"not-public",
  BIZREGNO:"private", REFINE_WGS84_LAT:"37.13", REFINE_WGS84_LOGT:"127.07",
};
const point={lat:37.13,lon:127.07,dong:"대원1동"};
const entry=(change={})=>directoryEntry({...row,...change},activeMerchant);
const present={name:"한빛가게",address:"경기대로 99-17",industry:"편의점",legal:"원동",point};
const known=[{road:"경기대로 99-17",lot:"원동 250-5",...point}];
const build=(entries,addresses=known)=>makeStoreList(entries,addresses,
  (x,y)=>x>127.04 && x<127.12 && y>37.09 && y<37.20 ? "대원1동" : "",haversineM);

test("오색전은 주소에서 건물까지만 남기고 식별번호·호실·연락처를 반환하지 않는다",()=>{
  assert.deepEqual(build([entry()]),[present]);
  assert.equal(entry({CMPNM_NM:"연락처 010-1234-5678"}),undefined);
  assert.equal(entry({REFINE_ROADNM_ADDR:"경기도 오산시 경기대로 99 - 17"}),undefined);
  assert.equal(entry({INDUTYPE_NM:"사업 123-45-12345"}).industry,"");
  assert.equal(entry({REFINE_LOTNO_ADDR:"경기도 화성시 봉담읍 1"}).legal,"");
  assert.throws(()=>directoryEntry({
      SIGUN_NM:"오산시", CMPNM_NM:"가게", REFINE_ROADNM_ADDR:"경기도 오산시 경기대로 1",
      LEAD_TAX_MAN_STATE:"계속사업자", LEAD_TAX_MAN_STATE_CD:"01", CLSBIZ_DAY:null,
    },activeMerchant),/열/);
  for (const change of [{CLSBIZ_DAY:"2025-01-01"},{LEAD_TAX_MAN_STATE_CD:"02"},
    {LEAD_TAX_MAN_STATE:"폐업자"},{SIGUN_NM:"의왕시"},{REFINE_ROADNM_ADDR:"경기도 화성시 경기대로 99-17"}])
    assert.equal(entry(change),undefined);
});

test("동일 상호·동일 건물의 복수 등록을 합치되 다른 지점과 다른 상호는 구분한다",()=>{
  const one=entry(), duplicate=entry({CMPNM_NM:"한빛 가게",REFINE_ROADNM_ADDR:"경기 오산시 경기대로 99-17, 303호"});
  const stores=build([one,duplicate,entry({CMPNM_NM:"한빛약국"}),entry({REFINE_ROADNM_ADDR:"경기 오산시 경기대로 99"})]);
  assert.equal(stores.length,3);
  assert.deepEqual(stores.find(s=>s.multiple),{...present,multiple:true});
  const conflict=build([one,entry({INDUTYPE_NM:"의원",REFINE_WGS84_LAT:37.131})])[0];
  assert.equal(conflict.industry,"");
  assert.equal(conflict.point,undefined);
});

test("오산 경계 밖·서로 다른 동·150m 초과 좌표는 거리를 지어내지 않는다",()=>{
  const missing=entry({REFINE_WGS84_LAT:null,REFINE_WGS84_LOGT:null});
  assert.deepEqual(build([missing]),[present]);
  assert.equal(build([missing],[])[0].point,undefined);
  assert.equal(build([entry({REFINE_WGS84_LAT:37.25})],[])[0].point,undefined);
  assert.equal(build([entry({REFINE_WGS84_LOGT:127.09})])[0].point,undefined);
  assert.equal(build([entry({REFINE_LOTNO_ADDR:"경기도 오산시 세교동 250-5"})])[0].point,undefined);
  assert.ok(build([entry({REFINE_WGS84_LOGT:127.07003})])[0].point);
});

test("정식 조회는 사용자 입력 없이 오산시 전체만 대조하고 변동·누락·작은 표본을 거부한다",async()=>{
  const options={project:r=>directoryEntry(r,activeMerchant)};
  const page=(rows,total=rows.length)=>Response.json({RegionMnyFacltStus:[
    {head:[{list_total_count:total},{RESULT:{CODE:"INFO-000"}}]},{row:rows},
  ]});
  const rows=Array.from({length:1000},(_,i)=>({...row,FRCS_NO:"private-"+i,CMPNM_NM:"공개"+i}));
  const first=await readRegister("mock",{...options,request:async (url,init)=>{
    assert.equal(url.pathname,"/RegionMnyFacltStus");
    assert.equal(init.cache,"no-store");
    assert.equal(init.redirect,"error");
    assert.deepEqual([...url.searchParams.keys()].sort(),["KEY","SIGUN_NM","Type","pIndex","pSize"]);
    return page([...rows.slice(0,10),{...row,LEAD_TAX_MAN_STATE_CD:"02"}]);
  }});
  assert.equal(first.count,11);assert.equal(first.active.length,10);
  assert.doesNotMatch(JSON.stringify(first),/mock|private|BIZREGNO|FRCS_NO|202호/);
  await assert.rejects(readRegister("mock",{...options,request:async()=>page(rows.slice(0,5))}),/불완전/);
  await assert.rejects(readRegister("mock",{...options,request:async url=>url.searchParams.get("pIndex")==="1"?
    page(rows,1001):page([{...rows[0],INDUTYPE_NM:"수학학원"}],1001)}),/바뀌었/);
  await assert.rejects(readRegister("mock",{...options,request:async()=>{throw Error("mock")}}),err=>!err.message.includes("mock"));
  assert.throws(()=>checkStoreList({asOf:"2027-01-01",registrations:7000,items:build([entry()])}),/대조/);
  assert.throws(()=>checkStoreList({asOf:"2027-01-01",registrations:7000,items:Array(7000).fill(present)}),/대조/);
});

test("제한 업종은 병합 전에 제외하고 구분기호·전각 문자가 있는 연락처는 공개하지 않는다",()=>{
  const excluded=["일반상품권","유흥주점","단란주점/단란주점"].map(INDUTYPE_NM=>entry({INDUTYPE_NM}));
  assert.deepEqual(build(excluded),[]);
  assert.deepEqual(build([entry(),...excluded]),[present]);
  for (const marker of ["(010) 0000-0000","０１０）００００－００００","000/00/00000"]) {
    assert.equal(entry({CMPNM_NM:"검증 "+marker}),undefined);
    assert.equal(entry({INDUTYPE_NM:"예시 "+marker}).industry,"");
  }
});
