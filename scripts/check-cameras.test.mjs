// node --experimental-strip-types --test scripts/check-cameras.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith(".") || !context.parentURL?.endsWith("/live/cameras.ts")) return next(specifier, context);
    const url = new URL(specifier, context.parentURL).href;
    if (specifier.endsWith(".json")) return { url, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url + ".ts", context);
  },
});

const { cameraService } = await import("../src/lib/live/cameras.ts");

// Synthetic strings only. No requests to cameras, gateways or the deployment.
const row = {
  cctvName: "[국도1]시험교차로",
  coordX: "127.0775", coordY: "37.1498",
  cctvUrl: "https://its.go.kr/example/test.m3u8",
};
const empty = { available: false, items: [] };
const unavailable = { available: false, url: null };

test("인증 미설정, 비정상 ID, 연결 실패는 공개 주소 없이 끝난다", async () => {
  let count = 0;
  const fail = async () => {
    count++;
    throw new Error("not exposed");
  };
  const off = cameraService(fail, () => "");
  assert.deepEqual(await off(null), empty);
  assert.deepEqual(await off("0".repeat(24)), unavailable);
  const lookup = cameraService(fail, () => "failure-fixture");
  assert.deepEqual(await lookup("https://example.org"), unavailable);
  assert.equal(count, 0);
  assert.deepEqual(await lookup(null), empty);
  assert.deepEqual(await lookup(null), empty);
  assert.equal(count, 2);
});

test("오산 경계 밖과 불필요 필드를 제거하고 선택한 지점만 시청 주소를 반환한다", async () => {
  const calls = [];
  const service = cameraService(async type => {
    calls.push(type);
    if (type === "its") return { response: { body: { items: { item: row } } } };
    return { body: { items: [
      { ...row, extra: "hidden" },
      { ...row, coordX: 126.996, coordY: 37.2002 },
      { ...row, coordX: 127.4 }, { ...row, coordX: NaN },
      { ...row, coordY: null }, { ...row, cctvName: "  " },
    ] } };
  }, () => "test-fixture");
  const results = await Promise.all(Array.from({ length: 8 }, () => service(null)));
  const { items, available } = results[0];
  assert.equal(items.length, 1);
  assert.equal(available, true);
  const { id } = items[0];
  assert.match(id, /^[a-f0-9]{24}$/);
  assert.deepEqual(items[0], { id, name: row.cctvName, lon: 127.0775, lat: 37.1498, provider: "국가교통정보센터" });
  assert.deepEqual(await service(id), { available: true, url: row.cctvUrl });
  assert.deepEqual(await service("f".repeat(24)), unavailable);
  assert.deepEqual(calls.sort(), ["ex", "its"]);
});

test("서명, 키, 개인정보, HTTP, 위장 도메인, 임의 링크를 전부 거부한다", async () => {
  const invalid = [
    "http://its.go.kr/a.m3u8", "https://its.go.kr.example.org/a.m3u8",
    "https://user@its.go.kr/a.mp4", "https://its.go.kr:8443/a.mp4",
    "https://its.go.kr/synthetic-fixture/a.mp4", "https://its.go.kr/path/010-0000-0000/a.mp4",
    "https://its.go.kr/index.html", "https://its.go.kr/file.mp4?signature=sample",
    "https://its.go.kr/file.m3u8#token", "https://its.go.kr/../a.m3u8",
  ];
  const service = cameraService(async type => type === "ex"
    ? { header: { resultCode: "01" }, body: { items: [row] } }
    : { body: { items: [
        ...invalid.map(cctvUrl => ({ ...row, cctvUrl })),
        { ...row, cctvName: "synthetic-fixture" },
        { ...row, cctvName: "문의 010-0000-0000" },
      ] } }, () => "synthetic-fixture");
  assert.deepEqual(await service(null), empty);
});

