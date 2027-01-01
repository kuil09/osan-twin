import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { differences, getRelease, metadataURL, projectRelease, terms, validateReleases } from "./check-portal-releases.mjs";
import { groupedFees } from "../src/lib/catalog-sections.ts";

const read = p => JSON.parse(readFileSync(new URL("../" + p, import.meta.url)));
const catalog = read("src/lib/osan-catalog.json");
const saved = read("docs/osan-releases.json");
const item = catalog.items[0];
const current = saved.items[item.id];
const dataset = {
  "@context":"https://schema.org", "@type":"Dataset", identifier:item.id,
  url:item.url, name:current.name, alternateName:current.edition,
  dateModified:item.updated, datePublished:current.published, creator:{ name:item.provider },
  encodingFormat:"CSV", isAccessibleForFree:true, license:terms.open,
  variableMeasured:current.columns.map(name => ({name})),
};

test("공식 배포 정보는 기관·자료 ID·수정일·열 순서·이용 조건을 구별한다", async () => {
  validateReleases(catalog, saved);
  const request = async (url, init) => {
    assert.equal(url, metadataURL(item.id));
    assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");
    assert.deepEqual(Object.keys(init.headers), ["Accept"]);
    return Response.json(dataset);
  };
  assert.deepEqual(await getRelease(item, saved.checkedOn, request),current);
  const project = patch => projectRelease(item, {...dataset, ...patch}, saved.checkedOn);
  for (const change of [
    { identifier:"15097809" },{ url:"https://example.com/" },{ creator:{name:"다른 기관"} },
    { isAccessibleForFree:false },{ license:{...terms.open,url:"https://example.com/" } },
    { dateModified:"2026-02-31" },{ datePublished:"2099-09-15" },{ variableMeasured:[{}] },
  ]) assert.throws(() => project(change));
  assert.throws(() => metadataURL("1234567/../../file"));
  assert.deepEqual(differences(current,project({license:terms.type1})),["license"]);
  assert.deepEqual(differences(current,project({variableMeasured:[...dataset.variableMeasured].reverse()})),["columns"]);
  assert.deepEqual(differences(current,project({alternateName:"다른 배포 파일"})),["edition"]);
  const missing = structuredClone(saved);
  delete missing.items[item.id];
  assert.throws(()=>validateReleases(catalog,missing));
  const stale = structuredClone(saved);
  stale.items[item.id].modified="2020-01-01";
  assert.throws(()=>validateReleases(catalog,stale),/수정일/);
});

test("공식 서비스 장애·HTML 안내·인증 오류는 변경 없음으로 처리하지 않는다",async()=>{
  for (const request of [async()=>new Response("<html>화면</html>"),
    async()=>new Response("invalid", {status:401}), async()=>{throw Error("비공개 내용");}]) {
    await assert.rejects(getRelease(item, saved.checkedOn, request),{message:"포털 응답 실패 · 연결 및 JSON 형식 확인"});
  }
});

test("배포본에서 누락된 카페트 규격은 확인한 자료·금액·짝이 모두 맞을 때만 보완한다",()=>{
  execFileSync("python3",["-B","-c",`
import runpy
m = runpy.run_path("scripts/osan_catalog.py")
pk = "15097803"
def project(rows):
    return m["project_rows"](pk, m["HEADERS"][pk].split("|"), rows)
blank = ["", "", "1㎡ 미만", "2000", "2026-08-25"]
large = ["기타", "카페트", "1㎡ 이상", "4000", "2026-08-25"]
count, output = project([large, blank])
assert count == 2 and output[1][0:2] == ["카페트", "1㎡ 미만 · 2,000원 · 생활용품"]
for changed in [[blank], [large, blank, blank], [large, blank[:3]+["3000",blank[-1]]],
                [large, blank[:-1]+["2027-01-01"]], [large, blank, ["기타", "카페트", *blank[2:]]]]:
    try:
        project(changed)
    except ValueError:
        continue
    raise AssertionError("changed row accepted")
count, normal = project([["기타", "매트", *blank[2:]]])
assert count == 1 and normal[0][0] == "매트"
`]);
});

test("면적별 요금을 한 품목으로 표시하고 날짜나 단위가 다르면 숨기지 않는다",()=>{
  const fees = catalog.items.find(i=>i.id==="15097803");
  const { groups, date } = groupedFees(fees.rows);
  assert.equal(groups.length,141);
  assert.equal(date,"2026-08-25");
  assert.equal(groups.flatMap(g=>g.fees).length,220);
  assert.deepEqual(groups.find(g=>g.name==="카페트").fees.map(({spec,amount})=>[spec,amount]),
    [["1㎡ 이상","4,000원"],["1㎡ 미만","2,000원"]]);
  const mixed=groupedFees([["물품","현장 안내","2026-09-20"],["물품","1m · 100원 · 기타","2026-02-15"]]);
  assert.equal(mixed.date,"");
  assert.deepEqual(mixed.groups[0].fees[0],{spec:"현장 안내",amount:"",asOf:"2026-09-20"});
  assert.deepEqual(groupedFees([]), {groups:[],date:""});
});
