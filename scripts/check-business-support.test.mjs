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

test("마감 후에도 협동조합 서식과 담당 전화·지역 공고만 제공한다",t=>{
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

test("화면을 연 채 마감 시각을 지나도 사업 노출을 해제하고 타이머를 정리한다",t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:close-1000});
  const win=Object.assign(new EventTarget(),{setTimeout,clearTimeout});
  const doc=new EventTarget();
  let subscribe,read;
  const result={};
  new Function("require","exports","window","document",outputText)(id=>id==="react"?
    {useSyncExternalStore:(fn,get)=>{subscribe=fn;read=get;return get()}}:
    id.endsWith(".css")?{}:require(id),result,win,doc);
  result.BusinessSupport();
  let visible;
  const stop=subscribe(()=>{visible=read()});
  assert.equal(visible,true);
  t.mock.timers.tick(999);
  assert.equal(visible,true);
  t.mock.timers.tick(1);
  assert.equal(visible,false);
  stop();
  visible=null;
  doc.dispatchEvent(new Event("visibilitychange"));
  win.dispatchEvent(new Event("pageshow"));
  assert.equal(visible,null);
});
