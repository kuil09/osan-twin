import type { LifeRecord } from "./local-data";
import culture from "./map/municipal-culture.json";
import libraries from "./map/municipal-libraries.json";
import welfare from "./map/municipal-welfare.json";

type Schedule = Pick<LifeRecord, "place" | "title" | "summary"> &
  Partial<Pick<LifeRecord, "start" | "end" | "period_parts" | "highlights" | "milestones" | "waitlist" | "apply_from" | "apply_at" |
    "deadline" | "deadline_at" | "extra_url" | "extra_label" | "enrollment" | "audience" | "category" | "address" | "phone" | "contact">> &
  ({ post: string } | { id: string; url: string; category: string });

const januaryClosures = (...dates: string[]) =>
  dates.map(day => ({ day: "2027-01-" + day, label: "휴관" }));

function januaryTicket(date: string, time: string, program: string) {
  const day = "2027-01-" + date;
  return {
    day, booking: true, at: day + "T" + time + ":00+09:00", label: program + " 예매 시작",
    title: "오산아이드림센터 " + program + " 예매 시작",
    summary: program==="2월 자유놀이" ? "참여하는 어린이 수만큼 예매하세요. 당일에는 남은 자리만 현장에서 발권해요." :
      program==="공연" ? "공연은 1월 29일과 30일에 열려요. 관람할 날짜를 골라 예매하세요." :
      "예매가 열리는 날이에요. 실제 체험 날짜와 회차는 센터의 안내에서 확인하세요.",
  };
}

