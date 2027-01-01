// node --experimental-strip-types --test scripts/check-works.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {activeWorks,works,workAt,workSites,worksCheckedAt,pastWork,replacedWorkIds} from "../src/lib/map/works.ts";
import {workModel} from "../src/lib/map/work-model.ts";
import {civicPlaces} from "../src/lib/map/civic-places.ts";

test("공사 지점·근거와 교체 대상이 중복되지 않는다",()=>{
  assert.equal(new Set(works.map(w=>w.name)).size,works.length);
  assert.equal(new Set(workSites.map(s=>s.id)).size,workSites.length);
  const old=works.flatMap(w=>w.replaces || []);
  assert.equal(new Set(old).size,old.length);
  const all=activeWorks(worksCheckedAt);
  assert.ok(all.length>=11);
  assert.ok(all.filter(w=>w.work.kind==="도로").length>=5);
  for(const w of works) {
    assert.ok(w.asOf<=worksCheckedAt && w.asOf<=w.reviewBy);
    assert.equal(new URL(w.url).protocol,"https:");
    if(w.extraSource) assert.equal(new URL(w.extraSource).protocol,"https:");
    if(w.kind==="시설") {
      assert.ok(!w.point);
      assert.ok(w.starts && w.ends && w.starts<=w.ends);
      if(w.name.endsWith("학교")) assert.ok(civicPlaces.some(([k,n])=>k==="school" && n===w.name));
    } else {
      const {lat,lon,note,checkedAt}=workSites.find(s=>s.name===w.name);
      assert.ok(lat>37.09 && lat<37.21 && lon>126.98 && lon<127.13);
      assert.equal(checkedAt,worksCheckedAt);
      assert.equal(note,"");
    }
    assert.equal(workAt(w.name,"2025-01-01"),undefined);
    const after=new Date(Date.parse(w.reviewBy)+86400000).toISOString().slice(0,10);
    assert.equal(workAt(w.name,after),undefined);
    assert.equal(pastWork(w.name,after),w);
    if(w.replaces) assert.ok(replacedWorkIds.has(w.replaces));
  }
});
test("임시 개통과 공사를 구분하고 휴관은 공사 기간에만 표시한다",()=>{
  assert.equal(workAt("서부로 가장교차로","2027-01-10").label,"재시공 예정");
  assert.equal(workAt("지곶동~금암동","2027-01-10").label,"일부 개통");
  assert.equal(workAt("대원지하차도","2027-01-10").label,"공사 중");
  assert.equal(workAt("대원지하차도","2028-01-10"),undefined);
  assert.equal(workAt("오산오색문화체육센터","2027-01-17").planned,true);
  assert.equal(workAt("오산오색문화체육센터","2027-01-18").planned,false);
  assert.equal(workAt("원동초 스포츠센터","2027-01-31").planned,false);
  assert.equal(workAt("원동초 스포츠센터","2027-02-01"),undefined);
  assert.equal(workAt("매홀중학교","2027-02-27"),undefined);
  assert.equal(workAt("매홀중학교","2027-01-05").planned,true);
  assert.deepEqual(activeWorks("2030-01-01"),[]);
});
test("예정지·굴착기·타워크레인을 서로 다른 제한된 크기의 인스턴스로 그린다",()=>{
  const models=[[true,true],[true,false],[false,false]].map(([road,plan])=>{
    const pieces=[];
    const add=(...p)=>pieces.push(p);
    workModel(road,plan,add,add,add);
    for(const p of pieces) {
      assert.ok(p.every(Number.isFinite));
      for(const d of p.slice(3,6)) assert.ok(d>0 && d<=200);
    }
    return pieces.length;
  });
  assert.equal(new Set(models).size,3);
});
