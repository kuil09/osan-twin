import { test } from "node:test";
import assert from "node:assert/strict";
import { destinationLinks, deviceFor, naverRoute, naviDestination, readDestination } from "../src/lib/directions.ts";

const name="오산역, 1번 출구 / A&B #1";
const encoded=encodeURIComponent(name);
const address="경기도 오산시 역광장로 59";
const base="https://map.kakao.com/link/to/";
const point=readDestination(base+encoded+",37.145,127.07",address,"건물 위치");
const origin="https://osan-twin.vercel.app";

test("Only a public Kakao fallback with a destination pair can open the picker",()=>{
  assert.deepEqual(point,{name,address,lat:37.145,lon:127.07,precision:"건물 위치"});
  for(const href of ["",base+"foo",base+"foo,127,37",base+"a,-37,127",base+"a,37,127?home=test",
    base+"%FF,37,127",base+"%20,37,127",base+"%0Axx%00,37,127",base+"a,37.1.2,127",
    base+"x,37,127,138",base+"x,37,127#extra","https://map.kakao.com/link/search/foo",
    "https://other.test/link/to/x,37,127"]) assert.equal(readDestination(href),undefined);
});
test("Naver app links contain only WGS84 destination, name and fixed app origin",()=>{
  for(const os of ["android","ios"]) for(const mode of ["public","walk","car"]) {
    const link=new URL(naverRoute(point,os,mode,origin));
    assert.equal(link.host,"route");
    assert.equal(link.pathname,"/"+mode);
    assert.deepEqual(Object.fromEntries(link.searchParams),{dlat:"37.145",dlng:"127.07",dname:name,appname:origin});
    assert.equal(link.protocol,os==="android" ? "intent:" : "nmap:");
    if (os==="android") assert.match(link.hash,/^#Intent;scheme=nmap;.*;package=com\.nhn\.android\.nmap;end$/);
    else assert.equal(link.hash,"");
  }
});
test("The SDK uses x=longitude, y=latitude. Search and point links have separate targets",()=>{
  assert.deepEqual(naviDestination(point),{name,x:127.07,y:37.145,coordType:"wgs84"});
  const {naver,google,apple}=destinationLinks(point);
  assert.equal(naver,"https://map.naver.com/p/search/"+encodeURIComponent(address));
  assert.equal(destinationLinks({...point,address:undefined}).naver,"https://map.naver.com/p/search/"+encoded);
  assert.deepEqual(Object.fromEntries(new URL(google).searchParams),{api:"1",destination:"37.145,127.07"});
  assert.deepEqual(Object.fromEntries(new URL(apple).searchParams),{ll:"37.145,127.07",q:name});
});
test("Tablets with desktop UA get app links. Desktop browsers only get web links",()=>{
  assert.equal(deviceFor("iPhone",1),"ios");
  assert.equal(deviceFor("Macintosh",5),"ios");
  assert.equal(deviceFor("Macintosh",0),"desktop");
  assert.equal(deviceFor("Android",5),"android");
  assert.equal(deviceFor("Windows",2),"desktop");
});
