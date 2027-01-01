import type { Site } from "./sites";

// A report of work already under way is not a start date. Retire such
// reports on reviewBy, not on a distant target month for opening to traffic.
export type Work = {
  name:string;
  kind:"도로"|"건축"|"시설";
  asOf:string;
  planned?:boolean;
  progress?:string;
  starts?:string;
  ends?:string;
  reviewBy:string;
  when:string;
  impact:string;
  source:string;
  url:string;
  extraSource?:string;
  replaces?:string;
  point?:{id:string;lat:number;lon:number;address:string};
};

const roads="https://www.newsis.com/view/NISX20261207_0003898523";
const sports="https://www.osansports.or.kr/fmcs/34?action=read&action-value=";
export const worksCheckedAt="2027-01-01";

// Road markers anchor to a named approach or junction on the base map.
// Do not extrapolate a work boundary, a closed lane or a route from a point.
export const works: Work[]=[
  {
    name:"대원지하차도",kind:"도로",asOf:"2026-12-07",reviewBy:"2027-03-31",
    point:{id:"daewon-underpass",lat:37.13589,lon:127.07833,address:"동부대로 · 남부대로 교차부 일대"},
    when:"2028년 12월 상행 2차로 임시 개통, 2029년 12월 전면 개통 목표",
    impact:"동부대로 아래에 차량이 지나갈 수 있도록 땅을 파고 지하차도 구조물을 설치하고 있어요.",
    source:"오산시 도로망 발표 · 뉴시스",url:roads,
    extraSource:"https://www.osancouncil.go.kr/council/viewer/minutes/2729.do",replaces:"life-road-003",
  },
  {
    name:"경부선 횡단도로",kind:"도로",asOf:"2026-12-07",reviewBy:"2027-03-31",
    point:{id:"osancheon-crossing",lat:37.14066,lon:127.06183,address:"누읍동~원동 · 오산천 산책로 일대"},
    when:"2026년 10월 16일 하천 구간 공사 재개 · 2028년 10월 오산천교 우선 개통 목표",
    impact:"LG화학 앞 목교부터 환경사업소 앞 징검다리 사이에 보행로와 자전거길 일부 통제가 안내됐어요. 산책이나 자전거 이동 전에 현장 우회 표지를 살펴보세요.",
    source:"오산시 공사 재개 안내 · 대한경제",url:"https://www.dnews.co.kr/uhtml/view.jsp?idxno=202610170126369880955",
    extraSource:roads,replaces:"chg-004",
  },
  {
    name:"서부로 가장교차로",planned:true,kind:"도로",asOf:"2026-12-07",reviewBy:"2027-03-31",
    point:{id:"gajang-junction",lat:37.15772,lon:127.04238,address:"서부로 · 가장교~가장1교 약 450m"},
    when:"2027년 상반기 재시공 착공 목표 · 2028년 6월 준공 목표",
    impact:"금암교차로와 가장교차로를 잇는 임시 우회도로가 2026년 5월 18일 열렸어요. 본선 재시공은 설계와 심의를 거쳐 시작할 계획이에요.",
    source:"경인방송 · 서부로 임시 연결도로",url:"https://news.ifm.kr/news/articleView.html?idxno=471208",
    extraSource:"https://news.ifm.kr/news/articleView.html?idxno=487483",replaces:"life-road-002",
  },
  {
    name:"양산동~국도 1호선",kind:"도로",asOf:"2026-12-07",reviewBy:"2027-03-31",
    point:{id:"yangsan-route-1",lat:37.19781,lon:127.03637,address:"양산로 · 세남로 교차부 일대"},
    when:"2026년 12월 공정률 45% · 2027년 6월 준공 목표",
    impact:"세마 e편한세상 쪽에서 국도 1호선까지 이어지는 새 길을 만들고 있어요. 개통되면 양산동에서 국도 1호선으로 바로 진입할 수 있어요.",
    source:"오산시 · 주요 도로 사업 현황도",url:"https://img1.newsis.com/2026/12/07/NISI20261207_0002312573_web.jpg?rnd=20261207114857",
    extraSource:"https://www.osancouncil.go.kr/council/viewer/minutes/4108.do",replaces:"life-road-004",
  },
  {
    name:"지곶동~금암동",kind:"도로",asOf:"2026-12-07",reviewBy:"2027-02-28",progress:"일부 개통",
    point:{id:"jigot-geumam",lat:37.16872,lon:127.02724,address:"세마문학로 · e편한세상 오산세교 앞 삼거리 일대"},
    when:"2026년 8월 200m 구간 우선 개통 · 2028년 전 구간 개통 목표",
    impact:"세교 아파트 앞에서 가장산업단지 쪽으로 일부 구간을 먼저 열었어요. 금암동까지 이어지는 도로는 공사를 마친 뒤 개통할 예정이에요.",
    source:"오산시의회 · 제308회 본회의",url:"https://www.osancouncil.go.kr/council/viewer/minutes/4111.do",
    extraSource:"https://www.newsis.com/view/NISX20260818_0003752623",replaces:"life-road-005",
  },
  {
    name:"신장2동 신청사",kind:"건축",asOf:"2026-12-07",reviewBy:"2027-02-28",
    point:{id:"sinjang2-hall-work",lat:37.169032,lon:127.065271,address:"수청동 621-1 · 신장2동 행정복지센터 신축 부지"},
    when:"2026년 12월 공정률 72% · 2027년 2월 준공 목표",
    impact:"신청사를 짓고 있어요. 민원 창구 이전일은 준공일과 다를 수 있어요. 방문 전 행정복지센터 공지를 확인해 주세요.",
    source:"오산시 · 주요 사업 현황도",url:"https://img1.newsis.com/2026/12/07/NISI20261207_0002312573_web.jpg?rnd=20261207114857",
    extraSource:"https://www.osancouncil.go.kr/council/viewer/video/minutes/1279.do",replaces:"chg-sinjang2-hall",
  },
  {
    name:"서동 우미 린 레이크시티",kind:"건축",asOf:"2026-12-31",reviewBy:"2027-02-28",
    point:{id:"seodong-lake-work",lat:37.1523562,lon:127.0440191,address:"서동 50번지 일원 · 오산 서2구역"},
    when:"2026년 12월 공정률 19.94% · 2029년 7월 준공 예정",
    impact:"공동주택 지하층의 기둥과 벽을 세우는 골조 공사를 진행하고 있어요. 지도는 시공사가 안내한 사업지 위치를 가리켜요.",
    source:"우미 린 · 월별 공사 공정표와 현장 위치",url:"https://www.lynn.co.kr/ko/movein/construction-view.do?product_works_id=248",
  },
  {
    name:"원동초 스포츠센터",kind:"시설",asOf:"2026-11-23",starts:"2026-12-01",ends:"2027-01-31",reviewBy:"2027-01-31",
    when:"수영장 12월~1월 · 체육관 1월 · 다목적실 12월",
    impact:"시설 개선 공사로 수영장과 체육관은 1월 31일까지 쉬어요. 다목적실의 공사 휴관은 12월에 끝났어요.",
    source:"오산도시공사 · 원동초 스포츠센터 휴관표",url:sports+"15758e768c31751517d6ac9fd74ed5d4",
  },
  {
    name:"운천초등학교",kind:"시설",asOf:"2026-12-16",starts:"2027-01-04",ends:"2027-02-01",reviewBy:"2027-02-01",
    when:"운동장 1월 4일~29일 · 간이체육실 1월 4일~2월 1일",
    impact:"방학 중 시설 공사로 학교 안에 차를 들이기 어려울 수 있어요. 방문 전에 학교의 차량 출입 안내를 확인해 주세요.",
    source:"운천초등학교 · 겨울방학 시설 공사",url:"https://uncheon-e.goehs.kr/uncheon-e/na/ntt/selectNttInfo.do?mi=6685&bbsId=3360&nttSn=1335940",
  },
  {
    name:"매홀중학교",kind:"시설",asOf:"2026-12-28",starts:"2027-01-06",ends:"2027-02-26",reviewBy:"2027-02-26",
    when:"1월 6일~2월 26일 · 한울벗 도서관",
    impact:"냉난방기 공사로 학교도서관이 쉬어요. 방학 대출 도서는 3월 5일에 반납해 주세요.",
    source:"매홀중학교 · 한울벗 도서관 휴관",url:"https://maehol-m.goehs.kr/maehol-m/na/ntt/selectNttInfo.do?mi=11515&bbsId=6087&nttSn=1353472",
  },
  {
    name:"오산오색문화체육센터",kind:"시설",asOf:"2026-11-29",starts:"2027-01-18",ends:"2027-03-31",reviewBy:"2027-03-31",
    when:"1월 18일~3월 31일 예정 · 대체육관과 소체육관",
    impact:"시설 개선 공사로 두 체육관의 대관을 중단해요. 공사 진행에 따라 대관을 다시 시작하는 날이 달라질 수 있어요.",
    source:"오산도시공사 · 오색문화체육센터 대관 안내",url:sports+"412f53b1cbb15dbeaf869e4f30bee829",
  },
];