// Explicit dates from the operator's notices and attached calendars, checked
// 2026-12-31. Do not project regular Sunday closures into subsequent months.
const schedules: Schedule[] = [
  {
    id: "art-5926", category: "전시", place: "오산시립미술관",
    url: "https://www.osan.go.kr/arts/program/view.do?cCategory=1&idx=5926&mId=0201010000",
    title: "인상주의 시대의 거장 레플리카 展",
    start: "2026-11-24", end: "2027-02-28",
    summary: "제1·2·3전시실에서 화~일요일 10:00~18:00에 관람할 수 있어요. 매주 월요일과 1월 1일, 설날 당일은 쉬어요.\n모든 연령이 무료로 관람할 수 있어요.",
    phone: "031-379-9940", contact: "전시 문의 031-379-9940",
  },
  {
    id: "art-5443", category: "전시", place: "오산시립미술관",
    url: "https://www.osan.go.kr/arts/program/view.do?cCategory=1&idx=5443&mId=0201010000",
    title: "야외컨테이너전 SHOW CON",
    start: "2026-03-10", end: "2027-01-17",
    summary: "미술관 야외컨테이너에서 상시 관람할 수 있어요. 야간 조명은 22:00까지 켜져요.\n모든 연령이 무료로 관람할 수 있어요.",
    phone: "031-379-9944", contact: "전시 문의 031-379-9944",
  },
  {
    id: "family-miniature-59",
    extra_url: "https://english.osanmv.com/html/board/moim00.asp?board_id=notice&group_name=board&idx_num=5",
    extra_label: "매표·관람 시간",
    url: "https://english.osanmv.com/html/board/moim00.asp?board_id=data1&group_name=board&idx_num=59",
    place: "오산미니어처빌리지", category: "전시관 운영",
    title: "오산미니어처빌리지 1월 휴관일",
    summary: "1월 1일 신정과 월요일인 4일, 11일, 18일, 25일에 쉽니다.",
    highlights: januaryClosures("01","04","11","18","25"),
  },
  {
    id: "family-idream-453",
    extra_url: "https://www.osanidream.or.kr/book/book_info.asp",
    extra_label: "예약·취소 방법",
    url: "https://www.osanidream.or.kr/news/board_view.asp?BoardID=0001&sn=453",
    place: "오산아이드림센터", category: "놀이·체험 운영",
    title: "오산아이드림센터 1월 휴관·체험·예매 일정",
    summary: "신정과 매주 월요일에 쉽니다. 5일은 종일제(09:00~17:30), 6~8일은 평일에도 2부제입니다. 방문 전 예약한 회차를 확인하세요.\n2월 자유놀이는 1월 15일 오전 9시에 예매가 시작됩니다. 레스토랑은 26일, 방송댄스는 27일, 공연은 28일 오후 2시부터 예매합니다. 공연일은 29일과 30일입니다.",
    milestones: [
      januaryTicket("15","09:00","2월 자유놀이"),
      januaryTicket("26","14:00","레스토랑"),
      januaryTicket("27","14:00","방송댄스"),
      januaryTicket("28","14:00","공연"),
    ],
    highlights: [
      ...januaryClosures("01","04","11","18","25"),
      { day: "2027-01-05", label: "종일제 09:00~17:30" },
      ...["06","07","08"].map(date => ({ day: "2027-01-" + date, label: "평일 2부제" })),
      { day: "2027-01-29", label: "공연일" },
      { day: "2027-01-30", label: "공연일" },
      { day: "2027-01-31", label: "자전거 1·2부" },
    ].sort((a,b) => a.day.localeCompare(b.day)),
  },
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
    waitlist: { day:"2027-01-06", opens:"2027-01-06T06:00:00+09:00", closes:"2027-01-06T20:00:00+09:00" },
    start: "2027-01-11", end: "2027-02-05",
    audience: "2015~2020년생 초등학생. 접수일 기준 주민등록상 오산시 거주자이거나 오산시 학교에 다녀야 합니다.",
    summary: "1월 11일부터 2월 5일까지 월~금요일 오후 2시부터 2시 50분까지 수영 기초부터 배영까지 배웁니다. 입문 A·B반은 각 25명이며 수강료는 5만 5천 원입니다.",
    enrollment: "1월 4일 오전 6시부터 5일 오후 8시까지 온라인 선착순으로 신청합니다. 대기 신청은 6일 오전 6시부터 오후 8시까지 받습니다. 7일에 대기 명단을 공지하고 8일까지 빈자리가 생기면 순서대로 연락합니다.",
  },
  {
    id: "youth-onycc-242", url: "https://onycc.or.kr/bbs/board.php?bo_table=notice&wr_id=242",
    place: "오산남부청소년문화의집", category: "청소년 동아리",
    title: "오산남부청소년문화의집 2027년 자치동아리 모집",
    apply_from: "2026-11-17", deadline: "2027-02-02",
    audience: "오산시 9~24세 청소년",
    summary: "영어 멘토링·메이크업·축제 기획·사진 동아리의 새 회원과 운동·밴드·봉사 등 새 동아리를 모집합니다. 합격일부터 2028년 3월까지 12회 이상 활동합니다.\n모집 공고에 첨부된 개인 또는 단체 신청서를 작성해 2월 2일까지 문화의집 이메일(onycc1@gmail.com)로 보내세요.",
    contact: "청소년활동팀 031-376-6283",
  },
  {
    id: "youth-ody-97", url: "https://www.odycenter.or.kr/news/news__list.html?bmain=view&uid=97",
    place: "꿈빛나래청소년문화의집", category: "청소년 공간 운영",
    title: "꿈빛나래 청소년자유공간 방학 중 평일 오전 11시 개방",
    start: "2026-12-22", end: "2027-02-26",
    summary: "겨울방학 중 평일에는 청소년자유공간을 한 시간 일찍 엽니다. 오전 11시부터 오후 7시 50분까지 무료로 이용할 수 있습니다.",
  },
  {
    id: "library-soriul-564394", url: "https://www.osanlibrary.go.kr/soriul/bbs/20001/bbsPostDetail.do?postIdx=564394",
    place: "오산시 소리울도서관", address: "경기도 오산시 경기대로 102-25", category: "악기 대여",
    title: "소리울도서관 연말연시 악기 대여 중단",
    start: "2026-12-31", end: "2027-01-03",
    summary: "12월 31일부터 1월 3일까지 악기를 새로 빌릴 수 없습니다. 12월 31일은 연장과 연체 반납도 처리하지 않으며 1월 1일은 휴관합니다.\n1월 2일과 3일에는 대여 기간 연장과 연체 반납이 가능합니다.",
    highlights: ["2027-01-02","2027-01-03"].map(day => ({day,label:"연장·연체 반납 가능"})),
  },
  {
    id: "welfare-segyo-3225", url: "https://www.osgwc.or.kr/bbs/?Act=bbs&subAct=view&bid=notice&seq=3225",
    place: "오산세교종합사회복지관", category: "교육문화 강좌",
    title: "오산세교종합사회복지관 1분기 교육문화 강좌",
    apply_from: "2026-12-14", start: "2027-01-04", end: "2027-03-26",
    summary: "1월 4일부터 3월 26일까지 12주간 운영합니다.",
    enrollment: "정원이 찰 때까지 선착순으로 접수합니다. 복지관 4층 사무실이나 홈페이지 교육문화 메뉴에서 신청할 수 있습니다. 온라인 접수는 정원의 절반까지 받습니다.",
    phone: "031-290-8510", contact: "교육문화 담당자 031-290-8510",
  },
  {
    id: "welfare-osan-6435", url: "https://www.osanwelfare.co.kr/bbs/?Act=bbs&subAct=view&bid=notice&seq=6435",
    place: "오산종합사회복지관", category: "초등 돌봄",
    title: "오산종합사회복지관 겨울방학 배움놀이터와 어린이식당",
    apply_from: "2026-12-07", deadline: "2026-12-21", deadline_at: "2026-12-21T18:00:00+09:00",
    start: "2027-01-11", end: "2027-02-26",
    period_parts: [
      {label:"배움놀이터", start:"2027-01-11", end:"2027-02-26"},
      {label:"어린이식당", start:"2027-01-11", end:"2027-02-05"},
    ],
    audience: "2026학년도 초등학교 1~6학년 중 방학에 돌봄이 필요한 아동",
    summary: "선정된 어린이의 일정은 프로그램별로 다릅니다.\n배움놀이터는 1월 11일부터 2월 26일까지 오전 9시 30분과 10시 40분에 50분씩 진행합니다. 월요일 외부 체험은 시간과 장소가 달라질 수 있습니다.\n어린이식당은 1월 11일부터 2월 5일까지 오전 11시 30분부터 낮 12시 30분까지 운영합니다.",
  },
];

