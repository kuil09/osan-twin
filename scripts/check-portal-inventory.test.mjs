import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const csv = read("public/osan-portal-inventory.csv");
const table = csv.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/).map(line => {
  // This export always quotes every field and keeps a menu on one line.
  const fields = [...line.matchAll(/"((?:[^"]|"")*)"/g)];
  assert.equal(fields.map(m => m[0]).join(","), line);
  return fields.map(m => m[1].replaceAll('""', '"'));
});
const rows = table.slice(1).map(values => Object.fromEntries(table[0].map((name, i) => [name, values[i]])));
const row = n => rows[n - 1];
const totals = predicate => rows.filter(predicate).length;

test("포털 메뉴 순서·조사 원본 12열과 공개 범위 유지", () => {
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(rows.length, 502);
  assert.equal(new Set(rows.map(r => r["원문 URL"])).size, 499);
  assert.equal(new Set(rows.map(r => r["메뉴 구분"])).size, 21);
  const original = JSON.stringify(table.map(values => values.slice(0, 12)));
  assert.equal(createHash("sha256").update(original).digest("hex"),
    "291a10fafb86266e842aad36d6536d9d882d5248f443a61702c7494d9ee0bf17");
  assert.equal(totals(r => r["조사 근거 URL"]), 367);
  table.forEach(values => {
    assert.equal(values.length, 22);
    for (const v of values) assert.doesNotMatch(v, /^[=+@-]/);
  });
  rows.forEach((r,i) => {
    assert.equal(Number(r["원문 순번"]), i+1);
    assert.equal(r["검토 기준일"], "2026-12-31");
  });
  assert.equal(row(4)["조사 근거 URL"], "");
  assert.equal(row(4)["앱에서 여는 URL"], "");
});

test("직접 여는 링크마다 구현 파일·경로를 대조하고 근거 자료와 구분", () => {
  const urls = new Set();
  for (const r of rows) {
    const url = r["앱에서 여는 URL"];
    const state = r["앱 연결 판정"];
    const path = r["앱 이용 경로"];
    const file = r["구현 근거 파일"];
    assert.equal(Boolean(url), ["원문 링크","별도 링크"].includes(state));
    assert.equal(Boolean(path), Boolean(url) || state === "관련 자료");
    assert.equal(Boolean(file), Boolean(path));
    if (!file) continue;
    assert.match(file, /^src\/(?:lib|components)\/[\w/-]+\.(?:json|tsx?)$/);
    const source = read(file);
    assert.ok(r["주민이 할 일"] && r["갱신 또는 점검 계획"]);
    if (!url) {
      assert.ok(source.includes(path.split(" › ")[1] === "생활정보" ? path.split(" › ")[2] : path.split(" › ")[1]));
      continue;
    }
    const u = new URL(url);
    assert.equal(u.protocol, "https:");
    assert.equal(u.username + u.password, "");
    for (const key of u.searchParams.keys()) assert.doesNotMatch(key, /session|token|secret|password|api.?key|auth|phone|email/i);
    assert.equal(state, url === r["원문 URL"] ? "원문 링크" : "별도 링크");
    if (u.hostname === "www.gov.kr") {
      assert.ok(source.includes('"https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=" + p.code'));
      assert.ok(source.includes('code: "' + u.searchParams.get("CappBizCD") + '"'));
    } else assert.ok(source.includes(JSON.stringify(url)), path);
    urls.add(url);
  }
  assert.equal(urls.size,94);
  assert.equal(totals(r => r["앱 연결 판정"] === "원문 링크"),71);
  assert.equal(totals(r => r["앱 연결 판정"] === "별도 링크"),41);
  assert.equal(totals(r => r["주소 대조"] === "다른 호스트" && r["앱에서 여는 URL"]),27);
  assert.equal(totals(r => r["주소 대조"] === "다른 호스트" && r["앱에서 여는 URL"] === r["조사 근거 URL"]),11);
  assert.equal(new Set(["원문 URL","조사 근거 URL","앱에서 여는 URL"].map(k => new URL(row(163)[k]).hostname)).size,3);
});

test("기관 공지 순환·공개 API·RSS와 본인 처리 구분", () => {
  assert.equal(totals(r => r["주민이 할 일"]),172);
  assert.equal(totals(r => r["이용 조건과 주의점"]),89);
  for (const r of rows) {
    if (r["앱 자료 수집"]) assert.ok(r["갱신 또는 점검 계획"]);
    if (r["갱신 또는 점검 계획"] && !r["앱 자료 수집"]) assert.match(r["갱신 또는 점검 계획"],/^수동 계획/);
    if (/본인|직접|방문 신청/.test(r["이용 구분"])) {
      assert.ok(r["주민이 할 일"]);
      assert.equal(r["앱 자료 수집"], "");
    }
  }
  for (let i=134; i<=141; i++) {
    assert.ok(row(i)["앱 이용 경로"].includes(row(i)["메뉴명"]));
    assert.match(row(i)["갱신 또는 점검 계획"], /10곳 중 2곳.*30시간/);
  }
  for (const i of [160,181]) assert.match(row(i)["갱신 또는 점검 계획"],/10곳 중 2곳.*30시간/);
  assert.match(row(144)["갱신 또는 점검 계획"],/12시간/);
  for (const i of [225,249]) assert.match(row(i)["갱신 또는 점검 계획"],/24시간/);
  const schools = rows.slice(214,260);
  assert.ok(schools.every(r => r["앱 이용 경로"].includes(r["메뉴명"])));
  assert.deepEqual(schools.filter(r => r["앱 자료 수집"]).map(r => r["메뉴명"]),["운암초등학교","운암중학교"]);
  for (const i of [11,12,76]) assert.match(row(i)["앱 자료 수집"], /^공개 API/);
  assert.match(row(87)["업무 방식"], /로그인/);
  for(const n of [325,370]) {
    assert.match(row(n)["앱 자료 수집"],/^공개 게시판/);
    assert.match(row(n)["갱신 또는 점검 계획"],/24시간/);
  }
  for(const n of [22,423])assert.match(row(n)["갱신 또는 점검 계획"],/1시간에 최대 1회/);
  assert.equal(row(425)["앱 자료 수집"], "");
  assert.match(row(426)["앱 자료 수집"], /^공개 게시판/);
  assert.ok(!rows.some(r => r["앱 자료 수집"].includes("RSS")));
  assert.match(read("src/lib/live/events.ts"), /news\.google\.com\/rss\/search/);
});