const byName = new Map(works.map(w=>[w.name,w]));
// A retired entry must not cause an older development article to resurface.
export const replacedWorkIds=new Set(works.flatMap(w=>w.replaces ? [w.replaces] : []));
export function pastWork(name:string,day:string) {
  const work=byName.get(name);
  return work && day>work.reviewBy ? work : undefined;
}

export function workAt(name:string,day:string) {
  const work=byName.get(name);
  if (!work || day<work.asOf || day>work.reviewBy || (work.ends && day>work.ends)) return;
  const planned=!!work.planned || !!(work.starts && day<work.starts);
  const label=planned ? work.starts ? Number(work.starts.slice(5,7))+"/"+Number(work.starts.slice(8))+" 공사 예정" : "재시공 예정" : work.progress ?? "공사 중";
  return {work,planned,label};
}

export const workSites:Site[]=works.flatMap(w=>w.point ? [{
  ...w.point,name:w.name,category:w.kind+" 공사",model:w.kind==="도로"?"roadwork":"construction",
  note:"",url:w.url,coordSource:w.kind==="도로" || w.replaces==="chg-sinjang2-hall"?"https://www.openstreetmap.org/?mlat="+w.point.lat+"&mlon="+w.point.lon:w.url,
  checkedAt:worksCheckedAt,referenceDate:w.asOf,
}] : []);
export function activeWorks(day:string) {
  return works.flatMap(w=>{
    const current=workAt(w.name,day);
    return current ? [current] : [];
  }).sort((a,b)=>Number(a.planned)-Number(b.planned) ||
    (a.work.starts ?? "9999").localeCompare(b.work.starts ?? "9999"));
}

export function isWorkSite(site:Site) {
  return site.model==="roadwork" || site.model==="construction";
}
