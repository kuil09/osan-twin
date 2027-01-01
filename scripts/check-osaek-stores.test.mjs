import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { prepareReview, serialize, verifyDirectory } from "./import-osaek-directory.mjs";
import { datedReview, reviewDirectory, singleIndustry } from "../src/lib/live/osaek-directory.ts";
import { haversineM } from "../src/lib/format.ts";
import { chooseStore, filterStores, indexStores, initialFilter, payCategories, payCategory, payKey } from "../src/lib/osaek-search.ts";

const file=readFileSync(new URL("../src/lib/live/osaek-reviewed.json",import.meta.url),"utf8");
const feed=JSON.parse(file);
const store=(name,industry,address,lat=37.14)=>({
  name,industry,address,legal:"원동",point:{lat,lon:127.074,dong:"대원1동"},
});

test("공개본은 다시 대조해도 동일하고, 명부·위치·단지의 공개 범위를 지킨다",()=>{
  assert.equal(serialize(prepareReview(feed)),file);
  const stores=feed.items;
  assert.equal(new Set(stores.map(payKey)).size,stores.length);
  assert.ok(stores.some(r=>r.point?.complex));
  assert.ok(stores.every(r=>payCategories.includes(payCategory(r.industry))));
  const first=stores.find(r=>r.point);
  for (const illegal of [
    {...first,FRCS_NO:11}, {...first,name:"test@example.com"},
    {...first,address:"오산로 20 111동 302호"},
    {...first,point:{...first.point,lat:36}},
    {...first,point:{...first.point,complex:"다른 단지"}},
    {...first,multiple:false},
  ]) {
    assert.throws(()=>verifyDirectory({...feed,items:[illegal,...stores]}));
  }
  assert.throws(()=>verifyDirectory({...feed,items:[first,first,...stores]}));
  assert.throws(()=>verifyDirectory({...feed,asOf:"2027-02-29"}));
});

test("단지 중심은 점포 위치가 비어 있고 주소·법정동·행정동이 모두 일치할 때만 쓴다",()=>{
  const item=store("예시가게","편의점","예시로 1234");
  const apt={address:"예시로 1234",name:"예시단지",beopjeong_dong:item.legal,
    haengjeong_dong:"대원1동",lat:37.141,lon:127.074,coord_source:"exact_road_match"};
  const chosen=(point,c)=>reviewDirectory({...feed,items:[{...item,point},...feed.items]},[c],()=>"대원1동").items[0];
  assert.equal(chosen(undefined,apt).point.complex,apt.name);
  assert.deepEqual(chosen(item.point,apt).point,item.point);
  for(const override of [{coord_source:"estimated"},{beopjeong_dong:"오산동"},{haengjeong_dong:"대원2동"},{address:"예시로 123"}]) {
    assert.equal(chosen(undefined,{...apt,...override}).point,undefined);
  }
});

test("가맹점 공개본은 미래·만료 조회를 쓰지 않으며 조회일을 새로 쓰지 않는다",()=>{
  const source={...feed,asOf:"2027-01-01"};
  assert.equal(datedReview(source,"2026-12-31"),undefined);
  assert.equal(datedReview(source,"2027-01-01"),source);
  assert.equal(datedReview(source,"2027-01-31").asOf,"2027-01-01");
  assert.equal(datedReview(source,"2027-02-01"),undefined);
  assert.equal(singleIndustry("편의점/편의점"),"편의점");
  assert.equal(singleIndustry("오락실/PC방"),"오락실/PC방");
  assert.equal(singleIndustry("오락실/PC방/오락실/PC방"),"오락실/PC방");
  const restricted=["단란주점","유흥주점","일반상품권"].map(type=>store("제외",type,"길 1"));
  restricted.push(store("제외(상품권)","기타","길 2"));
  assert.equal(reviewDirectory({...feed,items:[...restricted,...feed.items]},[],()=>"").items.length,feed.items.length);
});