test("#117 같은 지점의 상충하는 두 주소와 같은 영상의 다른 지점은 응답 순서와 무관하게 제외한다",async()=>{
  const other = {...row,cctvUrl:"https://its.go.kr/example/other.mp4"};
  const near = {...row,coordX:127.07750011};
  const third = {...other,cctvName:"시험IC",coordX:127.0765};
  const clean = {...other,cctvName:"북시험IC",cctvUrl:"https://its.go.kr/example/north.mp4"};
  const variants = [
    [row,other],
    [row,{...near,cctvUrl:other.cctvUrl}],
    [row,{...near,cctvName:"[국도1] 시험교차로"}],
    [third,{...other,cctvName:"시험ic"}],
    [other,third],
  ];
  for (const [i,[a,b]] of variants.entries()) {
    for (const reverse of [false,true]) {
      let calls=0;
      const service = cameraService(async type=>{
        calls++;
        return { body:{items:[clean, (type==="its")===reverse ? a : b,clean]} };
      },()=> "conflicts-"+i+"-"+reverse);
      const {items}=await service(null);
      assert.deepEqual(items.map(item=>item.name),[clean.cctvName]);
      assert.equal((await service(items[0].id)).url,clean.cctvUrl);
      assert.equal(calls,2);
    }
  }
});

test("#117 같은 좌표에서 촬영 방향과 영상이 다른 지점은 둘 다 선택할 수 있다",async()=>{
  const next = {...row,cctvName:"[국도1]시험교차로 남향",cctvUrl:"https://its.go.kr/example/south.mp4"};
  const service=cameraService(async()=>({body:{items:[row,next]}}),()=>"directions-fixture");
  const {items}=await service(null);
  assert.deepEqual(items.map(i=>i.name),[row.cctvName,next.cctvName]);
  assert.deepEqual(await Promise.all(items.map(async i=>(await service(i.id)).url)),[row.cctvUrl,next.cctvUrl]);
});

