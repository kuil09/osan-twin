import type { LifeRecord } from "./local-data";
import culture from "./map/municipal-culture.json";

type Schedule = Pick<LifeRecord, "place" | "title" | "summary"> &
  Partial<Pick<LifeRecord, "start" | "end" | "highlights" | "apply_from" | "apply_at" |
    "deadline" | "deadline_at" | "audience" | "category" | "address">> & { post: string };

const januaryClosures = (...dates: string[]) =>
  dates.map(day => ({ day: "2027-01-" + day, label: "휴관" }));

// Explicit dates from the operator's notices and attached calendars, checked
// 2026-12-31. Do not project regular Sunday closures into subsequent months.
const schedules: Schedule[] = [
  {
    post: "6b857ac3e2fdf1280a0f2b0020870bc1",
    place: "오산스포츠센터", address: "경기도 오산시 경기동로 33",
    title: "오산스포츠센터 1월 휴관일",
    summary: "1월 1일(금)은 신정이라 쉽니다. 3일(일)과 17일(일)은 정기 휴관일입니다.",
    highlights: januaryClosures("01", "03", "17"),
  },
  {
    post: "62f40065773adfdb40b09e2321367700",
    place: "세교복지타운 수영장",
    title: "세교복지타운 수영장 1월 휴관일",
    summary: "수영장은 1월 1일(금) 신정과 정기 휴관일인 10일(일), 24일(일)에 쉽니다.",
    highlights: januaryClosures("01", "10", "24"),
  },
  {
    post: "70de32094ed31a14dd69b46282ffbcb1",
    place: "죽미체육공원", address: "경기도 오산시 수청로 204-26",
    title: "죽미체육공원 다목적체육관 재개관 예정",
    summary: "다목적체육관은 1월 1일(금)에 다시 문을 열 예정입니다. 신정 당일 이용 시간과 배드민턴 강습 일정은 체육관에 문의하세요.",
    highlights: [{ day: "2027-01-01", label: "재개관 예정" }],
  },
  {
    post: "15758e768c31751517d6ac9fd74ed5d4",
    place: "원동초 스포츠센터",
    title: "원동초 스포츠센터 수영장 공사 휴관",
    start: "2026-12-01", end: "2027-01-31",
    summary: "시설 개선 공사로 수영장은 12월 1일부터 1월 31일까지 쉽니다. 다목적실은 12월에만, 체육관은 1월에만 쉽니다.",
  },
  {
    post: "412f53b1cbb15dbeaf869e4f30bee829",
    place: "오산오색문화체육센터",
    title: "오산오색문화체육센터 대·소체육관 대관 중단 예정",
    start: "2027-01-18", end: "2027-03-31",
    summary: "시설 개선 공사로 대체육관과 소체육관은 1월 18일부터 3월 31일까지 대관을 중단할 예정입니다. 공사 진행에 따라 기간이 달라질 수 있습니다.",
  },
  {
    post: "0cea29ae49c0f0e0af3a5d80571d3487",
    place: "오산스포츠센터", address: "경기도 오산시 경기동로 33",
    title: "오산스포츠센터 초등학생 겨울방학 수영 특강",
    category: "체육 강좌",
    apply_from: "2027-01-04", apply_at: "2027-01-04T06:00:00+09:00",
    deadline: "2027-01-05", deadline_at: "2027-01-05T20:00:00+09:00",
    start: "2027-01-11", end: "2027-02-05",
    audience: "2015~2020년생 초등학생. 접수일 기준 주민등록상 오산시 거주자이거나 오산시 학교에 다녀야 합니다.",
    summary: "1월 11일부터 2월 5일까지 월~금요일 오후 2시부터 2시 50분까지 수영 기초부터 배영까지 배웁니다. 입문 A·B반은 각 25명이며 수강료는 5만 5천 원입니다.\n1월 4일 오전 6시부터 5일 오후 8시까지 온라인 선착순으로 신청합니다. 대기 신청은 6일 오전 6시부터 오후 8시까지 받습니다. 7일에 대기 명단을 공지하고 8일까지 빈자리가 생기면 순서대로 연락합니다.",
  },
];

export function municipalCalendar(today: string): LifeRecord[] {
  const result: LifeRecord[] = [];
  for (const { post, ...schedule } of schedules) {
    const facility = culture.find(entry => entry.name === schedule.place);
    const notice = facility?.notices?.find(entry =>
      entry.url === "https://www.osansports.or.kr/fmcs/34?action=read&action-value=" + post);
    if (!facility || !notice || notice.date > today) continue;
    const highlights = schedule.highlights?.filter(point => point.day >= today);
    if (schedule.end ? schedule.end < today : !highlights?.length) continue;
    result.push({
      id: "sports-" + post, kind: "event", category: "체육시설 운영",
      source: facility.manager, checked_at: "2026-12-31", published_at: notice.date, url: notice.url,
      phone: facility.phone, contact: facility.name + " " + facility.phone,
      address: facility.address ?? "", lat: null, lon: null, dong: "",
      start: null, end: null, deadline: null, extra_url: null, hours_text: null,
      affected: "", comment_how: null, positions: [], child_ok: null, traits: [],
      ...schedule, highlights,
    });
  }
  return result;
}