function sportsSchedule({post, ...schedule}: Schedule & {post:string}) {
  return {
    ...schedule, id: "sports-" + post, category: schedule.category ?? "체육시설 운영",
    url: "https://www.osansports.or.kr/fmcs/34?action=read&action-value=" + post,
  };
}

const facilities = [...culture, ...welfare, ...libraries];

// Facility location for proximity ordering only. Eligibility stays in audience.
// Address and boundary checks are offline (see docs/dong-coverage.md).
const venueDistricts = new Map([
  ["오산아이드림센터", "세마동"],
  ["오산미니어처빌리지", "신장2동"],
  ["오산시립미술관", "중앙동"],
  ["오산스포츠센터", "중앙동"],
  ["오산오색문화체육센터", "중앙동"],
  ["오산종합사회복지관", "중앙동"],
  ["원동초 스포츠센터", "대원1동"],
  ["오산남부청소년문화의집", "대원1동"],
  ["오산시 소리울도서관", "대원1동"],
  ["세교복지타운 수영장", "신장1동"],
  ["죽미체육공원", "신장1동"],
  ["꿈빛나래청소년문화의집", "신장1동"],
  ["오산세교종합사회복지관", "신장1동"],
]);

export function municipalCalendar(today: string): LifeRecord[] {
  const result: LifeRecord[] = [];
  for (const entry of schedules) {
    const { id, url, ...schedule } = "post" in entry ? sportsSchedule(entry) : entry;
    const facility = facilities.find(f => f.name === schedule.place);
    const notice = facility?.notices?.find(n => n.url === url);
    if (!facility) continue;
    // Exhibition listings specify viewing dates, but no publication date.
    if (schedule.category === "전시") {
      if (!schedule.start || !schedule.end || schedule.start > today || !facility.sources.includes(url)) continue;
    } else if (!notice || notice.date > today) continue;
    const highlights = schedule.highlights?.filter(point => point.day >= today);
    const milestones = schedule.milestones?.filter(point => point.day >= today);
    const last = schedule.end ?? schedule.deadline;
    if (last ? last < today : !highlights?.length && !milestones?.length) continue;
    result.push({
      id, kind: "event",
      source: facility.manager, checked_at: "2026-12-31", url,
      ...(notice && {published_at: notice.date}),
      phone: facility.phone, contact: facility.name + " " + facility.phone,
      address: ("address" in facility && facility.address) || "",
      lat: ("lat" in facility && facility.lat) || null, lon: ("lon" in facility && facility.lon) || null,
      dong: venueDistricts.get(facility.name) ?? "",
      start: null, end: null, deadline: null, extra_url: null, hours_text: null,
      affected: "", comment_how: null, positions: [], child_ok: null, traits: [],
      ...schedule, highlights, milestones,
    });
  }
  return result;
}
