// node --experimental-strip-types --test scripts/check-osan-rentals-api.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRentalAudit } from "../src/lib/live/osan-rentals-api.ts";
import { rentalPlaces, rentalCheckedAt } from "../src/lib/osan-rentals.ts";

const fake = { listKey: "list-only", detailKey: "detail-only" };
const ids = rentalPlaces.filter(p => p.kind !== "room")
  .flatMap(p => p.desks.flatMap(d => d.items.map(i => new URL(i.url).searchParams.get("rsrc_no"))));
function row(rsrcNo) {
  return { rsrcNo, addr: "경기도 오산시 수청로 192", freeYn: "Y", rsrcAprvYn: "Y",
    usePsblYn: "Y", delYn: "N", updYmd: rentalCheckedAt };
}
const ok = data => Response.json({ resultCode: "200", data });
const auditWith = send => createRentalAudit(rentalPlaces, rentalCheckedAt, fake, send);

test("목록과 상세 승인 키를 구분하고 오산시 전체를 조회하며 12시간 동안 중복 호출을 막는다", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:00Z") });
  const calls = [];
  const before = JSON.stringify(rentalPlaces);
  const audit = auditWith(async (url, init) => {
    calls.push([url, JSON.parse(init.body), init.method, init.cache, init.redirect]);
    return ok(ids.map(row));
  });
  const [first, concurrent] = await Promise.all([audit(), audit()]);
  assert.equal(first, concurrent);
  assert.equal(await audit(), first);
  assert.deepEqual(first.review, []);
  assert.deepEqual(first.candidates, []);
  assert.equal(first.tracked, 34);
  assert.deepEqual(calls, [
    ["https://www.eshare.go.kr/eshare-openapi/rsrc/list/list-only",
      { ctpvCd: "41", sggCd: "370", pageNo: 1, numOfRows: 100 }, "POST", "no-store", "error"],
    ["https://www.eshare.go.kr/eshare-openapi/rsrc/detail/detail-only",
      { rsrcNoList: ids }, "POST", "no-store", "error"],
  ]);
  assert.equal(JSON.stringify(rentalPlaces), before);
  t.mock.timers.tick(12 * 3600 * 1000);
  await audit();
  assert.equal(calls.length, 4);
});

test("공유누리 안내 변경만 점검하고 승인 여부로 실시간 재고나 대여 가능 여부를 판단하지 않는다", async () => {
  const listed = [...ids.slice(1).map(row), row("EXTRAN01")];
  const details = ids.slice(0, -1).map(row);
  details[1].delYn = "Y";
  details[2].usePsblYn = "N";
  details[3].freeYn = "N";
  details[4].rsrcAprvYn = "N";
  details[5].updYmd = "2027-01-02";
  details[6].updYmd = "2027-02-30";
  delete details[7].freeYn;
  details[8].atpn = "<script>do not publish</script>";
  const result = await auditWith(async url => ok(url.includes("/list/") ? listed : details))();
  assert.deepEqual(result.candidates, ["EXTRAN01"]);
  assert.deepEqual(result.review.map(r => r.reasons[0]), [
    "목록 누락", "삭제", "사용 불가", "유료 전환", "미승인", "기준일 이후 변경", "수정일 검토", "상태 값 검토", "상세 누락",
  ]);
  assert.doesNotMatch(JSON.stringify(result), /do not publish|script|list-only|detail-only|available/i);
});

test("목록과 상세 모두 100건 단위로 분리한다", async () => {
  const all = Array.from({ length: 106 }, (_, i) => row("S" + i));
  const items = all.map(r => ({ name: "장비", url: "https://www.eshare.go.kr/UserPortal/Upv/UprResrcGds/index.do?rsrc_no=" + r.rsrcNo }));
  const limits = [];
  const audit = createRentalAudit([{ kind: "tool", desks: [{ items }] }], rentalCheckedAt, fake, async (_, init) => {
    const p = JSON.parse(init.body);
    if (p.pageNo) return ok(all.slice((p.pageNo - 1) * p.numOfRows, p.pageNo * p.numOfRows));
    limits.push(p.rsrcNoList.length);
    return ok(p.rsrcNoList.map(row));
  });
  assert.equal((await audit()).listed, 106);
  assert.deepEqual(limits, [100, 6]);
});

test("키 누락, 오류, 목록 중복·타지역·잘못된 응답을 정상으로 처리하지 않는다", async () => {
  let count = 0;
  await assert.rejects(createRentalAudit(rentalPlaces, rentalCheckedAt, {}, () => { count++; })(), /인증키/);
  assert.equal(count, 0);
  const id = ids[0];
  const audit = auditWith(async () => {
    count++;
    if (count === 1) throw new Error("https://www.eshare.go.kr/eshare-openapi/rsrc/list/list-only");
    return ok(ids.map(row));
  });
  await assert.rejects(audit(), { message: "공유누리 list 연결 실패" });
  assert.deepEqual((await audit()).review, []);
  assert.equal(count, 3);
  for (const reply of [
    Response.json({ resultCode: "401", data: ids.map(row) }),
    Response.json({ resultCode: "200", items: [] }),
    new Response("detail-only", { status: 403 }),
    new Response("<p>login</p>"),
    ok([]), ok([row(id), row(id)]), ok([{ ...row(id), addr: "경기도 화성시" }]),
  ]) {
    await assert.rejects(auditWith(async () => reply)(), error => /^공유누리/.test(error.message) && !error.message.includes("detail-only"));
  }
  await assert.rejects(auditWith(async url => ok([row(url.includes("/list/") ? id : "NOT_REQUESTED")]))(), /상세 자원번호/);
});
