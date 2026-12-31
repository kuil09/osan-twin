// node --experimental-strip-types --test scripts/check-civic-feed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { combine, duringTerm, filterActivities, reviewed } from "../src/lib/civic-feed.ts";
import rows from "../src/lib/civic.json" with {type:"json"};

registerHooks({
  resolve(id, ctx, next) {
    if (id==="@/lib/civic-feed") return next(new URL("../src/lib/civic-feed.ts",import.meta.url).href,ctx);
    return next(id,ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url,ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return {format:"module", source, shortCircuit:true};
  },
});
const { CivicActivities }=await import("../src/components/CivicFeed.tsx");

test("공식 활동과 개인 채널을 구분하고 회의일을 게시일로 표기하지 않는다",()=>{
  const html=renderToStaticMarkup(createElement(CivicActivities,{feed:{items:rows,checkedAt:reviewed}}));
  assert.match(html,/2026-12-21 회의/);
  assert.match(html,/2026-12-21 15:02 게시/);
  assert.match(html,/12월 8~9일 국회/);
  assert.match(html,/저장본/);
  assert.match(html,/국회도서관/);
  assert.match(html,/의원별 홈페이지/);
  assert.equal(rows.length,combine([],reviewed,rows).length);
  for (const item of rows) {
    assert.ok(item.meeting ? item.url.includes("/viewer/minutes/") :
      item.url.includes("/watch?v=")||item.url.includes("/pressBBSview.do?uid="));
    assert.ok(item.stage);
  }
});

test("동일 안건은 양쪽 주체로 조회되며 새 보도 8건이 들어와도 회의록을 유지",()=>{
  const shared=rows.find(r=>r.also);
  const updates=Array.from({length:8},(_,i)=>({...shared,url:"https://example.org/"+i,also:undefined,relatedUrl:undefined}));
  const all=combine([...updates,{...updates[0],url:shared.relatedUrl}],reviewed,rows);
  assert.equal(all.length,rows.length+8);
  for (const role of ["시의회","오산시장"]) assert.ok(filterActivities(all,role,"예산","").includes(shared));
  assert.equal(filterActivities(all,"전체","예산","남촌동").length,1);
  assert.equal(filterActivities(all,"오산시장","교통","남촌동").length,0);
  assert.equal(filterActivities(all,"전체","","금암동").length,1);
});

test("임기 경계와 미래 자료를 걸러낸다",()=>{
  assert.equal(duringTerm("오산시장","2026-06-30"),false);
  assert.equal(duringTerm("국회의원","2028-05-30"),false);
  const data=combine([{...rows[0],date:"2027-01-02",url:"future"}],reviewed,rows);
  assert.ok(!data.some(r=>r.url==="future"));
  assert.equal(combine([],"2030-07-01",rows).length,0);
});

test("공개 원본 이외의 출처와 광고를 제외하고 자동 조회 실패 시 저장본으로 표시", async t => {
  const source = readFileSync(new URL("../src/app/api/civic-feed/route.ts",import.meta.url),"utf8");
  const script = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const {runInNewContext} = await import("node:vm");
  const channel = "UC4MYU9cTj7bbmw78J29VtuA";
  const entry = (id, title, owner=channel) => `<entry><yt:channelId>${owner}</yt:channelId><yt:videoId>${id}</yt:videoId><title>${title}</title><published>2026-12-31T15:22:00Z</published><media:description>숨긴 설명문</media:description></entry>`;
  const xml = `<feed><name>미남 차지호</name><uri>https://www.youtube.com/channel/${channel}</uri>` +
    entry("12345678901","오산시 교통 현안") + entry("12345678902","오산시 후원") +
    entry("12345678903","오산시 광고","other") + "</feed>";
  const news = (domain, date="2027-01-01")=>({
    published_at_kst:date, title:"시의회 소식",sources:[{publisher:"오산시의회 언론보도",
      url:"https://"+domain+"/council/kr/pressBBSview.do?page=1&uid="+"b".repeat(32)}],
  });
  t.mock.method(Date,"now",()=>Date.parse("2027-01-01T02:00:00+09:00"));
  let connected=true;
  const get=runInNewContext(script.replace(/^import .*$/gm,"").replace(/^export /gm,"")+"\nGET", {
    AbortSignal, URL, Response, Date, combine, duringTerm, civic:rows, cached:(_key,_time,loader)=>loader(),
    peekCache:()=>null, getSnapshotEvents:async()=>null,
    fetch:async()=>new Response(connected?xml:xml.replace("미남 차지호","다른 채널")),
    fetchCouncilPress:async()=>({items:connected?[news("www.osancouncil.go.kr"),news("example.com"),news("www.osancouncil.go.kr","2021-01-01")]:[]}),
  });
  const data=await (await get()).json();
  assert.equal(data.items.length,rows.length+2);
  assert.equal(data.items[0].time,"00:22");
  assert.equal(data.items[0].date,"2027-01-01");
  assert.doesNotMatch(JSON.stringify(data),/example\.com|후원|광고|숨긴 설명문|page=1/);
  connected=false;
  const fallback=await (await get()).json();
  assert.equal(fallback.refreshed,false);
  assert.equal(fallback.councilRefreshed,false);
  assert.equal(fallback.items.length,rows.length);
});
