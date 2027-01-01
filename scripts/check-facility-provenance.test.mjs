import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appendProvenance, facilitySections, matchRows, rules } from "./facility-provenance.mjs";

const read=path=>JSON.parse(readFileSync(new URL("../"+path,import.meta.url)));
const snapshot=()=>({
  fileAudit:read("docs/osan-file-audit.json"),
  features:read("data/facilities.geojson").features, labels:read("data/manifest.json").ko_labels,
  catalog:read("src/lib/osan-catalog.json"), releases:read("docs/osan-releases.json"), proof:read("docs/facility-evidence.json"),
});
const point=[127.07,37.16];
const f=(t="factory",add={})=>({type:"Feature",geometry:{type:"Point",coordinates:point},
  properties:{t,ds:rules[t].ds,n:"낮 달",addr:"경기 오산시 예시로 1, 2층",cs:"source",...add}});
const row={name:"낮달",date:"2026-10-01",addresses:["예시로1,2층"]};

test("양쪽에서 명칭과 상세 주소가 유일할 때만 해당 행을 채택한다",()=>{
  const a=f(), b=f("factory",{addr:"예시동 123"});
  const twoAddresses={...row,addresses:[...row.addresses,"예시동123"]};
  const count=(left,right)=>matchRows("factory",left,right).matched.size;
  assert.equal(count([a],[{...row,name:row.name.normalize("NFD")}]),1);
  assert.equal(count([a],[{...row,addresses:["예시로1,3층"]}]),0);
  assert.equal(count([a],[{...row,addresses:["화성시 예시로1,2층"]}]),0);
  assert.equal(count([a],[{...row,name:"다른 이름"}]),0);
  assert.equal(count([a],[row,row]),0);
  assert.equal(count([a,f()],[row]),0);
  assert.equal(count([a,b],[twoAddresses]),0);
  assert.equal(count([a],[{...row,addresses:["예시로1,2층","예시로1,2층"]}]),1);
  assert.equal(count([f("factory",{addr:""})],[{...row,addresses:[""]}]),0);
  assert.throws(()=>count([a],[{...row,date:"2026-02-29"}]),/날짜/);
  assert.throws(()=>count([f("factory",{source_id:"1234"})],[row]),/출처/);
  assert.throws(()=>count([f("factory",{reference_date:"2026-10-02"})],[row]),/기준일/);
});

test("좌표가 있는 원본은 1m 이내이고 기존 근거가 원천 좌표여야 한다",()=>{
  const t="school_zone";
  const match=(xy,source="source")=>matchRows(t,[f(t,{cs:source})],[{...row,point:xy}]);
  assert.equal(match([127.070004,37.160004]).matched.size,1);
  for(const xy of [[127.07002,37.16],[37.16,127.07],[NaN,37.16],undefined])
    assert.throws(()=>match(xy),/좌표/);
  assert.throws(()=>match(point,"road_interpolated"),/좌표/);
  const pharmacy=f("pharmacy");
  assert.equal(matchRows("pharmacy",[pharmacy],[{...row,date:undefined,point}])
    .matched.get(pharmacy).reference_date,"2026-09-30");
});

test("버스 파일 수정일은 수집일을 대신하지 않고 같은 이름의 다른 방향을 허용하지 않는다",()=>{
  const t="bus_stop_molit";
  const stop=f(t,{sid:"GGB1",city:"경기도 오산시",source_release:"2026-11-09"});
  const actual={name:"낮 달",sid:"GGB1",mno:"0",city:"경기도 오산시",date:"2026-10-24",point};
  const match=extra=>matchRows(t,[stop],[{...actual,...extra}]).matched;
  assert.equal(match({}).get(stop).reference_date,actual.date);
  assert.equal(match({sid:"GGB2"}).size,0);
  for (const fields of [{mno:"2"},{city:"경기도 화성시"},{name:"다른 역"},{date:undefined}])
    assert.throws(()=>match(fields));
});

test("원장 갱신은 수치 표기·주소 등의 기존 값을 바꾸거나 임의 필드를 넣을 수 없다",()=>{
  const text=JSON.stringify({features:[f()]}).replace("127.07","127.070000");
  const next=f("factory",{source_id:"15033599",reference_date:"2026-06-30"});
  const enriched=appendProvenance(text,[next]);
  assert.match(enriched,/127\.070000/);
  assert.equal(appendProvenance(enriched,[next]),enriched);
  assert.throws(()=>appendProvenance(text,[f("factory",{n:"다른 이름"})]),/기존 시설/);
  assert.throws(()=>appendProvenance(text,[f("factory",{contact:"private"})]),/미등록/);
});

test("문서와 실제 대조 결과가 연결되고 지점·기준일·출처 변조는 다시 생성해도 통과하지 않는다",()=>{
  const current=snapshot();
  const doc=facilitySections(current).join("\n");
  assert.match(doc,/원장 2983개 지점/);
  assert.match(doc,/시설 자료 기준일 2955곳, 위치 시점만 있는 곳 25곳, 두 시점 모두 보류 3곳/);
  assert.match(doc,/복수 후보 3/);
  assert.match(doc,/원본 32종 중 17종/);
  for(const t of ["school_zone","pharmacy","bus_stop_molit","kindergarten","sports_facility"]) {
    const sample=snapshot();
    const item=sample.features.find(a=>a.properties.t===t);
    item.properties.reference_date="2026-01-01";
    assert.throws(()=>facilitySections(sample),/기준일|대조/);
  }
  const changed=snapshot();
  changed.features.find(a=>a.properties.t==="parking_lot").geometry.coordinates[0]+=0.00001;
  assert.throws(()=>facilitySections(changed),/대조 근거/);
  const bad=snapshot();
  bad.features[0].properties.ds="invalid";
  assert.throws(()=>facilitySections(bad),/원본·유형/);
  for (const patch of [{api:"https://example.com/1"},{url:"http://test"},{updated:"2026-04-31"},{count:0}]) {
    const s=snapshot();
    Object.assign(s.catalog.items[0],patch);
    assert.throws(()=>facilitySections(s));
  }
});

test("열람 자료 한 건이 바뀌어도 가공 결과를 공식 파일과 다시 대조한다",()=>{
  const sample=snapshot();
  const charge=sample.catalog.items.find(i=>i.id==="15097803");
  charge.rows[0][1]="변경된 가격";
  assert.throws(()=>facilitySections(sample),/15097803 공식 CSV와 가공 행 재대조/);
});
