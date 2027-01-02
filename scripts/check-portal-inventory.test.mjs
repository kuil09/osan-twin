import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const csv = read("public/osan-portal-inventory.csv");
const doc = read("docs/osan-portal-inventory.md");
const table = csv.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/).map(line => {
  // This export always quotes every field and keeps a menu on one line.
  const fields = [...line.matchAll(/"((?:[^"]|"")*)"/g)];
  assert.equal(fields.map(m => m[0]).join(","), line);
  return fields.map(m => m[1].replaceAll('""', '"'));
});
const rows = table.slice(1).map(values => Object.fromEntries(table[0].map((name, i) => [name, values[i]])));
const row = n => rows[n - 1];
const totals = predicate => rows.filter(predicate).length;
const numbers = predicate => rows.filter(predicate).map(r=>Number(r["원문 순번"]));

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
    assert.equal(r["검토 기준일"], "2027-01-01");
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
    if (state === "보관본만 대조") {
      assert.equal(file, "data/events.json");
      assert.match(r["앱 자료 수집"], /^보관본 · /);
      continue;
    }
    assert.equal(Boolean(file), Boolean(path));
    if (!file) continue;
    assert.match(file, /^src\/(?:lib|components)\/[\w/-]+\.(?:json|tsx?)$/);
    const source = read(file);
    assert.ok(r["주민이 할 일"] && r["갱신 또는 점검 계획"]);
    if (!url) {
      const pathParts=path.split(" › ");
      assert.ok(source.includes(pathParts[0] === "생활편의" ? pathParts[3] : pathParts[1]),path);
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
  assert.deepEqual(numbers(r => r["앱 연결 판정"] === "보관본만 대조"), [26,180,426,428,436,437]);
  assert.equal(totals(r => r["앱 연결 판정"] === "관련 자료"),5);
  assert.deepEqual(numbers(r=>r["앱 이용 경로"].startsWith("생활편의 › 생활 안내·예약 › 생활정보 › ")),[54,78,98,324,480]);
  assert.deepEqual(numbers(r=>r["앱 이용 경로"].startsWith("일자리·지원 › 기업·협동조합 지원 › ")),[117,159]);
  assert.equal(row(91)["앱 이용 경로"],"일정·공지 › 공지·소식 또는 생활편의 › 날씨·안전 › 재난문자·대피시설·침수 지도 › 생활안전지도");
  for (const i of [5,19]) assert.match(row(i)["앱 이용 경로"], /^시정·의정 › 공식 기록과 현역 의원 확인/);
  assert.equal(totals(r => r["주소 대조"] === "다른 호스트" && r["앱에서 여는 URL"]),27);
  assert.equal(totals(r => r["주소 대조"] === "다른 호스트" && r["앱에서 여는 URL"] === r["조사 근거 URL"]),11);
  assert.equal(new Set(["원문 URL","조사 근거 URL","앱에서 여는 URL"].map(k => new URL(row(163)[k]).hostname)).size,3);
});

