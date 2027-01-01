import {cityNotice, type Job} from "./jobs";

// Original summaries of dated announcements. Keep contact details on the
// employer's own site unless the announcement lists a public office line.
export const jobsCheckedAt="2027-01-01";
const jobaba=(id:number)=>"https://apply.jobaba.net/bsns/bsnsDetailView.do?bsnsSeq="+id;
const college=(id:number)=>"https://www.osan.ac.kr/?menuno=958&act=view&bbsno="+id;
const winter={category:"공공",employer:"오산시",start:"2026-12-28T09:00",end:"2027-01-04T18:00"} as const;

export const verifiedJobs:(Job & {posted:string})[]=[
  {
    ...winter,id:"city-53693",schedule:"하루 3시간 또는 5시간",title:"홍익일자리",count:45,posted:"2026-12-23",
    place:"오산시청·복지시설·행정복지센터 등",
    eligibility:"12월 23일 기준 오산시 거주 만 18~75세. 가구 중위소득 70% 이하, 공제 후 재산 4억 원 이하 등 공고 기준을 충족해야 해요.",
    work:"1월 18일~6월 11일, 환경 정비·행정·급식 보조 등. 하루 3시간 또는 5시간, 만 65세 이상은 3시간이에요.",
    pay:"시급 10,700원",method:"방문 접수",
    instructions:"오산고용복지플러스센터 3층 일자리센터(경기동로 51)에 신청서와 신분증, 주민등록등본 등 해당 서류를 가져가세요. 휴일에는 방문 전에 접수 여부를 문의하세요.",
    url:cityNotice("53693","0302010000"),phone:"031-8036-7591",
  },
  {
    ...winter,id:"city-53694",schedule:"주 5일",title:"청년인턴",count:54,posted:"2026-12-23",
    place:"소리울도서관·보건소·이루잡 등",
    eligibility:"12월 23일 기준 오산시에 주민등록을 둔 만 18~34세 미취업 청년",
    work:"1월 25일~6월 18일, 공공기관 업무 보조. 주 5일, 하루 8시간 53명과 4시간 1명을 뽑아요.",
    pay:"시급 11,620원",method:"온라인 접수",instructions:"근무 예정지 목록과 자기소개서 양식을 확인한 뒤 잡아바 어플라이에서 신청하세요.",
    url:cityNotice("53694","0302010000"),apply:jobaba(6128),phone:"031-8036-7591",
  },
  {
    ...winter,id:"city-53659",schedule:"주말 7시간",title:"대학생 주말일자리",count:24,posted:"2026-12-21",
    place:"오색시장 고객지원센터·시립도서관 등",
    eligibility:"12월 21일 기준 오산시에 주민등록을 둔 만 18~29세 국내 전문대 이상 재학생·휴학생. 대학원생과 사이버대·방송통신대 학생 등은 제외돼요.",
    work:"1월 23일~4월 18일, 하루 7시간. 기관마다 주말 근무일과 격주 근무 여부가 달라요.",
    pay:"시급 11,620원",method:"온라인 접수",instructions:"주말 근무가 가능한 날짜를 근무 예정지별로 확인한 뒤 잡아바 어플라이에서 신청하세요.",
    url:cityNotice("53659","0302010000"),apply:jobaba(6117),phone:"031-8036-7590",
  },
  {
    id:"city-53770",schedule:"하루 8시간",category:"공공",employer:"오산시",title:"오산천 유지관리",posted:"2026-12-31",count:2,
    start:"2027-01-06T09:00",end:"2027-01-08T18:00",place:"오산천 일대",
    eligibility:"신청일 기준 만 19세 이상으로 평일 야간과 휴일 근무가 가능해야 해요. 시 기간제 근무 이력과 지방세 납부 등 요건도 살펴보세요.",
    work:"1월 18일~10월 15일 예정. 하루 8시간, 하천 순찰과 산책로 시설물 보수·정비를 맡아요.",
    pay:"일급 92,960원",method:"방문 접수",
    instructions:"오산고용복지플러스센터 3층 일자리센터 2번 창구(경기동로 51)에서 09:00~18:00에 접수해요. 점심시간 12:00~13:00은 제외해요.",
    url:cityNotice("53770"),phone:"031-8036-6773",
  },
  {
    id:"fire-6152",schedule:"주 5일",category:"공공",employer:"오산소방서",title:"기간제 조리사",posted:"2026-12-31",count:1,
    start:"2026-12-31T09:00",end:"2027-01-08T18:00",place:"원동119안전센터 · 경기대로 99",
    eligibility:"만 18세 이상, 공고 전날부터 면접일까지 경기도에 주민등록을 유지해야 해요. 공고에 명시된 조리 자격이 필요해요.",
    work:"1월 18일~8월 31일, 주 5일 10:00~18:00. 13:00~15:00은 휴게시간이에요.",
    pay:"일급 77,970원",method:"온라인 접수",instructions:"잡아바 어플라이에서 첨부 공고와 제출 서식을 확인하고 신청하세요.",
    url:jobaba(6152),phone:"031-8059-7214",
  },
  {
    id:"osan-u-99",schedule:"1년 계약",category:"교육·보육",employer:"오산대학교",title:"평생교육원 조교",count:1,
    posted:"2026-12-23",start:"2026-12-23",end:"2027-01-03T23:59",place:"오산대학교 평생교육원 · 청학로 45",
    eligibility:"전문학사 이상. 전공심화과정 학생도 지원할 수 있어요.",
    work:"2월 1일부터 1년 계약. 최대 2년까지 근무할 수 있어요.",
    method:"이메일",instructions:"대학 채용 공고에 첨부된 조교 이력서 양식으로 작성해 공고에 적힌 이메일로 보내세요.",
    url:college(99),phone:"031-370-2537",
  },
  {
    id:"osan-u-101",schedule:"정규·대체직",category:"교육·보육",employer:"오산대학교",title:"대학 행정·학생상담사",
    posted:"2026-12-30",start:"2026-12-30",end:"2027-01-10T23:00",place:"오산대학교 · 청학로 45",
    eligibility:"정규직은 학사 이상, 휴직 대체직은 전문학사 이상이에요. 학생상담사는 별도 자격 요건이 있어요.",
    work:"정규직 대학 행정·학생 상담, 휴직 대체 행정직. 대체직은 2월 1일~2028년 3월 31일 근무해요.",
    method:"온라인 접수",instructions:"대학의 직원 채용 공고에서 직무별 요건과 지원서 작성 안내를 먼저 확인하세요.",
    url:college(101),phone:"031-370-2564",
  },
  {
    id:"osan-u-100",schedule:"첫 계약 2년",category:"교육·보육",employer:"오산대학교",title:"e스포츠과 방송 분야 교원",count:1,
    posted:"2026-12-29",start:"2026-12-29",end:"2027-01-13T16:00",place:"오산대학교 · 청학로 45",
    eligibility:"학사 이상, 산업체 경력 10년 이상 등 산학협력중점교원 요건",
    work:"3월 1일 임용 예정. 첫 계약 기간은 2년이에요.",
    method:"온라인 후 서류 제출",instructions:"1월 13일 16시까지 온라인으로 접수한 뒤 1월 14일 16시까지 등기 또는 방문으로 서류를 제출하세요. 도착일 기준이에요.",
    url:college(100),phone:"031-370-2532",
  },
  {
    id:"osan-hs-70564",schedule:"1년 계약",category:"교육·보육",employer:"오산고등학교",title:"기간제 교사",count:10,
    posted:"2026-12-31",start:"2026-12-31",end:"2027-01-07",place:"오산고등학교 · 청학로 43",
    eligibility:"해당 과목 자격 요건은 학교가 첨부한 공고문에서 확인하세요.",
    work:"3월 1일~2028년 2월 29일. 수학 4명, 국어·생명과학·음악·일본어·사서·미술 각 1명을 뽑아요.",
    method:"이메일·우편",instructions:"1월 7일 도착분까지 받아요. 학교 공고문에서 제출처를 확인하세요. 우편은 오산고등학교 행정실로 보내세요.",
    url:"https://www.goe.go.kr/recruit/ad/func/pb/hnfpPbancInfoView.do?pbancSn=70564",
  },
  {
    id:"child-2378701",schedule:"3월부터",category:"교육·보육",employer:"산새소리어린이집",title:"담임·보조교사",count:2,
    posted:"2026-12-29",start:"2026-12-29",end:"2027-01-31",place:"중앙동 · 운암로 64",
    eligibility:"보육교사 2급 이상",work:"3월부터 근무할 담임교사와 보조교사를 각 1명씩 뽑아요.",
    method:"이메일",instructions:"경기육아종합지원센터에서 어린이집이 안내한 제출 서류와 받는 주소를 확인하세요.",
    url:"https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSl.jsp?JOSEQ=2378701&flag=Sl",
  },
  {
    id:"child-2377575",category:"교육·보육",employer:"아이야어린이집",title:"오전 보조·연장반 겸직",count:1,
    posted:"2026-12-28",start:"2026-12-28",end:"2027-01-30",place:"내삼미로 142",
    eligibility:"보육교사 1급",work:"1월부터 오전 보조와 연장반을 함께 담당해요.",
    pay:"월 2,278,000원",method:"이메일",instructions:"이력서와 자기소개서를 어린이집이 안내한 이메일로 보내세요.",
    url:"https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSl.jsp?JOSEQ=2377575&flag=Sl",
  },
  {
    id:"child-2379222",schedule:"15~19시",category:"교육·보육",employer:"파라곤햇살어린이집",title:"새 학기 연장반 교사",
    posted:"2026-12-30",start:"2026-12-30",end:"2027-02-28",place:"죽담로 69",
    work:"새 학기에 15:00~19:30 연장반을 맡아요.",pay:"월 1,123,500원",method:"이메일 후 문자",
    instructions:"어린이집이 안내한 이메일로 이력서를 보낸 뒤 담당자에게 문자로 알려 주세요.",
    url:"https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSl.jsp?JOSEQ=2379222&flag=Sl",
  },
];
