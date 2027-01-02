export type Benefit = {
  id: string;
  scope: '오산시' | '경기도' | '전국';
  name: string;
  target: string;
  support: string;
  deadline: string;
  method: string;
  url: string;
  phone?: string;
  action?: { label: string; url: string };
};

// 안내를 확인한 날짜입니다. 신청 개시일이나 자격 판정 기준일과 구분합니다.
export const benefitsCheckedOn = '2027-01-01';

export const benefits: Benefit[] = [
  {
    id: '400000000107',
    scope: '오산시',
    name: '어린이집 입학준비금·활동비 지원',
    target: '오산에 주민등록을 두고 오산 어린이집에 생애 처음 입소하는 아이 또는 오산 어린이집에 다니는 관내 기초생활수급·한부모·차상위 가정의 아이',
    support: '첫 입소 때 입학준비금을 한 번 지원해요. 법정 저소득 가정은 입학금 외에 현장학습비와 특별활동비도 지원받을 수 있어요.',
    deadline: '상시 신청',
    method: '아이가 다니는 어린이집에 신청하세요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/400000000107',
    phone: '031-8036-7503',
  },
  {
    id: 'O00009300001',
    scope: '오산시',
    name: '하수도 요금 감면',
    target: '태아를 포함해 미성년 자녀가 3명 이상인 가구, 기초생활수급·차상위·한부모·조손 가정, 중증장애인이 사는 가구 등',
    support: '매달 하수도 사용료 일부를 깎아 줘요.',
    deadline: '상시 신청',
    method: '오산시 행정복지센터에 방문해 신청하세요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/O00009300001',
    phone: '031-8036-6103',
  },
  {
    id: 'O00009200001',
    scope: '오산시',
    name: '오산스포츠센터 이용료 감면',
    target: '65세 이상, 장애인, 국가유공자, 기초생활수급자, 한부모가족, 막내가 18세 이하인 다자녀가족 등',
    support: '센터 이용료를 할인해요. 할인율은 종목과 자격에 따라 달라요.',
    deadline: '상시 신청',
    method: '스포츠통합사이트에 가입해 신청하거나 자격을 증명할 서류를 센터에 제출하세요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/O00009200001',
    phone: '031-371-1721',
    action: { label: '오산도시공사 스포츠통합사이트', url: 'https://www.osansports.or.kr/' },
  },
  {
    id: '400000000124',
    scope: '오산시',
    name: '오산시 시민안전보험',
    target: '오산시에 주민등록을 둔 시민과 등록외국인',
    support: '별도 가입 절차 없이 화재나 대중교통 사고 등 보장 항목에 해당할 때 보험금을 청구할 수 있어요.',
    deadline: '사고일 기준 보장 내용과 청구 기한은 공제회에 문의',
    method: '한국지방재정공제회에 필요한 서류를 문의한 뒤 청구서와 증빙을 직접 제출하세요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/400000000124',
    phone: '1577-5939',
  },
  {
    id: 'O00009200006',
    scope: '오산시',
    name: '공영주차장 요금 감면',
    target: '장애인, 국가유공자, 다자녀 가정, 경차·저공해차 운전자 등',
    support: '오산도시공사 공영주차장에서 이용 자격과 차종에 따라 주차 요금을 할인해요.',
    deadline: '상시 신청',
    method: '주차포털에서 사전등록 대상과 필요 서류를 확인하세요. 비대면 자격 확인으로 자동 할인되는 차량은 따로 등록할 필요가 없어요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/O00009200006',
    phone: '031-371-1830',
    action: { label: '주차 할인 사전등록 안내', url: 'https://parking.osuc.or.kr/service/notice/pd' },
  },
  {
    id: '400000000117',
    scope: '오산시',
    name: '중증장애인 택시요금 지원',
    target: '오산시에 등록한 중증장애인 중 시설에 입소하지 않은 분',
    support: '희망플러스카드로 결제한 택시요금 일부를 월 한도 내에서 다음 달 말에 본인 계좌로 돌려받아요.',
    deadline: '상시 신청',
    method: '오산시청 노인장애인과에 방문 신청한 뒤 NH농협은행 오산시청지점에서 전용 체크카드를 발급받으세요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/400000000117',
    phone: '031-8036-7458',
  },
  {
    id: 'O00009200005',
    scope: '오산시',
    name: '교통약자 이동 지원',
    target: '보행상 장애가 있는 중증장애인, 장기요양 1~3등급 수급자 등. 65세 이상이나 임산부는 대중교통 이용이 어렵다는 진단서가 필요해요.',
    support: '교통약자 이동지원 차량을 거리별 요금으로 이용할 수 있어요.',
    deadline: '상시 신청',
    method: '오산시 교통약자이동지원센터에 이용 자격을 문의하세요. 특별교통수단은 경기도 광역이동지원시스템이나 전화·문자 1666-0420으로 신청해요.',
    url: 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/O00009200005',
    phone: '031-371-1895',
    action: { label: '경기도 특별교통수단 이용 안내', url: 'https://ggsts.gg.go.kr/' },
  },
  {
    id: '641000000137',
    scope: '경기도',
    name: '경기도 산후조리비 지원',
    target: '경기도에 출생 등록한 2026년 출생아까지 대상이에요. 부모 중 한 명이 출생일과 신청일에 경기도에 주민등록을 두고 신청일에 실제 거주해야 해요.',
    support: '출생아 수에 따라 산후조리비를 지역화폐로 지급해요.',
    deadline: '출생일부터 12개월 이내 · 2027년 출생아는 신청 불가',
    method: '부모가 출생등록지 행정복지센터를 방문하거나 출생신고 후 경기민원24에서 신청하세요. 외국인은 방문 신청만 가능해요.',
    url: 'https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?bnefType=all&svcId=641000000137&svcSeq=1002198',
    phone: '031-8036-6075',
    action: { label: '경기민원24 산후조리비 신청 안내', url: 'https://gg24.gg.go.kr/svcreqst/selectSvcReqst.do?sch_tab_code=10&svc_seq=803' },
  },
  {
    id: 'B55145700016',
    scope: '전국',
    name: '맘편한 코레일 임산부 열차 할인',
    target: '임산부 인증을 마친 코레일 회원과 함께 타는 동반자 1명',
    support: 'KTX와 무궁화호 등 일반열차의 할인 좌석을 예매할 수 있어요.',
    deadline: '예매 전 자격 등록 · 할인 좌석은 열차별로 달라요.',
    method: '코레일 회원가입 후 역 창구에서 임산부 인증을 받거나 정부24 맘편한 임신 서비스로 신청하세요.',
    url: 'https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?bnefType=all&svcId=B55145700016&svcSeq=94779',
    phone: '1544-7788',
    action: { label: '코레일 열차 할인 안내', url: 'https://www.korail.com/ticket/discountSystem/KTX' },
  },
];

export type BenefitUpdate = {
  id: string;
  updated: string;
  documents: string[];
  deadline?: string;
};

export type BenefitsFeed = {
  validUntil?: number;
  items: BenefitUpdate[];
  checkedAt: string | null;
  partial: boolean;
};

// KST midnight and the age of the original response both limit the supplement.
export function benefitExpiresAt(feed: BenefitsFeed, now = Date.now()) {
  const day = 86_400_000, offset = 9*3_600_000;
  const midnight = (Math.floor((now+offset)/day)+1)*day-offset;
  const until = Math.min(midnight, feed.validUntil ?? Infinity);
  if (!feed.checkedAt) return feed.items.length ? 0 : until;
  const checked = Date.parse(feed.checkedAt);
  if (!Number.isFinite(checked) || checked>now || checked<midnight-day) return 0;
  return Math.min(until,checked + 12*3_600_000);
}