test("운영 경로별 행 수를 문서와 대조하고 기관에서 본인이 처리하는 업무와 구분한다", () => {
  assert.equal(totals(r => r["주민이 할 일"]),172);
  assert.equal(totals(r => r["이용 조건과 주의점"]),89);
  assert.equal(totals(r => r["갱신 또는 점검 계획"]),180);
  assert.equal(totals(r => r["갱신 또는 점검 계획"].startsWith("수동 계획")),115);
  assert.equal(totals(r => r["앱 자료 수집"]),70);
  for (const [method, count] of Object.entries({"공개 API":47,"공식 피드":4,"보관본":12,"대조 자료":2,"저장 자료":5})) {
    assert.equal(totals(r => r["앱 자료 수집"].startsWith(method + " · ")), count);
    assert.ok(doc.includes("| " + method + " | " + count + " |"));
  }
  for (const r of rows) {
    assert.notEqual(r["앱 연결 판정"],"수집 경로만 대조");
    assert.doesNotMatch(r["앱 자료 수집"],/공개 게시판|공개 공연 목록|검색 RSS/);
    assert.doesNotMatch(r["갱신 또는 점검 계획"],/6시간 회차|30시간|90분 캐시|24시간에 최대|1시간에 최대/);
    if (r["앱 자료 수집"]) assert.ok(r["갱신 또는 점검 계획"]);
    if (r["갱신 또는 점검 계획"] && !r["앱 자료 수집"]) assert.match(r["갱신 또는 점검 계획"],/^수동 계획/);
    if (/본인|직접|방문 신청/.test(r["이용 구분"])) {
      assert.ok(r["주민이 할 일"]);
      assert.equal(r["앱 자료 수집"], "");
    }
  }
  for (const i of [134,135,136,137,138,139,140,141,144]) {
    assert.ok(row(i)["앱 이용 경로"].includes(row(i)["메뉴명"]));
    assert.equal(row(i)["앱 자료 수집"], "");
    assert.match(row(i)["갱신 또는 점검 계획"], /^수동 계획 .*원문/);
  }
  for (const i of [11,12,76]) assert.match(row(i)["앱 자료 수집"], /^공개 API/);
  assert.match(row(87)["업무 방식"], /로그인/);
});

