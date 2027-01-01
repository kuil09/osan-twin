// node --experimental-strip-types --test scripts/check-osan-rentals.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { rentalCheckedAt, rentalPlaces, rentalsFor } from "../src/lib/osan-rentals.ts";

registerHooks({
  resolve(id, ctx, next) {
    if (["./SharePlace", "./OsanRentals", "./useMediaDialog"].includes(id)) {
      return next(new URL(id + (id === "./useMediaDialog" ? ".ts" : ".tsx"), ctx.parentURL).href, ctx);
    }
    if (id === "next/image") return next("next/image.js", ctx);
    if (id.endsWith(".module.css")) return { url: "data:text/javascript,export%20default%20%7B%7D", shortCircuit: true };
    if (id.startsWith("@/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, ctx);
    if (id.endsWith(".json")) return { ...next(id, ctx), importAttributes: { type: "json" } };
    return next(id, ctx);
  },
  load(url, ctx, next) {
    if (!/(?:OsanRentals|RentalDirectory|SharePlace)\.tsx$/.test(url)) return next(url, ctx);
    const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return { format: "module", source, shortCircuit: true };
  },
});
const { OsanRentals } = await import("../src/components/OsanRentals.tsx");
const { RentalDirectory } = await import("../src/components/RentalDirectory.tsx");
const { rentalId } = await import("../src/lib/share-eligibility.ts");
const show = placeName => renderToStaticMarkup(createElement(OsanRentals, { placeName }));
const items = place => place.desks.flatMap(d => d.items);

test("공유한 시설만 펼쳐서 보여 주고 개별 자원 대신 시설 단위로 한 번만 공유한다", () => {
  for (const place of rentalPlaces) {
    const html = renderToStaticMarkup(createElement(RentalDirectory, { sharedId: rentalId(place) }));
    assert.match(html, /대여시설 목록으로/);
    assert.equal((html.match(/<details\b/g) ?? []).length, 1);
    assert.match(html, /<details[^>]* open=""/);
    assert.ok(html.includes('aria-label="' + place.name + ' 공유하기"'));
    assert.equal((html.match(/aria-haspopup="dialog"/g) ?? []).length, 1);
    for (const item of items(place)) assert.ok(html.includes(item.name));
  }
  assert.equal(renderToStaticMarkup(createElement(OsanRentals, { focusedId: "room/없는 시설" })), "");
});

test("공유누리 물품과 오산시 교육포털 개별 공간은 중복 없이 각 신청 기관으로 연결된다", () => {
  const all = show();
  assert.ok(all.includes(rentalCheckedAt));
  const urls = new Set();
  const sizes = { tool: 0, device: 0, room: 0 };
  for (const place of rentalPlaces) {
    const html = show(place.name);
    assert.deepEqual(rentalsFor(place.name), [place]);
    for (const desk of place.desks) {
      assert.match(desk.phone, /^031-\d{3,4}-\d{4}$/);
      assert.ok(html.includes("tel:" + desk.phone.replaceAll("-", "")));
    }
    for (const { name, url } of items(place)) {
      sizes[place.kind]++;
      assert.ok(!urls.has(url), name);
      urls.add(url);
      if (place.kind === "room") {
        assert.match(url, /^https:\/\/www\.osanedu\.go\.kr\/spc\/spc0101\/selectApplyDetail\.do\?lrnSpceSeq=\d+$/);
      } else {
        assert.match(url, /^https:\/\/www\.eshare\.go\.kr\/UserPortal\/Upv\/UprResrcGds\/index\.do\?rsrc_no=[A-Z]{2}\d{2}[A-Z]\d{7}$/);
      }
      assert.ok(html.includes(`href="${url}"`) && all.includes(`href="${url}"`));
      assert.ok(html.includes(name));
    }
  }
  assert.deepEqual(sizes, { tool: 32, device: 2, room: 23 });
  assert.doesNotMatch(all, /로그인 완료|예약 가능|재고 있음|즉시 대여|미확인|jsessionid|serviceKey/i);
});

test("건물과 실제 입주 시설만 연결하고 유사 이름, 독립 증축동, 빈 명칭은 분리한다", () => {
  for (const key of ["세교복지타운", "세교복지타운수영장", " 오산세교복지타운 "]) {
    const html = show(key);
    assert.match(html, /충전 해머드릴/);
    assert.match(html, /신분증.*3일째/);
    assert.doesNotMatch(html, /오산지사|사다리|도서관/);
  }
  for (const key of ["", " ", "원동초등학교", "원동초 스포츠센터 정류장", "소리울", "오산시청", "중앙도서관 주차장"]) {
    assert.equal(show(key), "");
  }
  assert.match(show("원동초스포츠센터"), /3단 광폭사다리/);
  assert.match(show("오산종합운동장"), /점프스타터/);
  assert.doesNotMatch(show("오산종합운동장"), /신분증|3일째/);
  assert.match(show("오산시립쉼터공원"), /공원 대표.*031-378-9681/);
  assert.match(show("국민건강보험공단 오산지사"), /반출 여부/);
});

test("도서관 약칭을 통합하고 공연 신청 인원과 연습실 연락처를 구별한다", () => {
  const branches = JSON.parse(readFileSync(new URL("../src/lib/map/municipal-libraries.json", import.meta.url), "utf8"));
  for (const place of rentalPlaces.filter(p => p.kind === "room")) {
    const fullName = "오산시 " + place.name;
    assert.ok(branches.some(b => b.name === fullName));
    assert.equal(show(fullName), show(place.name));
  }
  const html = show("소리울도서관");
  assert.match(html, /031-8036-6672.*보컬실.*031-8036-6674.*소리울아트리움.*50~200명/);
  assert.match(html, /당일 신청과 취소/);
  assert.doesNotMatch(html, /20~200명|공유누리|세교복지타운/);
  assert.match(show("양산도서관"), /lrnSpceSeq=527/);
});

test("원동초 수영장 공사 안내는 한국 날짜로 종료하고 물품 대여 중단으로 해석하지 않는다", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-31T14:59:59Z") });
  const during = show("원동초 스포츠센터");
  assert.match(during, /수영장 공사/);
  assert.doesNotMatch(during, /대여 중단/);
  t.mock.timers.tick(1000);
  assert.doesNotMatch(show("원동초 스포츠센터"), /수영장 공사/);
});
