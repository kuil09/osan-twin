import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { compareDownload, destination, loadHandlers, readers } from "./check-source-site.mjs";

test("배포 대조는 고정된 운영 호스트와 지정한 로컬 포트만 사용한다",()=>{
  assert.equal(destination([]),"https://osan-twin.vercel.app");
  assert.equal(destination(["--local","3300"]),"http://localhost:3300");
  for (const args of [["--local","8080/path"], ["--local","65536"], ["--local","0"], ["https://example.com"]])
    assert.throws(()=>destination(args));
  assert.throws(()=>readers(["../file.json"]));
});

test("운영 자료 대조는 압축 방법이 달라도 풀린 본문이 같으면 통과하고 다른 버전·오류는 거절한다",async()=>{
  const site=destination([]);
  const gzip = (text, level=1)=>new Response(gzipSync(text,{level}),{headers:{"Content-Type":"application/gzip"}});
  const spec=readers(["facilities.geojson"]).find(r=>r.gzip&&r.path.includes("view=map"));
  const local=async()=>gzip('{"_license":"표시"}');
  await compareDownload(site,spec,local,async (url,init)=>{
    assert.equal(url,site+spec.path);
    assert.equal(init.credentials,"omit");
    assert.equal(init.redirect,"error");
    return gzip('{"_license":"표시"}',9);
  });
  for (const [result,expected] of [
    [async()=>gzip("{}"),/공개 자료 불일치/],
    [async()=>new Response("잠시 후",{status:503}),/HTTP 503/],
    [async()=>new Response("본문",{headers:{"Content-Type":"application/gzip"}}),/압축/],
    [async()=>new Response("{}"),/형식/],
    [async()=>{throw Error("로그에 포함되면 안 되는 내용");},/^Error: 대상 서버 연결 실패$/],
  ]) await assert.rejects(compareDownload(site,spec,local,result),expected);
});

test("대조 대상에는 실제 허용 목록, 지도 가공본, 과거 자료와 분할 생활정보 응답을 포함한다",async()=>{
  const { GET, files, catalog }=await loadHandlers();
  const specs=readers(files);
  assert.deepEqual(new Set(specs.map(s=>s.file)),new Set(files));
  assert.ok(catalog.some(e=>e.path==="/api/osan-catalog/15097803"));
  assert.equal(catalog.length,10);
  const site=destination(["--local","3000"]);
  for(const s of [...specs,...catalog]){
    const local=s.GET ?? GET;
    const request=async url=>local(new Request(url),{params:Promise.resolve(s.category?{category:s.category}:{file:s.file})});
    await compareDownload(site,s,local,request);
  }
});