test("나이스 48개교 중 조사표에 있는 44개교와 대학 2곳의 자료 경로를 구별한다", () => {
  const schools = rows.slice(214,260);
  const source = read("src/lib/school-meals.ts");
  const names = new Set([...source.matchAll(/\[\s*"([^"]+)",\s*"\d{7}",/g)].map(m=>m[1]));
  assert.equal(names.size,48);
  for (const r of schools) {
    assert.ok(r["앱 이용 경로"].includes(r["메뉴명"]));
    if (r["메뉴명"].endsWith("대학교")) {
      assert.equal(r["앱 자료 수집"],"");
      continue;
    }
    assert.ok(names.delete(r["메뉴명"]), r["메뉴명"]);
    assert.match(r["앱 자료 수집"],/^공개 API · 나이스 학사일정·급식 .*정식 인증키 필요/);
    assert.match(r["갱신 또는 점검 계획"],/2시간마다 4개교.*5시대 남은 학교 점검.*급식.*30분.*학교 공지는 수동 대조/);
  }
  assert.deepEqual([...names].sort(),["경기오산소프트웨어고등학교","가수중학교","마루초등학교","마루고등학교"].sort());
  for (const name of names) assert.ok(doc.includes(name));
  assert.equal(totals(r=>r["앱 자료 수집"].includes("나이스")),44);
  const schedule = read("src/lib/live/local-refresh.ts");
  const meals = read("src/app/api/school-meals/route.ts");
  const notices = read("src/lib/live/notice-feed.ts");
  for (const code of [schedule,meals]) {
    assert.match(code,/process\.env\.NEIS_API_KEY/);
    assert.match(code,/providerKey\(process\.env\.NEIS_API_KEY\)/);
    assert.doesNotMatch(code,/\bfetch\s*\(/);
    assert.match(code,/\bproviderJson(?:<[^;]+?>)?\("neis",\s*"(?:SchoolSchedule|mealServiceDietInfo)"/);
    assert.match(code,/redirect:\s*"error"/);
  }
  const requests=read("src/lib/live/provider-request.ts");
  assert.match(requests,/\^sample/);
  assert.equal(requests.match(/\bfetch\s*\(/g)?.length,1);
  assert.match(schedule,/new URL\(scheduleEndpoint\)/);
  assert.ok(notices.includes("https://open.neis.go.kr/hub/SchoolSchedule"));
  assert.ok(meals.includes("https://open.neis.go.kr/hub/mealServiceDietInfo"));
  assert.doesNotMatch(notices,/\bfetch\s*\(/);
});

test("민원편람과 회의록은 대조일을, 기관 게시물은 저장일과 개별 원문을 보존한다", () => {
  const board = read("src/lib/live/portal-board.ts");
  assert.doesNotMatch(board,/\bfetch\s*\(|fetchText|scrapeBoard/);
  assert.match(board,/fetchedAt:\s*null/);
  assert.match(board,/reviewedAt:/);
  for (const i of [325,370]) {
    assert.match(row(i)["앱 자료 수집"],/^대조 자료 · /);
    assert.match(row(i)["갱신 또는 점검 계획"],/^2026-12-31 대조 .*원문/);
  }
  const archive = JSON.parse(read("data/events.json"));
  const saved = archive.generated_at_kst.slice(0,10);
  const publications = new Set(archive.events.filter(e=>e.source_type==="official_board" &&
    Date.parse(e.published_at_kst)<=Date.parse(archive.generated_at_kst) && !e.title.includes("공시송달"))
    .flatMap(e=>e.sources).filter(s=>["https://www.osan.go.kr","https://www.osancouncil.go.kr","https://www.osuc.or.kr"]
      .includes(new URL(s.url).origin)).map(s=>s.publisher));
  assert.ok(doc.includes(saved));
  assert.deepEqual(numbers(r=>r["앱 자료 수집"].startsWith("보관본 · ")), [5,18,22,23,26,180,423,426,428,431,436,437]);
  for (const r of rows.filter(r=>r["앱 자료 수집"].startsWith("보관본 · "))) {
    const publisher = r["앱 자료 수집"].slice("보관본 · ".length);
    const names = publisher==="오산도시공사 채용공고·소식알림"
      ? ["오산도시공사 채용공고","오산도시공사 소식알림"] : [publisher];
    for (const name of names) assert.ok(publications.has(name), name);
    assert.ok(r["갱신 또는 점검 계획"].startsWith(saved + " 저장"));
    assert.match(r["갱신 또는 점검 계획"],/개별 원문/);
  }
});

test("시 공식 피드와 문화재단 영상을 해당 기관 행에만 표시한다", () => {
  assert.deepEqual(numbers(r=>r["앱 자료 수집"].includes("RSS")), [1,122]);
  assert.deepEqual(numbers(r=>r["앱 자료 수집"].includes("Atom")), [1,122,160,181]);
  for (const i of [1,122,160,181]) assert.match(row(i)["갱신 또는 점검 계획"], /채널별 30분/);
  assert.equal(row(425)["앱 자료 수집"], "");
  assert.match(row(426)["앱 자료 수집"], /^보관본 · 오산시청 보도자료/);
  assert.ok(read("src/lib/live/civic-posts.ts").includes("https://rss.blog.naver.com/"));
  assert.ok(read("src/lib/live/youtube.ts").includes("https://www.youtube.com/feeds/videos.xml?channel_id="));
});

test("#172 소식·시의회에서 검색 피드와 기관 게시판 HTML을 자동 수집하지 않는다", () => {
  const events = read("src/lib/live/events.ts");
  const civic = read("src/app/api/civic-feed/route.ts")+"\n"+read("src/lib/live/mp-videos.ts");
  assert.doesNotMatch(events, /news\.google\.com|\bfetch\s*\(|portalList\s*\(/);
  assert.match(events, /cityFeed/);
  assert.match(events, /channelUploads/);
  for (const code of [events, civic]) {
    assert.doesNotMatch(code, /fetchText|scrapeBoard|fetchCouncilPress|<t(?:body|r|d)\b|list_tit|goTo\.view/);
  }
  assert.equal(civic.match(/\bfetch\s*\(/g)?.length, 1);
  assert.match(civic, /fetch\(feedUrl,/);
  assert.match(civic, /youtube\.com\/feeds\/videos\.xml/);
  assert.match(civic, /councilRefreshed:\s*false/);
});
