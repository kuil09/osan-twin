// Reviewed public facts only. The providers retain the live calendars, approval
// decisions and application forms. No account, personal data or live stock here.
export const rentalCheckedAt = "2027-01-01";

export type RentalItem = { name: string; url: string; detail?: string };
type RentalDesk = {
  phone: string;
  phoneLabel?: string;
  instructions: string;
  items: RentalItem[];
};
export type RentalPlace = {
  kind: "tool" | "room" | "device";
  name: string;
  aliases?: string[];
  address: string;
  preview: string;
  desks: RentalDesk[];
  notice?: { from: string; through: string; text: string; url: string };
};

function item(id: string, name: string): RentalItem {
  return { name, url: `https://www.eshare.go.kr/UserPortal/Upv/UprResrcGds/index.do?rsrc_no=${id}` };
}

// Osan's libraries now accept applications through the municipal education
// portal. Its room-specific rules take precedence over older shared listings.
// https://www.osanlibrary.go.kr/yangsan/menu/10393/contents/40075/contents.do
function room(id: number, name: string, detail: string): RentalItem {
  return { name, detail, url: `https://www.osanedu.go.kr/spc/spc0101/selectApplyDetail.do?lrnSpceSeq=${id}` };
}

const online = "물품을 누르고 공유누리에서 날짜를 신청하세요. 승인 후 신분증을 가지고 방문해 확인서를 작성하고, 빌린 날을 포함해 3일째까지 반납하세요.";
const phone = "주말과 공휴일을 포함해 매일 10:00~17:00에 이용할 수 있어요. 수령일과 반납 기한은 전화로 문의하세요. 담당자 승인 후 빌릴 수 있어요.";

