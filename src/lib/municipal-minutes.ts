// Public aggregates only. PDF page numbers include the cover, not the
// separately paginated agenda booklet mentioned by the speakers.
export const budgetMinutes = {
  board: "https://pb.lofin365.go.kr/osan/committee/committeeOperList",
  attachment: "https://pb.lofin365.go.kr/cm/fileDownload.do/4000000c7204e7a-2aed-46e3-9e75-6e7dd1c2effd/5436",
  title: "2025년도 주민참여예산위원회 회의록 공개",
  department: "기획예산담당관",
  posted: "2025-10-16",
  meeting: "2025-09-19T14:00:00+09:00",
  checked: "2026-12-31",
  // pp. 6–10. The seven proposals were judged feasible by departments.
  review: { received: 51, examined: 46, feasible: 7, underway: 20, declined: 19 },
  // pp. 11 and 13. Committee selection for budget preparation. The table
  // uses thousands of won. These figures do not establish spending.
  selected: [
    { label: "청소년 안전을 위한 횡단보도 적색 잔여시간 표시기", votes: 11, thousandWon: 200000 },
    { label: "오산 커리어 점프업 · 청년 실무 소모임 지원", votes: 5, thousandWon: 5000 },
    { label: "너의 꿈과 끼를 펼쳐봐 · 청소년 문화존 지정", votes: 2, thousandWon: 3000 },
  ],
  // p. 12. Selection only, no evidence of actual payment.
  rewardRecipients: 20,
} as const;

// These links open the city's public article with its attachment button.
// The article's posting date is neither a general effective date nor a meeting date.
export const handbook = {
  title: "2026년 4분기 민원사무편람",
  department: "민원여권과",
  posted: "2026-12-23",
  checked: "2026-12-31",
  url: "https://www.osan.go.kr/portal/bbs/view.do?bIdx=279274&ptIdx=341&mId=0112010000",
  file: "2026년 4분기 오산시 민원편람.pdf",
  pages: 1007,
  sizeMB: 22,
} as const;

export const writtenDecisions = [
  {
    title: "2026년 제1회 오산시 지명위원회 회의록",
    label: "교차로 이름은 어떻게 정했나요?",
    department: "토지정보과",
    posted: "2026-12-31",
    checked: "2026-12-31",
    url: "https://www.osan.go.kr/portal/bbs/view.do?bIdx=279417&ptIdx=169&mId=0201060000",
    meeting: "2026년 11월 13일",
    agenda: "교차로 등 시설에 새 이름을 붙이거나 기존 이름을 바꾸는 안을 검토했어요.",
    outcome: "처음 제안한 이름을 그대로 채택한 안과 수정해서 채택한 안이 있어요. 표지판이 언제 바뀌는지는 이 회의록만으로 알 수 없어요.",
    find: "세마산단·수청삼미교차로는 3쪽, 오산시보건소 주변은 4쪽, 남촌대교·벌음교차로는 5쪽에서 찾아보세요.",
    results: "3~5쪽",
    pages: 6,
  },
  {
    title: "2026년 제7회 지방세심의위원회 회의록",
    label: "지방세 이의신청 심의 결과",
    department: "세정과",
    posted: "2026-12-30",
    checked: "2026-12-31",
    url: "https://www.osan.go.kr/portal/bbs/view.do?bIdx=279400&ptIdx=169&mId=0201060000",
    meeting: "2026년 12월 23~24일",
    agenda: "지방세 이의신청 안건을 검토했어요.",
    outcome: "위원회가 상정된 안을 그대로 의결했어요(원안가결).",
    find: "본인의 이의신청이 받아들여졌는지와 세액은 개별 결정 통지서에서 확인하세요.",
    results: "3쪽",
    pages: 4,
  },
] as const;

type Reviewed = Pick<typeof handbook | typeof writtenDecisions[number], "url" | "title" | "posted">;
type Listed = {url:string; title:string; date:string};

// A correction can use the same bIdx. Keep the new public link and hide
// the obsolete summary until the revised attachment has been reviewed.
export function hasRevision(reviewed:Reviewed, list:readonly Listed[] = []) {
  return list.some(row => row.url===reviewed.url &&
    (row.date!==reviewed.posted || row.title!==reviewed.title));
}

export function reviewedEntry(row:Listed, kind:"manual"|"minutes") {
  return (kind==="manual" ? [handbook] : writtenDecisions)
    .some(doc=>doc.url===row.url && doc.posted===row.date && doc.title===row.title);
}
