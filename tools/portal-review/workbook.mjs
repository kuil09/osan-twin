import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { Workbook, SpreadsheetFile, FileBlob } from "@oai/artifact-tool";
if (process.argv.length !== 5) throw new Error("Expected preview directory, output.xlsx and report.json");
const data = JSON.parse(await fs.readFile(process.argv[4], "utf-8"));
const root = process.argv[2],
  file = process.argv[3];
const wb = Workbook.create({ defaultFont: "Helvetica Neue" });
const teal = "#075C68",
  ink = "#173744",
  muted = "#476372",
  blue = "#175385",
  soft = "#F3F8F9",
  warn = "#883C14";
const ch = (i) => String.fromCharCode(65 + i);
const matrix = (s, address, items) => {
  s.getRange(address).values = items;
};
const style = (s, address, f) => {
  s.getRange(address).format = f;
};
const num = (v) => (v === "" ? null : Number(v));
const date = (v) => (v ? Math.round(Date.parse(v + "T00:00:00Z") / 86400000) + 25569 : null);
const hyperlink = (url, label) => {
  assert.ok(/^https?:\/\//.test(url) && !url.includes('"') && url.length <= 255);
  return `=HYPERLINK("${url}","${String(label).replaceAll('"', '""')}")`;
};
const header = {
  fill: "#DBEEF0",
  font: { name: "Helvetica Neue", bold: true, size: 10, color: teal },
  verticalAlignment: "center",
  wrapText: true,
};
const std = {
  font: { name: "Helvetica Neue", size: 10, color: ink },
  verticalAlignment: "center",
  wrapText: true,
};
const current = wb.worksheets.add("검토 요약");
const shots = [];
const links = (s, letter, from, formulas) => {
  let range = s.getRange(`${letter}${from}:${letter}${from + formulas.length - 1}`);
  range.formulas = formulas.map((x) => [x]);
  range.format.font = { name: "Helvetica Neue", size: 10, color: blue, underline: "single" };
};
function dimension(s, sizes, last = 10, offset = 0) {
  for (let i = 0; i < sizes.length; i++) {
    let a = ch(i + offset);
    s.getRange(`${a}1:${a}${last}`).format.columnWidthPx = sizes[i];
  }
}

function lineCount(t, px) {
  if (t == null || typeof t !== "string" || !t.length) return 1;
  return t
    .split("\n")
    .map((u) => Math.ceil([...u].reduce((q, x) => q + (x.charCodeAt(0) > 300 ? 14 : 8), 0) / (px - 18)))
    .reduce((a, b) => a + b, 0);
}
const tables = [];
function records(
  title,
  id,
  cols,
  values,
  { fixed = 2, numeric = [], dates = [], shade = null, hyper = {}, inspectTo = "H", height = 31 } = {},
) {
  const s = wb.worksheets.add(title);
  s.showGridLines = true;
  const last = values.length + 1,
    end = ch(cols.length - 1);
  const entire = `A1:${end}${last}`;
  matrix(s, entire, [cols.map((c) => c[0]), ...values]);
  const table = s.tables.add(entire, true, id);
  table.style = "TableStyleLight1";
  table.showBandedRows = false;
  table.showFilterButton = true;
  tables.push([title, entire, values.length]);
  style(s, `A2:${end}${last}`, std);
  style(s, `A1:${end}1`, header);
  s.getRange(`A1:${end}1`).format.rowHeightPx = 39;
  dimension(
    s,
    cols.map((c) => c[1]),
    last,
  );
  s.getRange(`A2:A${last}`).format.rowHeightPx = height;
  for (const [i, line] of values.entries()) {
    const lines = Math.max(...line.map((t, k) => lineCount(t, cols[k][1])));
    if (lines > 1) s.getRange(`A${i + 2}`).format.rowHeightPx = Math.max(height, 20 * lines + 15);
    if (shade !== null) {
      const label = line[shade],
        address = ch(shade) + (i + 2);
      const pair = {
        "우선 검증": ["#DCF2ED", "#075B4D"],
        "시범 대조": ["#E6F0FA", "#1E5073"],
        보류: ["#FCEAE2", "#833C25"],
        "추가 확인": ["#FFF2D9", "#864810"],
        "교정 반영": ["#F0EBFA", "#614898"],
        "상한 5만 행": ["#FFF2D9", "#864810"],
        "원문 별도 확인": ["#FFF2D9", "#864810"],
        "교체 검토": ["#FFF2D9", "#864810"],
      }[label];
      if (pair)
        style(s, address, {
          fill: pair[0],
          font: { bold: true, color: pair[1], size: 10 },
          wrapText: true,
          verticalAlignment: "center",
        });
    }
  }
  for (const k of numeric) s.getRange(`${k}2:${k}${last}`).setNumberFormat("#,##0");
  for (const k of dates) s.getRange(`${k}2:${k}${last}`).setNumberFormat("yyyy-mm-dd");
  for (const [key, formulas] of Object.entries(hyper)) links(s, key, 2, formulas);
  s.freezePanes.freezeRows(1);
  if (fixed) s.freezePanes.freezeColumns(fixed);
  shots.push([s, `A1:${inspectTo}${Math.min(last, 7)}`]);
  return s;
}
const decision = records(
  "도입 판단",
  "Decisions",
  [
    ["순위", 70],
    ["판정", 110],
    ["제안", 206],
    ["오산에서 확인한 내용", 350],
    ["주민이 할 수 있는 일", 294],
    ["검증 순서", 270],
    ["출시 전 제한", 272],
    ["기준 및 갱신 시점", 217],
    ["갱신 제안", 214],
    ["요금과 권리", 220],
    ["대표 유형", 132],
    ["원문 열기", 128],
    ["관련 ID", 174],
  ],
  data.choices.map((r) => [
    num(r.순위),
    r.판정,
    r.제안,
    r.오산근거,
    r.시민경험,
    r.먼저할일,
    r.출시제한,
    r.시점,
    r.갱신제안,
    r.요금과권리,
    r.자료유형,
    r.대표ID,
    r.연관ID,
  ]),
  {
    fixed: 3,
    shade: 1,
    hyper: { L: data.choices.map((r) => hyperlink(r.공식URL, r.대표ID)) },
    inspectTo: "E",
    height: 74,
  },
);
records(
  "오산 기관",
  "LocalProviders",
  [
    ["제공기관", 195],
    ["목록 원문", 126],
    ["자료명", 288],
    ["목록 수정일", 125],
    ["기존 앱", 120],
    ["판단 근거", 356],
    ["개별 이용 고지", 182],
    ["제공 형태", 120],
  ],
  data.city.map((r) => [
    r.기관,
    r.목록키,
    r.목록명,
    date(r.목록수정일),
    r.자료이력,
    r.제안,
    r.이용허락,
    r.제공형태,
  ]),
  {
    fixed: 2,
    dates: ["D"],
    shade: 4,
    hyper: { B: data.city.map((r) => hyperlink(r.포털URL, r.목록키)) },
    inspectTo: "F",
    height: 47,
  },
);
records(
  "표준 300종",
  "Standards",
  [
    ["연번", 72],
    ["표준 원문", 124],
    ["표준명", 265],
    ["파일 대조", 155],
    ["전국 반환 행", 125],
    ["오산 소재 행", 130],
    ["고유 시내 좌표", 134],
    ["최근 기준일", 128],
    ["소재 행 시점", 175],
    ["소관기관", 194],
    ["갱신 주기", 115],
    ["항목 수", 102],
    ["7월 기관 행", 118],
    ["7월 오산시 발행", 144],
    ["주소 일치", 110],
    ["시군구 일치", 123],
    ["좌표만 일치", 124],
    ["기관만 일치", 120],
    ["소재 충돌", 110],
    ["시외 좌표 행", 130],
    ["제공 방식", 131],
  ],
  data.standard.map((r) => [
    num(r.연번),
    r.목록키,
    r.목록명,
    r.파일대조,
    num(r.반환행),
    num(r.오산지역행),
    num(r.고유시내좌표),
    date(r.최근기준일),
    r.지역행시점,
    r.소관기관,
    r.갱신주기,
    num(r.항목수),
    num(r.기관메타행_7월),
    num(r.오산시발행행_7월),
    num(r.주소일치),
    num(r.시군구일치),
    num(r.좌표만일치),
    num(r.제공기관만일치),
    num(r.소재충돌행),
    num(r.시외좌표행),
    r.제공방식,
  ]),
  {
    fixed: 3,
    dates: ["H"],
    numeric: "EFGLMNOPQRST".split(""),
    shade: 3,
    hyper: { B: data.standard.map((r) => hyperlink(r.원문URL, r.목록키)) },
    inspectTo: "I",
  },
);
const groups = records(
  "연계 대조",
  "Population",
  [
    ["집계 관점", 260],
    ["범위", 218],
    ["검색 합계", 124],
    ["수신 조합", 120],
    ["차이", 120],
    ["대조율", 110],
    ["집계 유의사항", 298],
  ],
  data.groups.map((r) => [
    r.구분,
    r.범위,
    num(r.검색서비스합계),
    num(r.수신조합),
    null,
    null,
    r.구분.startsWith("수정월 ·") ? "동일 발행처의 수정월 안에서 비교" : "다른 관점의 행과 합산하지 않음",
  ]),
  { fixed: 1, numeric: ["C", "D", "E"], inspectTo: "G" },
);
groups.getRange("E2:F61").formulas = data.groups.map((_, i) => [
  `=C${i + 2}-D${i + 2}`,
  `=IF(C${i + 2}>0,D${i + 2}/C${i + 2},"")`,
]);
groups.getRange("F2:F61").setNumberFormat("0.00%");
records(
  "연계 원문",
  "LinkChecks",
  [
    ["포털 원문", 123],
    ["제공처", 195],
    ["제목", 295],
    ["API 대조", 149],
    ["기관 원문", 120],
    ["점검 근거", 354],
    ["비교키", 266],
  ],
  data.manual.map((r) => [
    r.원문ID,
    r.기관,
    r.제목,
    r.비교결과,
    "제공처 열기",
    r.근거또는주의.startsWith("https") ? "포털 제공 메타데이터와 대조" : r.근거또는주의,
    r.비교키,
  ]),
  {
    fixed: 1,
    shade: 3,
    hyper: {
      A: data.manual.map((r) => hyperlink(r.포털URL, r.원문ID)),
      E: data.manual.map((r) => hyperlink(r.제공처URL, "제공처 열기")),
    },
    inspectTo: "F",
    height: 45,
  },
);
records(
  "API 조건",
  "ApiTerms",
  [
    ["API 원문", 125],
    ["서비스명", 285],
    ["제공기관", 174],
    ["연관 기능", 223],
    ["비용 · 11월", 120],
    ["호출 한도 · 11월", 268],
    ["심의 · 11월", 231],
    ["이용허락 · 11월", 235],
    ["주기 · 11월", 118],
  ],
  data.api.map((r) => [
    r.목록키,
    r.목록명,
    r.제공기관,
    r.연결기능,
    r.수수료_11월,
    r.신청트래픽_11월,
    r.승인_11월,
    r.허락_11월 || "11월 정보 없음",
    r.주기_11월,
  ]),
  { hyper: { A: data.api.map((r) => hyperlink(r.원문URL, r.목록키)) }, inspectTo: "F", height: 65 },
);
records(
  "기존 근거",
  "PriorUse",
  [
    ["공식 원문", 128],
    ["자료 유형", 118],
    ["기존 표기", 233],
    ["이력 유형", 151],
    ["판정", 107],
    ["대조 결과", 166],
    ["검토 범위", 338],
    ["포털 목록명", 283],
  ],
  data.existing.map((r) => [
    r.목록키,
    r.자료유형,
    r.기존표기,
    r.이력유형,
    r.판정,
    r.대조결과,
    r.검토범위,
    r.공식목록명,
  ]),
  {
    fixed: 2,
    shade: 4,
    hyper: { A: data.existing.map((r) => hyperlink(r.포털URL, r.목록키)) },
    inspectTo: "G",
    height: 44,
  },
);

records(
  "권리 대조",
  "RightsEvidence",
  [
    ["공식 원문", 126],
    ["자료명", 254],
    ["검토 범위", 148],
    ["권리 대조", 162],
    ["개별 고지", 255],
    ["확인할 일", 250],
    ["검색 표기", 179],
    ["11월 목록", 226],
    ["원문 수정일", 113],
    ["대조일", 113],
    ["확인 근거", 172],
  ],
  data.rights.map((r) => [
    r.목록키,
    r.목록명,
    r.검토범위,
    r.권리대조,
    r.개별고지 || "조건명 미기재",
    r.확인할일,
    r.검색표기,
    r.허락_11월,
    date(r.원문수정일),
    date(r.대조일),
    r.확인근거,
  ]),
  {
    fixed: 2,
    dates: ["I", "J"],
    shade: 3,
    hyper: { A: data.rights.map((r) => hyperlink(r.원문URL, r.목록키)) },
    inspectTo: "F",
    height: 63,
  },
);

const sourceRows = [
  [
    "포털 화면",
    "네 유형 및 기관 단위의 표시 합계",
    "2027-01-02 조회",
    "https://www.data.go.kr/tcs/dss/selectDataSetList.do",
  ],
  [
    "검색서비스",
    "파일·API·표준 및 연계 유형의 실제 응답. 연계는 명세에 없는 관찰값",
    "2027-01-02 조회",
    "https://www.data.go.kr/data/15160586/openapi.do",
  ],
  [
    "공식 월간 목록",
    "목록키, 비용·트래픽·심의의 과거 표기",
    "2026-11-30 기준",
    "https://www.data.go.kr/data/15062804/fileData.do",
  ],
  [
    "기관별 메타정보",
    "표준 12,428행과 기관코드. 최신 화면 명부 전체는 미확보",
    "2026-07-03 기준",
    "https://www.data.go.kr/data/15121937/fileData.do",
  ],
  [
    "제공 표준",
    "행정안전부의 표준 종류",
    "2026-09 안내",
    "https://mois.go.kr/frt/sub/a06/b02/openData_3/screen.do",
  ],
  [
    "표준 20차 전문",
    "6,555개 항목, 소관기관, 갱신 주기",
    "2025-10-31 기준",
    "https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003528776&fileDetailSn=1&insertDataPrcus=N",
  ],
  [
    "추가 ID 검증",
    "15180130 전국영재교육기관, 전용 목록 메타파일 0행",
    "2027-01-02 조회",
    "https://www.data.go.kr/download/columList.json?pk=15180130&ext=JSON",
  ],
  [
    "기존 서비스",
    "검토를 시작할 때 앱이 사용하던 원천과 이력",
    "b86c144",
    "https://github.com/kuil09/osan-twin/tree/b86c144",
  ],
  [
    "마대 가격 교정",
    "표준 15025538 기준으로 1,500원 규격을 20L로 교정",
    "0f24e61",
    "https://github.com/kuil09/osan-twin/commit/0f24e61",
  ],
  [
    "후속 검증",
    "연계 원장 및 현행 표준 발행기관 대조 등 남은 검증",
    "이슈 #184",
    "https://github.com/kuil09/osan-twin/issues/184",
  ],
];
records(
  "자료 안내",
  "Sources",
  [
    ["원문", 202],
    ["용도와 주의점", 520],
    ["기준 또는 버전", 190],
  ],
  sourceRows.map(([a, b, c]) => [a, b, c]),
  { fixed: 1, hyper: { A: sourceRows.map(([a, , , url]) => hyperlink(url, a)) }, height: 50, inspectTo: "C" },
);
const s = current;
s.showGridLines = false;
style(s, "B2:I31", std);
dimension(s, [189, 124, 124, 123, 120, 116, 110, 253], 31, 1);
s.getRange("A1:A31").format.columnWidth = 2;
s.getRange("B1:B31").format.rowHeightPx = 32;
function title(row, text, type = 1) {
  const range = `B${row}:I${row}`;
  style(s, range, {
    font: { size: type === 0 ? 14 : type === 1 ? 12 : 10, bold: type < 2, color: type === 2 ? muted : teal },
    wrapText: false,
    verticalAlignment: "center",
  });
  s.getRange("B" + row).values = [[text]];
  if (type === 0) s.getRange(range).format.borders = { bottom: { style: "thin", color: teal } };
  s.getRange(range).format.rowHeightPx = type === 0 ? 42 : type === 1 ? 35 : 28;
}
title(2, "오산 트윈  /  공공데이터 도입 검토     2027. 1. 2.", 0);
title(3, "검토 요약     ·     도입 판단에서 기능별 근거를 확인하고 각 시트의 밑줄을 눌러 원문을 여세요.", 2);
s.getRange("B4").format.rowHeightPx = 9;
matrix(s, "B5:I5", [
  ["자료 유형", "포털 화면¹", "11월 목록", "검색 합계", "수신", "차이", "대조율", "수신 단위"],
]);
style(s, "B5:I5", header);
matrix(
  s,
  "B6:I9",
  data.scope.map((r) => [
    r.자료유형,
    num(r.화면_표준은종류),
    num(r["11월_목록"]),
    num(r.검색서비스),
    num(r.수신),
    null,
    null,
    r.단위,
  ]),
);
s.getRange("G6:H9").formulas = data.scope.map((_, i) => [`=E${i + 6}-F${i + 6}`, `=F${i + 6}/E${i + 6}`]);
s.getRange("I6:I9").format.horizontalAlignment = "center";
s.getRange("C6:G10").setNumberFormat("#,##0");
s.getRange("H6:H9").setNumberFormat("0.00%");
style(s, "G9:H9", {
  fill: "#FFF2DD",
  font: { color: warn, bold: true, size: 10 },
  verticalAlignment: "center",
});
style(s, "B10:I10", { fill: soft, font: { color: teal, bold: true, size: 10 }, verticalAlignment: "center" });
s.getRange("B10").values = [["일람 행 수"]];
s.getRange("F10").formulas = [["=SUM(F6:F9)"]];
s.getRange("I10").values = [["서로 다른 수신 단위의 합"]];
s.getRange("I10").format.wrapText = true;
title(
  11,
  "¹ 화면 열은 표준을 종류로 표시했습니다. 포털 화면 총 377,926건의 표준 부분은 13,089행입니다. 검색과 시점이 달라 별도 비교했습니다.",
  2,
);
title(
  12,
  "연계는 기관·제목·URL이 같은 항목을 합쳤습니다. 검색 합계와의 차이는 미수신 자료와 중복을 구분할 수 없습니다.",
  2,
);
title(13, "먼저 검증할 생활 기능");
matrix(s, "B14:I14", [["기능", "원문", "판정", "공개 전 첫 확인", "", "", "", "표시할 장소"]]);
style(s, "B14:I14", header);
const summary = [
  ["기기별 발급 서류와 공휴일 출입 시간", "우리집 · 민원 안내"],
  ["취소·해제 여부와 지하 출입구", "재난문자 · 주변 안전"],
  ["같은 주소의 기기 구분과 휴일 이용시간", "역 · 공공건물 상세"],
  ["실제 도로의 경로와 끝점 일치 여부", "아침 출발 · 교통"],
  ["학교 앞 횡단보도와 방향이 일치하는 위치", "학교 상세"],
  ["기관 대표 연락처와 기존 복지시설 중복", "돌봄 안내"],
  ["정기검사 가능 차종과 같은 이름의 기존 업소", "차량 생활 안내"],
];
for (let i = 0; i < 7; i++) {
  const j = i + 15;
  const r = data.choices[i];
  const row = `B${j}:I${j}`;
  if (i % 2 === 0) s.getRange(row).format.fill = soft;
  s.getRange("B" + j).values = [[r.제안]];
  s.getRange("C" + j).formulas = [[hyperlink(r.공식URL, r.대표ID)]];
  s.getRange("D" + j).values = [[r.판정]];
  s.getRange("E" + j).values = [[summary[i][0]]];
  s.getRange("I" + j).values = [[summary[i][1]]];
  s.getRange("E" + j + ":H" + j).format.wrapText = false;
  s.getRange(row).format.rowHeightPx = 42;
}
s.getRange("C15:C21").format.font = { color: blue, underline: "single", size: 10 };
s.getRange("D15:D21").format.font = { color: teal, bold: true, size: 10 };
title(22, "표준 배포 파일의 오산 수록 여부");
matrix(s, "B23:I23", [
  [
    "판정 기준",
    "전체 종류",
    "파일 확인",
    "지역 확인",
    "전국 반환 행",
    "오산 소재 행",
    "5만 행 상한",
    "통합 파일 0행",
  ],
]);
style(s, "B23:I23", header);
s.getRange("B24").values = [["시군구·주소 기준"]];
s.getRange("C24:I24").formulas = [
  [
    "=COUNT('표준 300종'!A2:A301)",
    "=COUNT('표준 300종'!E2:E301)",
    "=COUNTIF('표준 300종'!F2:F301,\">0\")",
    "=SUM('표준 300종'!E2:E301)",
    "=SUM('표준 300종'!F2:F301)",
    "=COUNTIF('표준 300종'!E2:E301,50000)",
    "=COUNTIF('표준 300종'!D2:D301,\"통합 파일 0행\")",
  ],
];
s.getRange("C24:I24").setNumberFormat("#,##0");
title(
  25,
  "오산 소재는 주소 또는 시군구가 일치하고 충돌이 없는 행입니다. 좌표와 위치명을 추가로 대조한 사고지역 55행과 가로수길 6행은 별도입니다.",
  2,
);
title(26, "이용 방법과 범위");
title(
  27,
  "전국 목록 전체의 수신분은 HTML과 ZIP에 있습니다. 이 통합문서는 기능별 판단, 자료별 검증, 기존 앱과의 중복을 우선 보여줍니다.",
  2,
);
title(
  28,
  "표준의 고유 좌표는 시설 수와 다릅니다. 파일 상한·0행·기관 링크는 오산 소재를 확인할 수 있는 범위의 제한입니다.",
  2,
);
title(
  29,
  "검색상 제한 없음 중 3,752건은 11월 목록에 이용·변경 제한이 적혀 있습니다. ‘권리 대조’ 시트에서 개별 고지 129건을 확인하세요.",
  2,
);
title(
  30,
  "이전 자료와의 비교는 검토 시작 시점에 맞췄습니다. 1,500원 마대의 용량은 검토 도중 20L로 교정했습니다.",
  2,
);
s.freezePanes.freezeRows(5);
shots.unshift([s, "A1:I30"]);
wb.recalculate();
console.log(
  "summary",
  JSON.stringify(s.getRange("G9:H9").values),
  JSON.stringify(s.getRange("C24:I24").values),
);
assert.deepEqual(s.getRange("C24:I24").values[0], [300, 226, 102, 2110580, 11464, 18, 11]);
assert.equal(s.getRange("F10").values[0][0], 257505);
assert.equal(s.getRange("G9").values[0][0], 115405);
assert.equal(decision.getRange("L2").values[0][0], "15076764");
const key = await wb.inspect({
  kind: "table",
  sheetId: s.name,
  range: "B5:I10",
  include: "values,formulas",
  tableMaxRows: 6,
  tableMaxCols: 8,
  maxChars: 620,
});
console.log("data", String(key.ndjson).slice(0, 310));
const bad = await wb.inspect({
  kind: "match",
  searchTerm: "#REF!|#VALUE!|#DIV/0!|#NAME\\?|#NUM!|#N/A",
  options: { useRegex: true, maxResults: 8 },
  maxChars: 680,
});
console.log("error check", String(bad.ndjson).slice(0, 360));
for (const [idx, [ws, range]] of shots.entries()) {
  const image = await wb.render({ sheetName: ws.name, range, scale: 1, format: "png" });
  await fs.writeFile(root + "/xl184-" + idx + ".png", new Uint8Array(await image.arrayBuffer()));
}
const saved = await SpreadsheetFile.exportXlsx(wb);
await saved.save(file);
const reopen = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
for (const [title, address, n] of tables) {
  const ws = reopen.worksheets.getItem(title);
  assert.equal(ws.getRange(address).values.length - 1, n);
  assert.equal(ws.tables.items.length, 1);
}
const a = reopen.worksheets.getItem("검토 요약");
console.log(
  "reopen",
  JSON.stringify(a.getRange("C24:I24").values),
  JSON.stringify(a.getRange("F10").formulas),
);
assert.equal(a.getRange("F10").formulas[0][0], "=SUM(F6:F9)");
console.log("ok", shots.length);