export const rentalPlaces: RentalPlace[] = [
  {
    kind: "tool",
    name: "세교복지타운 수영장",
    aliases: ["세교복지타운", "오산세교복지타운", "오산세교복지타운 수영장"],
    address: "수청로 192 · 지하 1층 수영장",
    preview: "해머드릴 · 렌치 · 쇠톱 · 작업전등",
    desks: [{
      phone: "031-371-1805",
      instructions: online,
      items: [
        item("EK16N2722242", "충전 해머드릴"),
        item("EK16N1411680", "몽키스패너"),
        item("EK16K1102614", "파이프 렌치"),
        item("EK16K0920720", "청락망치"),
        item("EK16K1417208", "쇠톱"),
        item("EK16N2216161", "작업전등"),
        item("EK16N1626555", "육각렌치 세트"),
        item("EK16N3248289", "스패너 세트"),
        item("EK16N1821925", "소형 복스 세트"),
        item("EK16K0327147", "수평자"),
        item("EK16K0647673", "바이스 플라이어"),
        item("EK16K1242742", "실리콘 건"),
      ],
    }],
  },
  {
    kind: "tool",
    name: "원동초 스포츠센터",
    // The sports annex has its own map entry, separate from the school.
    address: "오산로 92 · 원동초등학교 내 스포츠센터 증축동",
    preview: "전동드릴 · 사다리 · 운반 수레 · 측정기",
    notice: {
      from: "2026-12-01", through: "2027-01-31",
      text: "1월 31일까지 수영장 공사가 예정돼 있어요. 물품을 받을 수 있는지 먼저 전화해 주세요.",
      url: "https://www.osansports.or.kr/fmcs/34?action=read&action-value=15758e768c31751517d6ac9fd74ed5d4",
    },
    desks: [{
      phone: "031-371-1859",
      instructions: online,
      items: [
        item("FI11T1430498", "전동드릴"),
        item("FI11T2017669", "3단 광폭사다리"),
        item("FI11T2256318", "운반 수레(대차)"),
        item("FI11T2913130", "고무망치"),
        item("FH28N0033415", "실리콘 건"),
        item("FI11T3137601", "스테이플러"),
        item("FI11T3029808", "제본기"),
        item("FI11T2649768", "압착단자"),
        item("EK16J2414781", "조도계"),
        item("EK16J2912084", "절연저항계"),
        item("EK16J3742682", "클램프미터"),
        item("EK14L0347335", "탁도계"),
        item("EK16J3421312", "누설전류계"),
        item("EK16J3558693", "멀티미터"),
        item("EK16J3222134", "검전기"),
      ],
    }],
  },
  {
    kind: "tool",
    name: "오산종합운동장",
    aliases: ["오산시종합운동장", "오산시교통약자이동지원센터", "교통약자이동지원센터"],
    address: "경기동로 15 · 3호 교통약자이동지원센터 운전원 사무실",
    preview: "전동드릴 · 차량용 점프스타터",
    desks: [{
      phone: "031-371-1895",
      instructions: phone,
      items: [item("FK12R3642855", "전동드릴"), item("FK12R0923747", "점프스타터")],
    }],
  },
  {
    kind: "tool",
    name: "오산시립쉼터공원",
    aliases: ["오산쉼터공원"],
    address: "가장산업동로 69-21",
    preview: "전동드릴 · 전동드라이버 · 줄자",
    desks: [{
      // Use the operator's published switchboard, not eShare's conflicting area code.
      // https://www.osuc.or.kr/cms/content/view/282
      phone: "031-378-9681",
      phoneLabel: "공원 대표",
      instructions: phone,
      items: [item("FK12S0024971", "전동드릴"), item("FK12S0344973", "전동드라이버"), item("FK12R5550131", "줄자")],
    }],
  },
  {
    kind: "device",
    name: "국민건강보험공단 오산지사",
    aliases: ["건강보험공단 오산지사"],
    address: "수청로 196",
    preview: "혈압측정기 · 스트레스측정기",
    desks: [{
      phone: "031-831-0812",
      instructions: "공휴일을 제외한 평일 09:00~18:00에 이용할 수 있어요. 이용 장소와 반출 여부를 지사에 문의하고 승인을 받으세요.",
      items: [item("GD25N1950358", "혈압측정기"), item("GD25N2814910", "스트레스측정기")],
    }],
  },
  {
    kind: "room",
    name: "소리울도서관",
    address: "경기대로 102-25",
    preview: "개인 연습실 · 밴드실 · 공연장",
    desks: [
      {
        phone: "031-8036-6672",
        phoneLabel: "연습실 문의",
        instructions: "이용일 30일 전부터 주 2회, 한 번에 최대 2시간까지 신청할 수 있어요. 당일 신청과 취소는 할 수 없어요. 드럼 스틱은 직접 준비하세요.",
        items: [
          room(1287, "보컬실", "3층 · 1~4명"),
          room(1283, "연습실 1", "2층 · 1~5명 · 밴드·드럼 전용"),
          room(1281, "연습실 2", "2층 · 1~6명 · 밴드·드럼 전용"),
          room(1282, "연습실 3", "2층 · 1~5명"),
          room(1288, "연습실 4", "3층 · 1~5명"),
          room(1291, "연습실 7", "3층 · 1~7명"),
        ],
      },
      {
        phone: "031-8036-6674",
        phoneLabel: "단체 대관",
        instructions: "단체 연습과 공연은 신청 전에 전화로 일정을 조율하세요. 아트리움은 공연과 행사에 한해 하루 6시간까지 빌릴 수 있어요.",
        items: [
          room(1278, "두드림홀", "2층 · 5~20명 · 단체 연습"),
          room(1286, "음악동아리실", "3층 · 5~20명"),
          // The application criteria set a 50-person minimum despite the
          // generic capacity field starting at 20.
          room(1285, "소리울아트리움", "3층 · 50~200명 · 공연·행사 전용"),
        ],
      },
    ],
  },
  {
    kind: "room",
    name: "꿈두레도서관",
    address: "세마역로 20",
    preview: "문화강좌실 · 다목적홀",
    desks: [{
      phone: "031-8036-6526",
      instructions: "도서관 행사와 강좌가 없는 시간 중 원하는 날짜를 전화로 협의하세요.",
      items: [
        room(233, "제1문화강좌실", "10~20명"),
        room(234, "제2문화강좌실", "10~20명"),
        room(235, "다목적홀", "10~74명"),
      ],
    }],
  },
  {
    kind: "room",
    name: "양산도서관",
    address: "양산로410번길 34 · 3층",
    preview: "평일·토요일 문화강좌실 · 다목적실",
    desks: [{
      phone: "031-8036-6163",
      instructions: "이용 전 전화로 일정을 맞추세요. 프로젝터가 필요하다면 제2문화강좌실을 문의하세요.",
      items: [
        room(152, "제1문화강좌실", "10~30명 · 월~금 10:00~20:00"),
        room(153, "제2문화강좌실", "10~20명 · 토 09:30~17:00"),
        room(527, "다목적실", "10~100명 · 화~금 10:00~17:00"),
      ],
    }],
  },
  {
    kind: "room",
    name: "중앙도서관",
    address: "운암로 85 · 4층",
    preview: "문화강좌실 · 90명 이상 다목적홀",
    desks: [{
      phone: "031-8036-6166",
      instructions: "전화로 일정과 인원을 협의하고 미리 현장을 점검하세요. 한 번에 3시간까지 이용할 수 있어요. 개인 발표회와 기업 홍보 행사는 신청할 수 없어요.",
      items: [
        room(198, "제1문화강좌실", "20~30명"),
        room(199, "제2문화강좌실", "15~20명"),
        room(197, "다목적홀", "90명 이상 · 10:00~21:00"),
      ],
    }],
  },
  {
    kind: "room",
    name: "청학도서관",
    address: "청학로 80 · 남촌동 복합청사 B동 2층",
    preview: "문화강좌실 · 세미나실",
    desks: [{
      phone: "031-8036-6494",
      instructions: "10:00~21:00 사이에 한 번에 3시간, 월 4회까지 이용할 수 있어요. 신청 전 전화로 일정을 협의하세요.",
      items: [
        room(1980, "문화강좌실", "10~18명 · 교육·회의"),
        room(228, "세미나실 2", "10명 · 연구·동아리"),
      ],
    }],
  },
  {
    kind: "room",
    name: "초평도서관",
    address: "발안로 1353-11 · 지하 1층",
    preview: "문화강좌실 · 10~30명",
    desks: [{
      phone: "031-8036-6196",
      instructions: "도서관 행사와 강좌가 없는 시간을 전화로 협의하세요. 주차 공간이 좁아요.",
      items: [room(251, "문화강좌실", "10~30명 · 평일 10:00~21:00 · 주말 10:00~17:00")],
    }],
  },
  {
    kind: "room",
    name: "햇살마루도서관",
    address: "오산로132번길 28-6 · 1층",
    preview: "강의실 · 희망소극장",
    desks: [{
      phone: "031-8036-6502",
      instructions: "강의와 공연 모두 신청 전 전화로 일정을 협의하세요.",
      items: [
        room(209, "행복배움터", "10~20명 · 강의"),
        room(210, "희망소극장", "30~60명 · 공연·발표"),
      ],
    }],
  },
];

function compact(name: string) {
  return name.replace(/\s+/gu, "");
}

export function rentalsFor(placeName?: string) {
  if (placeName === undefined) return rentalPlaces;
  const key = compact(placeName);
  return rentalPlaces.filter((place) =>
    compact(place.name) === key ||
    (place.kind === "room" && "오산시" + place.name === key) ||
    place.aliases?.some(alias => compact(alias) === key),
  );
}
