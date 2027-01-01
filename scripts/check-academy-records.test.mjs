// node --experimental-strip-types --test scripts/check-academy-records.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { academyRecord } from "../src/lib/academy-records.ts";

const today = "2027-01-01";
const fixture = Object.freeze({
  ATPT_OFCDC_SC_CODE: "J10", ADMST_ZONE_NM: "오산시", REG_STTUS_NM: "개원",
  ACA_ASNUM: "0000012345", ACA_NM: "예시 학원", ACA_INSTI_SC_NM: "학원",
  FA_RDNMA: " 경기도 오산시   예시로 12-3, ", FA_RDNDA: ", 2층 일부 (오산동)",
  REALM_SC_NM: "입시.검정 및 보습", LE_CRSE_NM: "보습·논술", LE_ORD_NM: "보통교과",
  FA_TELNO: "(031) 123-4567", LOAD_DTM: "20261231",
  THCC_OTHBC_YN: "Y", PSNBY_THCC_CNTNT: "수학(중등1,2)/월수금:250000, 미술:200000",
  CAA_BEGIN_YMD: " ", CAA_END_YMD: "99991231",
});
const read = (changes = {}, day = today) => academyRecord({ ...fixture, ...changes }, day);

test("허용한 필드만 새 객체에 담고 앞자리 0, 주소, 동, 과정, 연계일을 보존한다", () => {
  assert.deepEqual(read({ FOUNDER: "노출 금지", TOFOR_SMTOT: 123, DTM_RCPTN_ABLTY_NMPR_SMTOT: 43 }), {
    id: "0000012345", name: "예시 학원", kind: "학원", category: "교과·입시", course: "보습·논술",
    address: "경기도 오산시 예시로 12-3 2층 일부 (오산동)", dong: "오산동",
    phone: "031-123-4567", loaded: "2026-12-31",
    fees: [{ name: "수학(중등1,2)/월수금", won: 250000 }, { name: "미술", won: 200000 }],
  });
  const item = read({ ACA_ASNUM: "010", ACA_INSTI_SC_NM: "교습소", FA_RDNDA: " 103호 （ 원동, 예시빌딩）",
    LE_CRSE_NM: " ", LOAD_DTM: "20270229", REALM_SC_NM: null });
  assert.equal(item.kind, "교습소");
  assert.equal(item.id, "010");
  assert.equal(item.dong, "원동");
  assert.equal(item.category, "종합·기타");
  assert.equal(item.course, "보통교과");
  assert.equal(item.loaded, undefined);
  assert.equal(read({ FA_RDNDA: null }).address, "경기도 오산시 예시로 12-3");
});

test("주거동이 뒤에 오는 호수도 최소화하되 상가 층과 호수는 보존한다", () => {
  for (const detail of ["201동 302호 (원동)", "302호(원동, 예시 201동)", "302호 (원동, 예시아파트)"]) {
    assert.equal(read({FA_RDNDA:detail}).address, "경기도 오산시 예시로 12-3 (원동)");
  }
  assert.equal(read({FA_RDNDA:"302호 (원동, 예시아파트 상가)"}).address,
    "경기도 오산시 예시로 12-3 302호 (원동, 예시아파트 상가)");
});

test("경기도교육청 개원 기관을 실주소로 선별하며 행정구역 표기만으로 판단하지 않는다", () => {
  assert.equal(read({ ADMST_ZONE_NM: "화성시" }).id, fixture.ACA_ASNUM);
  for (const overrides of [
    { ATPT_OFCDC_SC_CODE: "B10" }, { REG_STTUS_NM: "폐원" }, { REG_STTUS_NM: "휴원" },
    { FA_RDNMA: "경기도 화성시 오산동 예시로 12" }, { FA_RDNMA: "경기도 오산시장길 1" },
    { FA_RDNMA: "서울특별시 예시구 경기도 오산시 예시로 12" },
  ]) assert.equal(read({ ...overrides, ACA_NM: null }), null);
});

test("오산 개원 행의 필수값 오류에 이름·주소·전화·원문을 싣지 않는다", () => {
  for (const changes of [
    { ACA_ASNUM: "12" }, { ACA_ASNUM: "12345678901" }, { ACA_ASNUM: "A123" },
    { ACA_NM: "" }, { ACA_NM: "010-1234-5678" }, { ACA_NM: "테스트 <script>" },
    { FA_RDNMA: null }, { FA_RDNMA: "경기도 오산시" }, { FA_RDNMA: "경기도 오산시 예시로 12 https://example.invalid" },
    { ACA_INSTI_SC_NM: "학교" },
  ]) assert.throws(() => read(changes), { message: /^나이스 학원 필수 항목 오류 \([A-Z_]+\)$/ });
});

