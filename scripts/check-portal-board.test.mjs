// node --experimental-strip-types --test scripts/check-portal-board.test.mjs
import {registerHooks} from "node:module";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";


const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href))return next(id,ctx);
    if(!(id.startsWith("@/")||id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if (id.endsWith(".json")) return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
    return next(url.href+".ts",ctx);
  },
});
const {portalList}=await import("../src/lib/live/portal-board.ts");
const {GET}=await import("../src/app/api/municipal-documents/route.ts");
test("문서 종류 외 URL·좌표·임의 입력은 외부 요청 전에 거절한다",async t=>{
  const spy=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected")});
  for(const params of ["","kind=notice","kind=constructor","kind=manual&kind=minutes","kind=manual&lat=0","url=https://www.osan.go.kr/"]) {
    const r=await GET(new Request("https://example.local/api/municipal-documents?"+params));
    assert.equal(r.status,400);
  }
  assert.equal(spy.mock.callCount(),0);
});

test("판본의 대조일을 조회 시각으로 바꾸거나 HTML·첨부를 내려받지 않는다",async t=>{
  const spy=t.mock.method(globalThis,"fetch",()=>{throw Error("outbound request")});
  for(const [kind,board,count] of [["manual","341",1],["minutes","169",2]]){
    const now=new Date("2027-01-01T00:00:00+09:00");
    const list=portalList(kind,now);
    assert.equal(list.stale,true);
    assert.equal(list.reviewedAt,"2026-12-31");
    assert.equal(list.fetchedAt,null);
    assert.equal(list.items.length,count);
    assert.equal(portalList(kind,new Date("2026-12-30T23:59:59+09:00")),null);
    assert.equal(portalList(kind,new Date("2029-01-01")),null);
    for(const row of list.items){
      const url=new URL(row.url);
      assert.equal(url.origin,"https://www.osan.go.kr");
      assert.equal(url.searchParams.get("ptIdx"),board);
      assert.match(row.department,/과$/);
      assert.ok(row.date<=list.reviewedAt);
    }
    const response=await GET(new Request("https://example.local/api/municipal-documents?kind="+kind));
    assert.equal(response.status,200);
    assert.equal((await response.json()).fetchedAt,null);
  }
  assert.equal(spy.mock.callCount(),0);
});

test("기관 웹페이지, 첨부 버튼, 매장 찾기 내부 요청으로 돌아가지 않는다",()=>{
  const code=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const server=path=>code("src/lib/"+path+".ts");
  for(const path of ["live/portal-board","osan-notices","live/notice-feed","live/events"]){
    assert.doesNotMatch(server(path),/\bfetch(?:Text|Json)?\s*\(|parsePortal|getSetCookie|downloadSheetData|fn_fileDataDown|<t[rd]\b|<tbody|list_tit|list\.do\?/);
  }
  for(const path of ["live/local-refresh","live/jobaba"]){
    assert.doesNotMatch(server(path),/list\.do\?|view\.do\?|HTMLParser|text\/html|<t[rd]\b|<tbody/);
  }
  for(const path of ["osan_catalog.py","check-daiso-directory.py","import-jobaba.py","build-osaek-pay.mjs"]){
    assert.doesNotMatch(code("scripts/"+path),/BeautifulSoup|HTMLParser|getSetCookie|downloadSheetData|fn_fileDataDown|selectFileDataDownload|cs\/ajax|fileDownload\.do|text\/html/);
  }
  assert.doesNotMatch(code("scripts/check-daiso-directory.py"),/urllib\.request|\brequests\b|urlopen/);
  assert.ok(code("scripts/osan_catalog.py").includes(String.raw`https://api\.odcloud\.kr/api/`));
});