const list=[
  store("예시 한의원","한의원","경기대로 107"),
  store("한결약국","약국","경기대로 107"),
  store("지에스25 오산점","편의점","예시길 1-2"),
  store("씨유원동","편의점","예시길 1-5"),
  store("원동수리","기타수리.수선전문","예시길 1-6"),
  {...store("가까운집","일반음식점","예시길 12"),point:undefined},
  store("한결약국 큰길점","약국","예시길 13"),
  store("커피집","커피전문점","예시길 19"),
];
test("가게·업종·법정동·행정동과 도로명을 현지에서 구분하고, 상호 정확 일치와 1km 경계를 적용한다",()=>{
  const measures=[100,1000,1001,0,430,175,590];
  const rows=indexStores(list,()=>measures.shift());
  const find=(text="",filter={})=>filterStores(rows,{...initialFilter,...filter,text}).map(r=>r.shop.name);
  assert.deepEqual(find("약국"),["한결약국 큰길점","한결약국"]);
  assert.deepEqual(find("한결 약국"),["한결약국","한결약국 큰길점"]);
  assert.deepEqual(find("한 결약국"),["한결약국","한결약국 큰길점"]);
  assert.deepEqual(find("GS２５"),["지에스25 오산점"]);
  assert.deepEqual(find("cu"),["씨유원동"]);
  assert.deepEqual(find("카페"),["커피집"]);
  assert.deepEqual(find("경기도 오산시 경기대로 107"),["예시 한의원","한결약국"]);
  assert.deepEqual(find("예시길 1-2"),["지에스25 오산점"]);
  assert.deepEqual(find("원동 편의점",{category:"마트·편의점",near:true}),["씨유원동"]);
  assert.deepEqual(find("약국",{area:"대원1동",near:true}),find("약국"));
  assert.deepEqual(find("약국",{area:"대원2동"}),[]);
  assert.deepEqual(find("",{area:"legal:원동"}).at(-1),"가까운집");
  assert.deepEqual(find("@#"),[]);
  assert.equal(find("",{near:true}).length,list.length-2);
  assert.equal(filterStores(indexStores(list),initialFilter)[0].shop,list[0]);
});

test("지도는 선택 주소와 현재 조건의 가까운 상호만 남긴다. 음식점과 좌표 보류점은 별도로 처리한다",()=>{
  const near=Array.from({length:23},(_,i)=>store("가게"+i,"편의점","예시로 "+i,37.141+i*.00006));
  const rows=indexStores([
    list[0],list[1],list[5],store("밖","미용실","다른길 1",37.16),
    store("식당","일반음식점","다른길 2",37.141),...near,
  ]);
  const choose=id=>chooseStore(rows[id],rows,feed.asOf,haversineM);
  const {labels}=choose(0);
  assert.equal(labels.length,9);
  assert.equal(new Set(labels.map(r=>r.shop.address)).size,9);
  assert.equal(labels[1].caption,"가게0");
  assert.equal(labels.some(r=>["밖","식당","한결약국"].includes(r.caption)),false);
  assert.deepEqual(choose(2).labels,[]);
  assert.deepEqual(choose(4).labels.map(r=>r.caption),["다른길 2"]);
  assert.equal(chooseStore(rows[0],rows.slice(0,2),feed.asOf,haversineM).labels.length,1);
});

test("도로와 건물번호는 한 단위로 검색하며 안내용 이름과 원래 업종을 모두 찾는다",()=>{
  const houses=indexStores([
    store("오색상회","슈퍼마켓.마트","오산로 23"),
    store("동네식당","일반음식점","오산로 23"),
    store("약국23","약국","오산로 230-1"),
    store("일번지","한식전문점","오산로 23-1"),
    store("중복 등록","","오산로 23-2"),
  ]);
  const find=text=>filterStores(houses,{...initialFilter,text}).map(r=>r.shop.name);
  for (const q of ["오산로 23","오산로23","경기도 오산시 오산로 23"]) {
    assert.deepEqual(find(q),["오색상회","동네식당"]);
  }
  assert.deepEqual(find("오산로 23-1"),["일번지"]);
  assert.deepEqual(find("오산로 23 슈퍼마켓"),["오색상회"]);
  assert.deepEqual(find("슈퍼·마트"),["오색상회"]);
  assert.deepEqual(find("일반음식점"),["동네식당"]);
  for (const i of [3,4]) {
    const picked=chooseStore(houses[i],houses,feed.asOf,haversineM);
    assert.equal(picked.focus.caption,houses[i].shop.address);
  }
});