test("전화는 공식 연락처 칸의 031·070 단일 번호만 쓰고 자유 입력 칸의 번호는 삭제한다", () => {
  assert.equal(read({ FA_TELNO: "07012345678" }).phone, "070-1234-5678");
  for (const value of ["010-1234-5678", "02-123-4567", "031-123-4567 / 010-1234-5678", null])
    assert.equal(read({ FA_TELNO: value }).phone, undefined);
  const row = read({
    ACA_NM: "예시학원 010-1111-2222", FA_RDNMA: "경기도 오산시 예시로 12, 전화 031.333.4444",
    FA_RDNDA: "2층 (오산동) 070-1234-5678", LE_CRSE_NM: "보습 010 2121 1111",
    FA_TELNO: null, PSNBY_THCC_CNTNT: "수학 010-1234-5678:200000",
  });
  assert.equal(row.name, "예시학원");
  assert.equal(row.address, "경기도 오산시 예시로 12 2층 (오산동)");
  assert.equal(row.course, "보습");
  assert.doesNotMatch(JSON.stringify(row), /010|031|070/);
  for (const suffix of ["(010-1234-5678)", "０１０－１２３４－５６７８", "010‑1234‑5678", "+82 10-1234-5678", "(031) 123-4567"])
    assert.equal(read({ ACA_NM: "예시학원 " + suffix }).name, "예시학원");
});

test("교습비 공개 동의가 있는 양수 금액만 보이고 묶음 과목의 쉼표를 보존한다", () => {
  for (const value of [null, "N", "y", true]) assert.equal(read({ THCC_OTHBC_YN: value }).fees, undefined);
  for (const value of [null, " ", "수학:0", "영어:무료", "미술:-1", "합계:1.5", ":3000", "과목:01012345678"])
    assert.equal(read({ PSNBY_THCC_CNTNT: value }).fees, undefined);
  assert.deepEqual(read({ PSNBY_THCC_CNTNT: "1국어,영어,수학,과학,사회:300000, 2국어,영어,수학,과학,사회:270000" }).fees, [
    { name: "1국어,영어,수학,과학,사회", won: 300000 },
    { name: "2국어,영어,수학,과학,사회", won: 270000 },
  ]);
  assert.deepEqual(read({ PSNBY_THCC_CNTNT: "미술:0, 음악: 130,000원, 피아노:100000" }).fees,
    [{ name: "음악", won: 130000 }, { name: "피아노", won: 100000 }]);
  assert.deepEqual(read({ PSNBY_THCC_CNTNT: "국어:미정, 영어,수학:160000, 미술:0, 음악:200000" }).fees,
    [{ name: "영어,수학", won: 160000 }, { name: "음악", won: 200000 }]);
});

test("분야 코드와 빈 과정명을 처리한다", () => {
  for (const [input, expected] of Object.entries({
    "예능(대)": "예능", 국제화: "외국어", "종합(대)": "종합·기타", "기타(대)": "종합·기타",
    "기예(대)": "종합·기타", 독서실: "독서실", 직업기술: "직업·기술", 정보: "직업·기술",
  })) assert.equal(read({ REALM_SC_NM: input }).category, expected);
  assert.equal(read({ LE_CRSE_NM: null, LE_ORD_NM: null }).course, undefined);
});

test("휴원은 유효한 시작일과 종료일 양끝을 포함하고 누락·과거·잘못된 날짜는 제외한다", () => {
  const pause = { CAA_BEGIN_YMD: "20261231", CAA_END_YMD: "20270102" };
  for (const day of ["2026-12-31", "2027-01-01", "2027-01-02"]) assert.equal(read(pause, day).paused, true);
  for (const day of ["2026-12-30", "2027-01-03"]) assert.equal(read(pause, day).paused, undefined);
  assert.equal(read({ CAA_BEGIN_YMD: "20261231", CAA_END_YMD: "99991231" }).paused, true);
  for (const value of [" ", null, "20260229", "20261301", "202612"]) assert.equal(read({ CAA_BEGIN_YMD: value }).paused, undefined);
});
