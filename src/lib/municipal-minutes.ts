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