test("운영 CCTV 공유 목록은 한 번만 조회하고 오산 경계, 공개 호스트와 지점 충돌을 다시 검사한다",async()=>{
  const save = {env:process.env.VERCEL_ENV, base:process.env.DATA_PROXY_BASE};
  try {
    process.env.VERCEL_ENV="production";
    delete process.env.DATA_PROXY_BASE;
    const calls=[];
    const url="https://cctvsec.ktict.co.kr:8082/road/fixture/playlist.m3u8";
    const opaque="https://cctvsec.ktict.co.kr:8082/5/"+"W".repeat(60);
    const client=cameraService(async()=>{throw new Error("direct")},()=>"",async base=>{
      calls.push(base);
      return {items:[
        {...row,cctvUrl:url,cctvType:"4"},
        {...row,cctvName:"중계 시험",cctvUrl:opaque,cctvType:"4"},
        {...row,coordX:126.996,coordY:37.2002,cctvName:"다른도시"},
        {...row,cctvUrl:"https://its.go.kr:8082/invalid.mp4"},
        {...row,cctvUrl:"https://its.go.kr/invalid.mp4?key=bad"},
        {...row,cctvUrl:"https://ktict.co.kr.evil.invalid/fixture.mp4"},
      ]};
    });
    const host="osan-twin.vercel.app";
    assert.deepEqual(await client(null,host+".elsewhere"),empty);
    assert.equal(calls.length,0);
    const [first,second]=await Promise.all([client(null,host),client(null,host)]);
    assert.deepEqual(first,second);
    assert.equal(first.items.length,2);
    assert.equal(JSON.stringify(first).includes("https:"),false);
    assert.deepEqual(await client(first.items[0].id,host),{available:true,url});
    assert.deepEqual(await client(first.items[1].id,host),{available:true,url:opaque,format:"hls"});
    assert.deepEqual(calls,["https://osan-twin-data.under-09.workers.dev"]);
    process.env.DATA_PROXY_BASE="";
    assert.deepEqual(await client(null,host),empty);
  } finally {
    if(save.env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=save.env;
    if(save.base===undefined)delete process.env.DATA_PROXY_BASE;else process.env.DATA_PROXY_BASE=save.base;
  }
});

// No external request or real signed path. Only synthetic directory records.
const cdn = "https://cctvsec.ktict.co.kr";
const path40 = "X".repeat(36) + "+/_-";

test("#149 확장자 없는 KTICT 주소는 4·5 또는 HLS·MP4가 확인된 선택 지점에만 그대로 반환",async()=>{
  const fixtures=[
    {cctvType:"4",cctvUrl:cdn+":8082/7/"+path40},
    {cctvtype:5,cctvUrl:cdn+"/123456789012/"+"A".repeat(470)},
    {cctvformat:"HLS",cctvUrl:cdn+"/3/"+path40},
    {cctvFormat:"mp4",cctvType:5,cctvUrl:cdn+"/4/"+path40},
  ];
  const items=fixtures.map((fields,i)=>({...row,...fields,cctvName:"시험지점"+i}));
  const service=cameraService(async()=>({items}),()=>"extensionless-fixture");
  const list=await service(null);
  assert.equal(list.items.length,4);
  assert.doesNotMatch(JSON.stringify(list),/ktict|format|https:|cctvUrl/i);
  for(const [i,item] of list.items.entries()){
    assert.deepEqual(await service(item.id),{available:true,url:fixtures[i].cctvUrl,format:i%2?"mp4":"hls"});
  }
});

test("#149 확장자 없는 주소는 호스트·포트·경로·길이·키·형식 충돌을 엄격히 거부",async()=>{
  const key="test-credential";
  const url=cdn+"/1/"+path40;
  const urls=[
    cdn+"/1/"+"A".repeat(39),cdn+"/1/"+"A".repeat(491),cdn+"/1234567890123/"+path40,
    cdn+"//"+path40,cdn+"/x/"+path40,cdn+":443/1/"+path40,cdn+":8081/1/"+path40,
    "https://other.ktict.co.kr/1/"+path40, "https://its.go.kr/1/"+path40,
    "https://cctvsec.ktict.co.kr.evil.invalid/1/"+path40, "http://cctvsec.ktict.co.kr/1/"+path40,
    url+"==A",url+"===",url+"?a=1",url+"#1",url+"%2F",url+key,url+"/../file",url+"\n",
  ];
  const invalid=[
    ...urls.map(cctvUrl=>({...row,cctvUrl,cctvType:"4"})),
    ...[{}, {cctvType:1}, {cctvType:[4]}, {cctvFormat:"JPEG"}, {cctvType:4,cctvformat:"mp4"},
      {cctvtype:4,cctvType:"5"}, {cctvformat:"HLS",cctvFormat:"MP4"}]
      .map(fields=>({...row,cctvUrl:url,...fields})),
  ];
  const service=cameraService(async()=>({items:invalid.map((item,i)=>({...item,cctvName:"시험"+i}))}),()=>key);
  assert.deepEqual(await service(null),empty);
  const conflict=cameraService(async type=>({items:[{...row,cctvUrl:url,cctvType:type==="ex"?4:5}]}),()=>"duplicate-fixture");
  assert.deepEqual(await conflict(null),empty);
});

test("#149 같은 인증키로 고속도로와 국도를 동시에 요청하지 않는다",async()=>{
  let active=0, max=0;
  const calls=[];
  const service=cameraService(async type=>{
    calls.push(type);
    max=Math.max(max,++active);
    await Promise.resolve();
    --active;
    if(type==="ex") throw new Error("provider");
    return {cctvresponse:{data:[row]}};
  },()=>"sequential-fixture");
  const [list, shared]=await Promise.all([service(null),service(null)]);
  assert.deepEqual(list,shared);
  assert.equal(list.items.length,1);
  assert.deepEqual(calls,["ex","its"]);
  assert.equal(max,1);
});
