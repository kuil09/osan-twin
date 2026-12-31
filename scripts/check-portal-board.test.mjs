// node --experimental-strip-types --test scripts/check-portal-board.test.mjs
import {registerHooks} from "node:module";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href))return next(id,ctx);
    if(!(id.startsWith("@/")||id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    return next(url.href+".ts",ctx);
  },
});
const {parsePortal,readPortal}=await import("../src/lib/live/portal-board.ts");
const {GET}=await import("../src/app/api/municipal-documents/route.ts");
const sample=(id="278111",title="2026년 4분기 민원사무편람",date="2026-11-15",board=341,menu="0112010000")=>
  '<tr><td class="list_tit"><a onclick="goTo.view(\'\',\''+id+'\',\''+board+'\',\''+menu+'\')">'+title+' <span>새 글</span></a></td>'+
  '<td class="list_write">작성자</td><td class="list_dept">민원여권과</td><td class="list_date">'+date+'</td></tr>';

test("시청 문서는 고정 게시판과 메뉴 번호·유효 게시일·부서만 저장한다",()=>{
  const today="2026-12-31";
  const page=sample()+sample()+sample("123456","위원회 회의록")+sample("2","민원사무편람 수정","2026-11-31")+
    sample("3","민원사무편람","2027-01-01")+sample("4","민원사무편람 010-0000-0000")+
    sample("5","민원사무편람","2026-01-01",111)+sample("6","민원사무편람","2026-01-01",341,"2");
  assert.deepEqual(parsePortal("manual",page,today),[{
    title:"2026년 4분기 민원사무편람",date:"2026-11-15",department:"민원여권과",
    url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=278111&ptIdx=341&mId=0112010000",
  }]);
  const listing=sample("7","심의위원회 회의록","2026.12.10",169,"0201060000").replace("민원여권과","작성자");
  assert.equal(parsePortal("manual",listing,today).length,0);
  assert.deepEqual(parsePortal("minutes","<!--"+listing+"--><script>"+listing+"</script>",today),[]);
  const minutes=parsePortal("minutes",listing,today);
  assert.equal(minutes[0].department,"");
  assert.doesNotMatch(JSON.stringify(minutes),/작성자/);
  const link=listing.replace(/onclick="[^"]*"/,'href="/portal/bbs/view.do?ptIdx=169&amp;mId=0201060000&amp;bIdx=7"');
  assert.deepEqual(parsePortal("minutes",link,today),minutes);
  assert.deepEqual(parsePortal("minutes",link.replace('/portal','https://example.org/portal'),today),[]);
  const notice=sample("11","교통 지원 안내","2026-12-02",111,"0301010000");
  assert.equal(parsePortal("notice",notice,today).length,1);
  assert.equal(parsePortal("notice",notice,"2027-01-01").length,0);
});

test("문서 종류 외 URL·좌표·임의 입력은 외부 요청 전에 거절한다",async t=>{
  const spy=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected")});
  for(const params of ["","kind=notice","kind=constructor","kind=manual&kind=minutes","kind=manual&lat=0","url=https://www.osan.go.kr/"]) {
    const r=await GET(new Request("https://example.local/api/municipal-documents?"+params));
    assert.equal(r.status,400);
  }
  assert.equal(spy.mock.callCount(),0);
});

test("다중 인스턴스가 동시에 목록을 요청해도 한 번만 나가며 장애 후 전 회차를 보존한다",async()=>{
  const db=new PGlite();
  try {
    await db.exec(readFileSync(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8"));
    const sql=async (q,args)=>(await db.query(q,args)).rows;
    const stamp=new Date().toISOString();
    const value={items:[{title:"기존 문서"}],fetchedAt:stamp,stale:false};
    let n=0;
    const fetchList=async()=>{n++;return value};
    await Promise.all(Array.from({length:8},()=>readPortal("manual",sql,fetchList)));
    assert.equal(n,1);
    assert.deepEqual(await readPortal("manual",sql,fetchList),value);
    await readPortal("notice",sql,fetchList);
    await readPortal("minutes",sql,fetchList);
    assert.equal(n,3);
    await sql("update local_refresh set updated_at=now()-interval '2 hours'");
    for(const kind of ["notice","minutes","manual"])await readPortal(kind,sql,fetchList);
    assert.equal(n,4);
    await sql("update local_refresh set updated_at=now()-interval '25 hours'");
    const failed=await readPortal("manual",sql,async()=>{n++;throw Error("timeout")});
    assert.equal(failed.stale,true);
    assert.equal(failed.fetchedAt,stamp);
    assert.deepEqual((await readPortal("manual",sql,fetchList)).items,value.items);
    assert.equal(n,5);
  } finally {await db.close()}
});
