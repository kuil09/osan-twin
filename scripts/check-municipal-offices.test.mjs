import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const offices = JSON.parse(read("lib/map/municipal-offices.json"));
const require = createRequire(import.meta.url);
const {outputText} = ts.transpileModule(read("components/FacilityDetails.tsx"), {
  fileName:"FacilityDetails.tsx",
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
});
// Focus on the selected center, excluding tenants and the city-hall guide.
const component = {};
new Function("require","exports",outputText)(id => {
  if (id === "react/jsx-runtime") return require(id);
  if (id === "@/lib/map/municipal") return {
    municipalEntries: name => ({main:offices.find(x=>x.name===name),tenants:[]}),
    recentBulletins: () => [],
  };
  if (id === "@/lib/service-day") return {seoulDay:()=>({date:"2026-12-31"})};
  return {FamilyVisit:()=>null,CityHallGuide:()=>null,OsanRentals:()=>null};
},component);
const show = name => renderToStaticMarkup(createElement(component.FacilityDetails,{ name }));
const directory = [
  ["중앙동","01","6218","6208"],["대원1동","02","6248","6236"],
  ["대원2동","07",null,"6865"],["남촌동","03","6278","6273"],
  ["신장1동","04","6308","6303"],["신장2동","08",null,"6918"],
  ["세마동","05","6338","6661"],["초평동","06","6368","6363"],
];

test("#73 문화강좌 전화·보관함 전화·시 대표 연결과 개별 수업 페이지를 구분한다",()=>{
  for(const [dong,,lesson,station] of directory){
    const name=dong+" 행정복지센터";
    const html=show(name);
    const phones=[...html.matchAll(/href="tel:([^"]+)"/g)].map(m=>m[1]);
    const expected=["8036",lesson,station].filter(Boolean).map(n=>"031-8036-"+n);
    assert.deepEqual(phones.sort(),expected.sort(),name);
    assert.ok(html.includes("오산시 대표 · "+dong+" 연결 요청"));
    assert.doesNotMatch(html,/href="tel:[^"]+" target=/);
    assert.match(html,/<summary>공공생리대 위치·문의<\/summary>.*공공생리대 문의/);
    assert.match(html,/gg\.go\.kr\/contents\/contents\.do\?ciIdx=1358/);
    if(lesson){
      assert.ok(html.includes('href="tel:031-8036-'+lesson+'">문화강좌 문의 031-8036-'+lesson+'</a>'));
      assert.match(html,/osanedu\.go\.kr\/app\/app0101\/selectEdcDtls\.do[^>]+>[^<]+강좌 안내/);
    }else assert.doesNotMatch(html,/문화강좌 문의/);
  }
});

test("8동의 각 홈페이지와 우리 동 소식은 분리하고 정부24 전입신고와 주민등록표 발급을 보존한다",()=>{
  assert.equal(offices.filter(o=>o.name.endsWith("행정복지센터")).length,8);
  for(const [dong,code] of directory){
    const html=show(dong+" 행정복지센터");
    const links=[...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(links).size,links.length,dong);
    const base="https://www.osan.go.kr/csc/contents.do?mId=01"+code;
    assert.ok(links.includes(base+"010000"),dong);
    assert.ok(links.includes(base+(dong==="대원1동"?"070100":"020100")),dong);
    for(const id of ["13100000016","13100000015"])assert.ok(links.some(l=>l.startsWith("https://www.gov.kr/")&&l.includes("CappBizCD="+id)),dong);
  }
});
