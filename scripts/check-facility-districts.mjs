import { createHash } from "node:crypto";
import assert from "node:assert/strict";

function inside(ring, [x,y]) {
  let yes = false;
  let [a,b] = ring.at(-1);
  for (const [c,d] of ring) {
    if ((b>y)!==(d>y) && x<a+(y-b)*(c-a)/(d-b)) yes=!yes;
    a=c;
    b=d;
  }
  return yes;
}

export function districtOf(areas, point) {
  const matches = areas.filter(area=>area.geometry.coordinates.some(([outer,...holes])=>
    inside(outer,point) && !holes.some(hole=>inside(hole,point))));
  assert.ok(matches.length<=1,"행정동 도형 중첩");
  return matches[0]?.properties.name;
}

const scope=new Set(["factory","sports_facility","indoor_playground","realtor","indoor_air_facility","goodprice_store"]);
const method=new Set(["road_interpolated","low_precision_centroid","exact_road_match"]);
const files=["data/facilities.geojson","src/lib/home-addresses.json","src/lib/map/district-boundaries.json"];

export function districtSections(read) {
  const review=JSON.parse(read("src/lib/map/facility-review.json"));
  assert.deepEqual(Object.keys(review.inputs).sort(),[...files].sort(),"행정동 교차검증 입력");
  const [facilities, home, areas]=files.map(path=>{
    const text=read(path);
    assert.equal(createHash("sha256").update(text).digest("hex"),review.inputs[path],
      path+" 변경 · 원본에서 scripts/build-facility-districts.py를 다시 실행하세요.");
    return JSON.parse(text);
  });
  const {changes,totals,addressBook,companies,checkedOn}=review;
  for(const stamp of [addressBook.month+"-01",companies.reference,checkedOn]) {
    assert.equal(new Date(stamp).toISOString().slice(0,10),stamp,"시설 검증 날짜");
    assert.ok(stamp<=checkedOn,"시설 기준일이 검증일보다 늦습니다.");
  }
  for(const hash of [addressBook.sha256,companies.projection]) assert.match(hash,/^[0-9a-f]{64}$/);
  assert.equal(review.total,facilities.features.length,"시설 위치 원장 길이");
  const overrides=new Map(changes.map(row=>[row.index,row]));
  assert.equal(overrides.size,changes.length,"시설 위치 재배정 중복");
  const homeKeys=new Set(home.rows.map(h=>[h.dong,h.lon,h.lat].join("|")));
  for(const row of changes) {
    const p=facilities.features[row.index]?.properties;
    assert.ok(p && scope.has(p.t) && method.has(p.cs) && p.t===row.kind, "시설 유형과 재배정 순서");
    assert.ok(p.hd!==row.dong || row.boundaryDong || row.point,"불필요한 덮어쓰기");
    if (row.point) {
      assert.ok(row.point.length===2 && row.point.every(Number.isFinite) && !row.boundaryDong);
      if(row.source==="gg_factory") assert.equal(row.kind,"factory");
      else {
        assert.equal(row.source,"address_book");
        assert.ok(homeKeys.has([row.dong,...row.point].join("|")),"주소 대표점 원본 누락");
      }
    } else assert.equal(row.source,undefined);
  }
  const checked={disagreements:0,outside:0,addressBased:0,changedDistricts:0,
    boundaryExceptions:0,gg_factory:0,address_book:0,supportsMap:0,supportsRecord:0};
  for(const [i,f] of facilities.features.entries()) {
    const before=f.properties;
    const row=overrides.get(i);
    if(scope.has(before.t)&&method.has(before.cs)) checked.addressBased++;
    const original=districtOf(areas.features,f.geometry.coordinates);
    if (!original) {
      assert.ok(!row && before.t==="cctv_official" && before.reference_date.startsWith("2020-"),"경계 밖 지점 확인");
      checked.outside++;
      continue;
    }
    if(original!==before.hd) {
      assert.ok(row && [before.hd,original].includes(row.dong),"원본과 경계가 다른 시설 근거 누락");
      checked.disagreements++;
      checked[row.dong===original ? "supportsMap" : "supportsRecord"]++;
    }
    if(!row) continue;
    const after=row.point ? districtOf(areas.features,row.point) : original;
    if(row.source) checked[row.source]++;
    if(row.dong!==before.hd) checked.changedDistricts++;
    if(row.boundaryDong) {
      assert.ok(after && after!==row.dong && row.boundaryDong===after && !row.point,"경계 예외 확인");
      checked.boundaryExceptions++;
    } else assert.equal(after,row.dong,"지도 대표점과 주소의 행정동이 다릅니다.");
  }
  for(const [name,n] of Object.entries(checked)) assert.equal(totals[name],n,"주소 대조 건수 "+name);
  assert.equal(totals.addressMatched+totals.noAddress,totals.addressBased);
  assert.ok(totals.gg_factory<=totals.companyMatches && totals.companyMatches<=companies.osan);
  return ["","### 주소와 행정동 재검토","",
    "[대조 결과](../src/lib/map/facility-review.json) · "+checkedOn+" 확인. "+
    "[도로명주소 한글](https://business.juso.go.kr/jst/jstAddressCuration) "+addressBook.month+" 오산시 "+
    addressBook.osan+"개 주소와 [공장등록 API](https://www.data.go.kr/data/15057023/openapi.do) "+
    companies.reference+" 기준 "+companies.osan+"행을 사용했다. [재현 절차](map-data.md#district-review)를 따른다.","",
    "- 원장 행정동과 지도 경계 불일치 "+totals.disagreements+"곳. 주소가 경계와 같은 곳 "+totals.supportsMap+
    "곳, 원장과 같은 곳 "+totals.supportsRecord+"곳. 경계 밖 보관 자료 "+totals.outside+"곳.",
    "- 대상 "+totals.addressBased+"곳 중 주소 일치 "+totals.addressMatched+"곳. 주소 대조 보류 "+totals.noAddress+
    "곳. 경기도 공장등록 명칭·주소·지점 대조 "+totals.companyMatches+"곳.",
    "- 교정 적용 "+changes.length+"행 중 행정동 변경 "+totals.changedDistricts+"곳, 공장 위치 "+
    totals.gg_factory+"곳, 주소록 대표점 "+totals.address_book+"곳. 행정동과 위치 집계는 중복될 수 있다. "+
    "경계와 다른 주소 기준 표기 "+totals.boundaryExceptions+"곳."];
}
