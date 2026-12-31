// node --test scripts/check-business-support.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = readFileSync(new URL("../src/components/BusinessSupport.tsx",import.meta.url),"utf8");
const require = createRequire(import.meta.url);
const {outputText} = ts.transpileModule(source,{
  fileName:"BusinessSupport.tsx",
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
});
function load(win,doc) {
  const result={};
  new Function("require","exports","window","document",outputText)(
    id=>id.endsWith(".css")?{}:require(id),result,win,doc);
  return result.BusinessSupport;
}
const component=load();
const show=()=>renderToStaticMarkup(createElement(component));
const open=Date.parse("2026-12-30T00:00:00+09:00");
const close=Date.parse("2027-01-15T17:00:00+09:00");

test("전국 수출바우처는 한국 시각 접수 기간에만 표시하고 신청처·부담 조건을 알린다",t=>{
  t.mock.timers.enable({apis:["Date"],now:open-1});
  assert.doesNotMatch(show(),/고비즈코리아/);
  for(const now of [open,close-1]){
    t.mock.timers.setTime(now);
    const html=show();
    for(const required of ["전국 중소기업","중소벤처기업부","기업이 부담","제외 업종","2027년 1월 15일 17시 마감",
      "https://gobizkorea.kr/","PBLN_000000000128582","tel:055-752-8580"]) assert.ok(html.includes(required),required);
  }
  t.mock.timers.setTime(close);
  assert.doesNotMatch(show(),/수출바우처|고비즈코리아|055-752-8580/);
});

test("수출바우처 마감 후에도 협동조합 서식과 담당 전화·지역 공고를 제공한다",t=>{
  t.mock.timers.enable({apis:["Date"],now:close+1});
  const html=show();
  assert.match(html,/boardNo=1606.*설립 준비 서류 9종/);
  assert.match(html,/boardNo=1632[^>]*>설립신고서/);
  assert.match(html,/boardNo=1633[^>]*>변경신고서/);
  assert.match(html,/tel:031-8036-7564">교육·컨설팅/);
  assert.match(html,/tel:031-8036-7563">홍보·판로 지원/);
  assert.match(html,/boardId=10795&amp;menuId=5224/);
  assert.ok(html.includes("https://www.osansesc.or.kr/board/notice.do"));
  assert.match(html,/tel:031-373-7441/);
  assert.doesNotMatch(html,/CES|신년인사회|접수 중|신청하기|jsessionid/);
});

test("정부일반형은 수정 공고와 제출 완료 절차를 표시하고 1월 6일 한국 시각 17시에 내린다",t=>{
  const starts=Date.parse("2026-12-07T00:00:00+09:00");
  const ends=Date.parse("2027-01-06T17:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:starts-1});
  assert.doesNotMatch(show(),/스마트공장/);
  for(const at of [starts,ends-1]){
    t.mock.timers.setTime(at);
    const html=show();
    for(const item of ["정부일반형","중소·중견 제조기업","기업 부담금","제출완료","2027년 1월 6일 17시 마감",
      "https://www.smart-factory.kr/","PBLN_000000000128526","tel:044-998-0418"])assert.ok(html.includes(item),item);
  }
  t.mock.timers.setTime(ends);
  assert.doesNotMatch(show(),/스마트공장|044-998-0418|128526/);
  assert.match(show(),/수출바우처/);
  assert.match(show(),/고용보험료/);
});

test("보험료는 2027년에만 예산 조건과 가입 여부별 문의처를 안내한다",t=>{
  const starts=Date.parse("2027-01-01T00:00:00+09:00");
  const retires=Date.parse("2028-01-01T00:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:starts-1});
  assert.doesNotMatch(show(),/고용보험료|sbiz24/);
  for(const at of [starts, retires-1]){
    t.mock.timers.setTime(at);
    const html=show();
    assert.match(html,/새로 가입.*total\.comwel\.or\.kr.*1588-0075.*이미 가입.*www\.sbiz24\.kr.*1533-0100/);
    for(const item of ["예산 소진 시까지","소상공인 사업주","50~80%","최대 5년","PBLN_000000000128605","bcIdx=1073854","tel:1357"])
      assert.ok(html.includes(item),item);
    assert.doesNotMatch(html,/신청 가능|접수 중|12월 31일 마감/);
  }
  t.mock.timers.setTime(retires);
  assert.doesNotMatch(show(),/고용보험료|sbiz24|수출바우처|스마트공장/);
  assert.match(show(),/협동조합 설립/);
});

test("화면을 연 채 마감 시각을 지나도 사업 노출을 해제하고 타이머를 정리한다",t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:close-1000});
  const win=Object.assign(new EventTarget(),{setTimeout,clearTimeout});
  const doc=new EventTarget();
  let subscribe;
  const result={};
  new Function("require","exports","window","document",outputText)(id=>id==="react"?
    {useSyncExternalStore:(fn,get)=>{subscribe=fn;return get()}}:
    id.endsWith(".css")?{}:require(id),result,win,doc);
  result.BusinessSupport();
  let visible;
  const stop=subscribe(()=>{visible=show().includes("수출바우처")});
  assert.equal(visible,true);
  t.mock.timers.tick(999);
  assert.equal(visible,true);
  t.mock.timers.tick(1);
  assert.equal(visible,false);
  t.mock.timers.setTime(Date.parse("2028-01-01T00:00:00+09:00"));
  visible=null;
  win.dispatchEvent(new Event("pageshow"));
  assert.equal(visible,false);
  t.mock.timers.setTime(open);
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(visible,true);
  stop();
  visible=null;
  doc.dispatchEvent(new Event("visibilitychange"));
  win.dispatchEvent(new Event("pageshow"));
  assert.equal(visible,null);
});
