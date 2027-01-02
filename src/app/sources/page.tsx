import { benefitsCheckedOn } from "@/lib/benefits";
import {jobabaDate} from "@/lib/live/jobaba";
import { verifiedJobs, jobsCheckedAt } from "@/lib/verified-jobs";
import { cityHiring } from "@/lib/jobs";
import { works, worksCheckedAt, isWorkSite } from "@/lib/map/works";
import Link from "next/link";
import {coursePortal,timetables} from "@/lib/center-visit";
import { shopReferences } from "@/lib/nearby-shops";
import { checkedDay } from "@/lib/service-day";
import { formatDateTime } from "@/lib/format";
import { archivedChargerSource, hiraFacilitySource, osanFactorySource, typeOneTerms } from "@/lib/licenses";
import { DataLicenses } from "@/components/DataLicenses";
import { PrivacyChoices } from "@/components/PrivacyChoices";
import { facilities } from "@/lib/map/municipal";
import { trafficSource } from "@/lib/map/traffic-lines";
import { wasteSources, wasteCheckedAt } from "@/lib/waste";
import cameras from "@/lib/map/traffic-cameras.json";
import schedules from "@/lib/live/restaurant-hours.json";
import civicLinks from "@/lib/map/civic-links.json";
import catalog from "@/lib/osan-catalog.json";
import parking from "@/lib/map/parking.json";
import stores from "@/lib/bag-stores.json";
import { librarySource } from "@/lib/map/libraries";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";
import civic from "@/lib/civic.json";
import serviceCivic from "@/lib/local-services/civic.json";
import serviceDaily from "@/lib/local-services/daily.json";
import serviceStreet from "@/lib/local-services/street.json";
import { sites } from "@/lib/map/sites";
import { readDataJson } from "@/lib/data";
import { sourceHref } from "@/lib/incoming";
import { loadNeighborhood, type LifeRecord } from "@/lib/local-data";

type Reference = { title: string; url?: string | null; source?: string; checked_at?: string; reference_date?: string };

// This page is a Server Component. Only the selected public references go into the HTML.
const serviceTopic = "생활시설과 도로 안전";
const serviceReferences: Reference[] = [
  ...serviceCivic.sources.map(s => ({
    title:s.title, url:s.url, checked_at:s.checked,
    source:`${s.provider} · 시설별 최종 수정일 ${checkedDay(s.modifiedFrom)}~${checkedDay(s.modifiedTo)}`,
  })),
  ...serviceCivic.sources.flatMap(s => (s.buildingChecks ?? []).map(item => ({
    title:item.name+" · 건물 대표 위치",url:item.url,checked_at:item.checked,source:"주소찾기 · 도로명과 건물명 대조",
  }))),
  {title:"발급기 문의 · 오산시청 대표전화",url:"https://eminwon.osan.go.kr/emwp/emwpIndex.html",checked_at:"2027-01-02"},
  {title:"오산이음라운지 개관 안내 · 부산중앙로 49",url:"https://www.ggc.go.kr/site/regional/communicate/view/17410",checked_at:"2027-01-02"},
  ...[...serviceDaily.sources, ...serviceStreet.sources].map(s => ({
    title:s.title.replace("행정안전부_", ""), url:s.url, reference_date:s.asOf, checked_at:s.checked,
    source:s.provider + (s.license==="저작자표시" ? " · 저작자표시" : ""),
  })),
];

function positionSource(name: string, source: string, coordDate?: string): Reference {
  const url = source.match(/https:\/\/\S+/)?.[0];
  const note = source.startsWith("data/facilities.") ? "같은 도로명주소에 있는 건물의 대표 위치"
    : source.startsWith("소상공인") ? "소상공인시장진흥공단 상가정보 · 2026-09-30 기준" : "";
  return { title: [name + " 위치", note].filter(Boolean).join(" · "), url, reference_date: coordDate };
}

function references(records: LifeRecord[]): Reference[] {
  return records.flatMap(item => [
    item,
    ...(item.extra_url ? [{ title: item.title + " · " + (item.extra_label || "추가 근거"), url: item.extra_url }] : []),
    ...item.positions.filter(position => position.url).map(position => ({
      title: [item.title, position.who, position.stance].filter(Boolean).join(" · "),
      url: position.url,
    })),
  ]);
}

export default async function SourcesPage() {
  const local = await loadNeighborhood();
  // Individual permit rows have no public detail page. Keep the shared
  // catalog in the source directory, never as a shop or application URL.
  const businesses = local.businesses.map(item => {
    const catalog = item.source_id && local.sources.find(source => source.id === item.source_id);
    return catalog && !item.url ? { ...item, url: catalog.url } : item;
  });
  const groups: Array<[string, Reference[]]> = [
    [serviceTopic, serviceReferences],
    ["생활시설 이용 절차와 위치 대조", [
      {title:"국민안전24 안전지도 · 민방위 대피소와 지진옥외 대피소",url:serviceCivic.shelters[0].lookupUrl,checked_at:"2027-01-02"},
      {title:"오산도시공사 · 이동지원 대상, 요금과 차량별 접수 시간",url:serviceDaily.mobility[0].guideUrl,checked_at:"2027-01-02"},
      {title:"오산도시공사 · 이동지원센터 방문 위치",url:"https://www.osuc.or.kr/cms/content/view/225",checked_at:"2027-01-02"},
      {title:"경기도 광역이동지원센터 · 특별교통수단 회원 등록과 신청",url:serviceDaily.mobility[0].bookingUrl,checked_at:"2027-01-02"},
      {title:"정부24 온동네돌봄 · 지역아동센터 찾기와 신청 절차",url:"https://www.gov.kr/portal/onestopSvc/alltowncare",checked_at:"2027-01-02"},
      {title:"국가아동권리보장원 · 지역아동센터 이용 신청 안내",url:"https://www.ncrc.or.kr/ncrc/cm/cntnts/cntntsView.do?cntntsId=1152&mi=1062",checked_at:"2027-01-02"},
      {title:"자동차365 · 자동차검사 안내와 민간 검사소 찾기",url:serviceDaily.inspections[0].guideUrl,checked_at:"2027-01-02"},
      {title:"소상공인시장진흥공단 상가정보 · 발급기 건물 위치 대조",url:"https://www.data.go.kr/data/15083033/fileData.do",reference_date:"2026-09-30"},
      {title:"한국승강기안전공단 승강기 설치 건물 · 발급기 건물 위치 대조",url:"https://www.data.go.kr/data/15156424/fileData.do",reference_date:"2025-12-12"},
      {title:"행정안전부 무료 와이파이 · 차량등록사업소 대표 위치 대조",url:"https://www.data.go.kr/data/15075537/fileData.do",reference_date:"2025-06-25",checked_at:"2027-01-02"},
    ]],
    ["버스 정류장과 승차 방향", [
      {title:"국토교통부 전국 버스정류장 위치정보 · 2026년 11월 9일 수집한 정류장 번호와 위치",url:"https://www.data.go.kr/data/15067528/fileData.do"},
      {title:"경기버스정보 · 정류장별 경유 노선과 다음 정류장",url:"https://www.gbis.go.kr/gbis2014/schBus.action"},
    ]],
    ["시장·국회의원·시의회 활동과 지도 글",[
      {title:"오산시 공식 블로그",url:"https://blog.naver.com/osan_si"},
      {title:"조용호 시장 블로그",url:"https://blog.naver.com/yooa0618"},
      {title:"차지호 의원 블로그",url:"https://blog.naver.com/chajiho5301"},
      {title:"차지호 의원 유튜브",url:"https://www.youtube.com/@future_chajiho"},
      {title:"오산시의회 의원 명단과 개인 SNS",url:"https://www.osancouncil.go.kr/council/kr/member/name.do"},
      {title:"오산시의회 회의록·발의 의안",url:"https://www.osancouncil.go.kr/council/assembly/main.do"},
      {title:"오산시의회 언론보도",url:"https://www.osancouncil.go.kr/council/kr/pressBBS.do"},
    ]],
    ["장소별 YouTube 영상", [
      {title:"오산시",url:"https://www.youtube.com/@osan_si",checked_at:"2027-01-01"},
      {title:"오산문화재단",url:"https://www.youtube.com/@osancf",checked_at:"2027-01-01"},
      {title:"오산시립미술관",url:"https://www.youtube.com/@osanmuseumofart",checked_at:"2027-01-01"},
      {title:"YouTube 아이콘 사용 지침",url:"https://developers.google.com/youtube/terms/branding-guidelines"},
    ]],
    ["오산역 시간표와 공휴일", [
      ...[metro,rail].map(t => ({title:t.source + " · " + t.asOf + " 기준", url:t.url})),
      {title:"우주항공청 2026년 월력요항",url:"https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?plcyBrfNo=202"},
      {title:"우주항공청 2027년 월력요항",url:"https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?plcyBrfNo=431"},
      {title:"관공서의 공휴일에 관한 규정",url:"https://www.law.go.kr/lsInfoP.do?chrClsCd=010102&lsiSeq=285779&viewCls=lsRvsDocInfoR"},
    ]],
    ["주차·봉투 판매소·도서관", [
      {title:parking.source, url:parking.url, checked_at:parking.asOf},
      {title:"공영주차장별 위치와 주차면수", url:"https://parking.osuc.or.kr/park/introduction", checked_at:parking.asOf},
      {title:"은빛개울공원 제1 부설주차장 유료 운영 안내",url:"https://parking.osuc.or.kr/board/NOTICE/BOARD_NUM_20261203102227"},
      {title:"오산도시공사 주차장별 요금 안내",url:"https://www.osuc.or.kr/cms/content/view/202"},
      {title:stores.source, url:stores.url, checked_at:stores.asOf},
      {title:"오산시 도서관 이용시간과 휴관일",url:librarySource,checked_at:"2026-12-31"},
      {title:"도서관 명절·정기 휴관 안내",url:"https://www.osanlibrary.go.kr/jungang/menu/10120/contents/40038/contents.do"},
      {title:"도서관 운영 변경 공지",url:"https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostList.do"},
    ]],
    ["시민 시설별 홈페이지와 공지", facilities.flatMap(f => [
      {title:f.name,url:f.homepage,checked_at:f.checkedAt},
      ...(f.noticeUrl && f.noticeUrl !== f.homepage ? [{title:f.name+" 공지",url:f.noticeUrl,checked_at:f.checkedAt}] : []),
    ])],
    ["생활쓰레기와 재활용", [
      {title:"문전 배출 시간 · 전국생활쓰레기배출정보표준데이터",url:wasteSources.standard,checked_at:wasteCheckedAt},
      {title:"음식물쓰레기 배출",url:wasteSources.food,checked_at:wasteCheckedAt},
      {title:"재활용품 분류",url:wasteSources.sorting,checked_at:wasteCheckedAt},
      {title:"쓰레기 배출장소 안내",url:wasteSources.placement,checked_at:wasteCheckedAt},
      {title:"대형폐기물 배출 안내",url:wasteSources.bulkyGuide,checked_at:wasteCheckedAt},
      {title:"오산시 배출 방법", url:wasteSources.disposal,checked_at:wasteCheckedAt},
      {title:"수거 권역과 업체", url:wasteSources.collectors,checked_at:wasteCheckedAt},
      {title:"봉투와 스티커 가격", url:wasteSources.fees,checked_at:wasteCheckedAt},
      {title:"품목별 분리배출", url:wasteSources.recycling,checked_at:wasteCheckedAt},
    ]],
    ["버스와 도로 상황", [
      {title:"경기버스정보 시내버스 첫차·막차·배차 간격",url:"https://www.gbis.go.kr/service/busInfo/metroBus.action?cmd=metroBusList&centerId=4137000000"},
      {title:"경기버스정보 마을버스 시간표",url:"https://www.gbis.go.kr/service/busInfo/townBus.action?cmd=townBus&centerId=4137000000"},
      {title:"경기도교통정보센터 도로 소통 기준",url:trafficSource},
      {title:"국토교통부 국가교통정보센터 CCTV 화상자료",url:cameras.itsUrl,checked_at:cameras.itsCheckedAt},
      {title:"경기도교통정보센터 CCTV 지점 목록",url:cameras.url,checked_at:cameras.checkedAt},
      {title:"모두의 CCTV 오산시 지점별 영상",url:"https://mylink.kr/cctv/region.php?sido=경기도&sigungu=오산시",checked_at:cameras.viewerCheckedAt},
    ]],
    ["학교·학원과 교육 자료", [
      {title:"교육부 나이스 · 학교기본정보",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17020190531110010104913&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 급식식단정보",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 학사일정",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 학급정보",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15320190408174919197546&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 학교계열정보",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN13920190311110530306647&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 학교학과정보",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14020190311111456561190&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 시간표 강의실",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14120190311112536362172&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 초등학교 시간표",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15020190408160341416743&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 중학교 시간표",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15120190408165334348844&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 고등학교 시간표",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18620200826103326268120&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 특수학교 시간표",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18520200826093359591792&infSeq=2",checked_at:"2027-01-01"},
      {title:"교육부 나이스 · 학원·교습소",url:"https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN19220231012134453534385&infSeq=2",checked_at:"2027-01-01"},
      {title:"경기데이터드림 · 학원 및 교습소 주소",url:"https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=POQF9EVK5RB8XOPTEH3D21077469&infSeq=1",checked_at:"2027-01-01"},
      {title:"경기데이터드림 · 체육도장 주소",url:"https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=M9L8CJ5197ZGJ7G86014712182&infSeq=1",checked_at:"2027-01-01"},
      {title:"경기데이터드림 · 지역화폐 가맹점 주소",url:"https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=3NPA52LBMO36CQEQ1GMY28894927&infSeq=1",checked_at:"2027-01-01"},
      {title:"오산시 · 공동주택 단지 대표점",url:"https://www.data.go.kr/data/3082160/fileData.do",checked_at:"2027-01-01"},
    ]],
    ["학교·행정복지센터 홈페이지", [
      ...civicLinks.map(place=>({title:place.name,url:place.url,checked_at:"2026-12-31"})),
      {title:"대원2동 하모니카 · 복된우리교회 주소와 건물동", url:"https://koreachurchmap.com/church/복된우리교회-오산시/", checked_at:"2026-12-31"},
      {title:"대원2동 노래교실 · 벧엘교회 건물 주소", url:"https://ion.or.kr/34907/content/location", checked_at:"2026-12-31"},
      {title:"청호로 63 건물 대표점 · 지역아동센터 표준자료",url:"https://www.data.go.kr/data/15129438/standard.do",checked_at:"2026-12-31"},
    ]],
    ["공공 대여와 지역화폐", [
      {title:"행정안전부 공유누리 · 물품과 측정기 이용 조건",url:"https://www.eshare.go.kr/OpenApi/Info/detail.do?svcNo=1",checked_at:"2027-01-01"},
      {title:"오산시 교육포털 · 도서관 공간 대관",url:"https://www.osanedu.go.kr/spc/spc0101/selectApplyList.do?srchwrd=도서관",checked_at:"2027-01-01"},
      {title:"경기데이터드림 · 지역화폐 가맹점 현황",url:"https://www.data.go.kr/data/15058640/openapi.do",checked_at:"2027-01-02"},
      {title:"오산시 · 오색전 사용처 찾기",url:"https://www.osan.go.kr/money/front/member/search.do",checked_at:"2027-01-02"},
    ]],
    ["생활정보와 안전", [
      {title:"종량제봉투 판매소 위치 · 상호와 건물번호 대조",url:stores.locationSource.url,checked_at:stores.locationSource.asOf},
      {title:"오산시 월별 차량 등록 통계",url:"https://www.osan.go.kr/stats/monthVehicle/list.do?mId=0102020000&CATEGORY=2026"},
      {title:"행정안전부 국민안전24 재난문자",url:"https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y"},
      {title:"행정안전부 국민안전24 안전지도",url:"https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2"},
      {title:"행정안전부 생활안전지도",url:"https://www.safemap.go.kr/main/smap.do?flag=2"},
      {title:"식품의약품안전처 식품안전나라",url:"https://www.foodsafetykorea.go.kr/main.do"},
      {title:"한국교통안전공단 검사 알림",url:"https://main.kotsa.or.kr/portal/contents.do?menuCode=04050200"},
    ]],
    ["오산시 생활정보", catalog.items.filter(i=>!['15139670','15128240','3082153','15033607'].includes(i.id)).map(i=>({title:i.name,url:i.url,checked_at:catalog.asOf}))],
    ["시청 공지와 공개 활동", [{title:"오산시청 공지사항",url:"https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000"}, ...civic.map(i=>({title:i.role+" · "+i.title,url:i.url}))]],
    ["생활 혜택", [
      {title:"행정안전부 정부24 공공서비스 정보 · 혜택 상세",url:"https://www.data.go.kr/data/15113968/openapi.do",checked_at:benefitsCheckedOn},
      {title:"경기민원24 · 산후조리비 신청과 출생연도 기준",url:"https://gg24.gg.go.kr/svcreqst/selectSvcReqst.do?sch_tab_code=10&svc_seq=803",checked_at:benefitsCheckedOn},
    ]],
    ["오산 일자리 · 채용 공고", [
      {title:"오산시청 채용 공고",url:cityHiring,checked_at:jobsCheckedAt},
      {title:"경기도일자리재단 잡아바 채용정보 · 공식 API·배포 자료",url:"https://www.data.go.kr/data/15119896/openapi.do",checked_at:jobabaDate},
      {title:"경기도 내 공공일자리 · 잡아바",url:"https://www.data.go.kr/data/15059343/openapi.do",checked_at:jobabaDate},
      ...verifiedJobs.flatMap(job=>[
        {title:job.employer+" · "+job.title+" ("+job.posted+")",url:job.url,checked_at:jobsCheckedAt},
        ...(job.apply?[{title:job.title+" 접수처",url:job.apply,checked_at:jobsCheckedAt}]:[]),
      ]),
    ]],
    ["공사 일정과 이용 제한", works.flatMap(work => [
      {title: work.name + " · " + work.source + " (" + work.asOf + ")", url:work.url,checked_at:worksCheckedAt},
      ...(work.extraSource ? [{title:work.name+" 사업 자료",url:work.extraSource,checked_at:worksCheckedAt}] : []),
      ...(work.point && work.kind==="도로" ? [positionSource(work.name+" 대표 지점","https://www.openstreetmap.org/?mlat="+work.point.lat+"&mlon="+work.point.lon,worksCheckedAt)] : []),
    ])],
    ["지도에서 찾을 수 있는 장소", sites.filter(s=>!isWorkSite(s)).flatMap(site => [
      { title: site.name + (site.model==="station" ? " · 유실물 문의" : site.daiso ? " · 위치·영업시간·편의시설" : "") + (site.referenceDate ? " · "+site.referenceDate+" 기준" : ""), url: site.url, checked_at: site.checkedAt },
      ...(site.hoursSource && site.hoursSource !== site.url ? [{title:site.name + " 운영시간", url:site.hoursSource, checked_at:site.checkedAt}] : []),
      ...(site.coordSource && site.coordSource !== site.url ? [
        positionSource(site.name, site.coordSource, site.coordDate),
      ] : []),
    ])],
    ["매장 영업과 등록 업종", [
      {title:"마켓다원 표준산업분류",url:"https://www.nicebizinfo.com/ep/EP0100M002GE.nice?kiscode=HG6367"},
      ...sites.flatMap(site => site.alternateHoursSource ? [{title:site.name+" 다른 영업시간 안내", url:site.alternateHoursSource,checked_at:site.checkedAt}] : []),
      {title:"롯데마트 오산점 정기휴점", url:"https://m.culture.lottemart.com/cu/gus/course/courseinfo/courseview.do?cls_cd=20260441011056"},
      {title:"마켓다원 업종과 사업 내용", url:"https://m.jobkorea.co.kr/company/44790419"},
    ]],
    ["음식점 영업시간", schedules.map(item => ({
      ...item, title: local.places.find(place => place.id === item.id)?.title ?? item.id,
    }))],
    ["지도 속 주요 시설과 문화유산", [
      {title:"오산종합운동장 시설 규격",url:"https://www.osuc.or.kr/cms/content/view/229"},
      {title:"물향기수목원 주소와 방문자센터",url:"https://forest.gg.go.kr/forest/10287",checked_at:"2026-12-31"},
      {title:"오산시보건소 건강증진센터 연락처",url:"https://www.data.go.kr/data/15021137/standard.do",reference_date:"2026-11-03",checked_at:"2026-12-31"},
      {title:"오산 궐리사 도로명과 지번 · 국가유산청 2017년 안내서 36쪽",url:"https://www.heritage.go.kr/hgsw/leaflet/2017hgsw.pdf#page=36",checked_at:"2026-12-31"},
      {title:"오산오색시장",url:"https://www.osan.go.kr/depart/contents.do?mId=0201020100"},
      {title:"독산성과 세마대지",url:"https://oscc.or.kr/heritage/1087"},
      {title:"오산 궐리사",url:"https://dh.aks.ac.kr/Edu/wiki/index.php/오산_궐리사"},
      {title:"금암리 지석묘군과 고인돌공원",url:"https://access.visitkorea.or.kr/ms/detail.do?cotId=7326c965-c984-480d-bb09-df3282c5cc0b"},
      {title:"오산소방서",url:"https://119.gg.go.kr/osan/prog/direction/dirct.do?menuId=os_006_007"},
      {title:"오산경찰서",url:"https://ggpolice.go.kr/os/index.do"},
      {title:"맑음터공원 캠핑장 예약·요금 · 오산시 공공누리 제1유형",url:"https://www.osan.go.kr/camping/contents.do?mId=0302000000"},
      {title:"맑음터공원 캠핑장 이용 수칙",url:"https://www.osan.go.kr/camping/contents.do?mId=0203000000"},
      {title:"남촌동 복합청사 이전 · 오산시의회",url:"https://www.osancouncil.go.kr/council/viewer/minutes/2745.do"},
    ]],
    ["오산오색시장 골목과 점포", [
      {title:"오산시 관광안내서 9~10쪽 · 골목 연결과 주요 시설",url:"https://www.ggtourmap.or.kr/fileUpload/OsanCityTouristmapEngWeb_1.pdf#page=9",checked_at:"2027-01-01"},
      {title:"한국관광공사 · 거리별 특색과 이용 안내",url:"https://korean.visitkorea.or.kr/detail/ms_detail.do?cotid=0a332f52-d458-46f1-9102-65775845c420",checked_at:"2027-01-01"},
      {title:"소상공인시장진흥공단 · 온누리상품권 가맹점 2026.10.31 기준",url:"https://www.data.go.kr/data/3060079/fileData.do",checked_at:"2027-01-01"},
      {title:"소상공인시장진흥공단 · 상가정보 2026.09.30 기준 건물 좌표 및 업종",url:"https://www.data.go.kr/data/15083033/fileData.do",checked_at:"2027-01-01"},
      {title:"경기도 · 점포 도로명과 품목 대조",url:"https://gnews.gg.go.kr/news/news_detail.do?newsType=N&number=202512190912448933C049&s_code=C049",checked_at:"2027-01-01"},
      {title:"음식점 인허가 정보 · 성호새싹길 31 점포 호수 대조",url:"https://db114.kr/place/food/view/F22_4000000_4000000-101-2025-00206",checked_at:"2027-01-01"},
      {title:"Geocoder-KR · 도로명주소 18곳 위치 보완",url:"https://github.com/gisman/geocoder-kr",checked_at:"2027-01-01"},
      {title:"오산도시공사 · 제1·2공영주차장 위치",url:"https://parking.osuc.or.kr/park/introduction",checked_at:"2027-01-01"},
      {title:"오산도시공사 · 공영주차장 요금",url:"https://parking.osuc.or.kr/park/fee",checked_at:"2027-01-01"},
      {title:"경기도 물정보시스템 · 오색뜰과 제2공영주차장 화장실 개방시간",url:"https://water.gg.go.kr/main/ctzn/restroom.do?pageIndex=787",checked_at:"2027-01-01"},
      {title:"오색시장 상인회 · 장날과 고객 편의시설",url:"https://pf.kakao.com/_xfqIxlG",checked_at:"2027-01-01"},
      {title:"경기버스정보 · 33번 오색시장 정류장 방향",url:"https://m.gbis.go.kr/routeBusLocation/241358001",checked_at:"2027-01-01"},
    ]],
    ["전철역 위치", [
      {title:"오산역", url:"https://k-raildex.com/stations/stn-osan/"},
      {title:"오산대역", url:"https://ko.wikipedia.org/wiki/오산대역"},
      {title:"세마역", url:"https://ko.wikipedia.org/wiki/세마역"},
    ]],
    ["기관과 공공데이터", local.sources.map(item => ({ ...item, title: item.name }))],
    ["동네 가게 위치와 생활 업종", [
      {title:"소상공인시장진흥공단 상가정보 · 2026년 9월 말",url:"https://www.data.go.kr/data/15083033/fileData.do"},
      {title:"오산시 공중위생업소 현황 · 2026년 12월 3일",url:"https://www.data.go.kr/data/15033607/fileData.do"},
      {title:"오산시 지정 착한가격업소 · 2026년 10월 13일",url:"https://www.data.go.kr/data/3082153/fileData.do"},
      {title:"오산시 실내놀이터 현황 · 쿠우쿠우 오산점 등", url:"https://www.data.go.kr/data/15128240/fileData.do", checked_at:"2026-12-31"},
      ...shopReferences,
      {title:"으뜸50안경 지점 전화와 주소",url:"https://www.top50glasses.com/map",checked_at:"2026-12-31"},
    ]],
    ["민원·위원회와 기업 지원", [
      {title:"오산시 민원사무편람",url:"https://www.osan.go.kr/portal/bbs/list.do?mId=0112010000&ptIdx=341"},
      {title:"오산시 위원회 회의록",url:"https://www.osan.go.kr/portal/bbs/list.do?mId=0201060000&ptIdx=169"},
      {title:"오산시 주민참여예산위원회 2025년 9월 19일 회의록 · 6~13쪽",url:"https://pb.lofin365.go.kr/cm/fileDownload.do/4000000c7204e7a-2aed-46e3-9e75-6e7dd1c2effd/5436"},
      {title:"기업마당 · 2027년 수출성장패키지 1차 공고",url:"https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128582"},
      {title:"오산시 사회적경제지원센터 · 상담과 서식",url:"https://www.osansesc.or.kr/page/guide.do"},
      {title:"오산상공회의소 기업 지원",url:"https://osancci.korcham.net/front/board/boardContentsListPage.do?boardId=10795&menuId=5224"},
      {title:"경기도 공공생리대 비치 위치와 문의처",url:"https://www.gg.go.kr/contents/contents.do?ciIdx=1358&menuId=3162"},
    ]],
    ["일정·공지와 모집", references(local.events)],
    ["주민자치센터 강좌별 시간표와 개청 계획", [
      ...local.events.flatMap(event=>event.community_term ? (timetables[event.id]?.rows ?? []).flatMap(row=>row.code ? [{
        title:event.dong+" · "+row.name, source:"오산시 교육포털 · "+event.community_term,
        url:coursePortal(row.code), checked_at:event.checked_at,
      }] : []) : []),
      {title:"신장2동 신청사 입주와 강좌 개강 준비", source:"오산시의회 행정사무감사 제2일차",
        url:"https://www.osancouncil.go.kr/council/viewer/minutes/4104.do",checked_at:"2026-12-31"},
      {title:"신장2동 문화강좌 운영 현황과 예산", source:"오산시의회 예산결산특별위원회 제4차 임시회의록",
        url:"https://www.osancouncil.go.kr/council/viewer/minutes/4119.do",checked_at:"2026-12-31"},
    ]],
    ["지원 사업과 생활 안내", references([...local.programs, ...local.waste])],
    ["동네 시설과 가게", references([...local.places, ...businesses])
      .filter(ref => !schedules.some(schedule => schedule.url === ref.url))],
    ["도로 공사와 개발 계획", references([...local.roads, ...local.changes])],
  ];
  const manifest = await readDataJson<{ generated_at_kst: string; city: string; files: Array<{ file: string; size_mb: number }> }>("manifest.json");

  return (
    <main className="page sources-page">
      <h1>출처와 라이선스</h1>
      <p className="lede">
        오산 트윈은 공공데이터를 활용한 독립 서비스입니다.<br/>기본 자료 생성일은 {formatDateTime(manifest.generated_at_kst)}입니다. 자료별 기준일과 제공처는 아래에서 확인하세요.
      </p>

      <nav className="source-navlinks" aria-label="출처와 설정">
        <a href="#topics">주제별 자료</a>
        <a href="#apartments">단지·시설 거리</a>
        <a href="#privacy">집 위치·통계 설정</a>
        <a href="#map-data">지도와 라이선스</a>
        <a href="/osan-portal-inventory.csv" download>시청 연관 메뉴 502건 ↓</a>
      </nav>
      <section className="card source-groups" id="topics">
        <h2>주제별 자료</h2>
        <p className="small">매일 오전 5시대에 일자리·학원·오색전·정부24 혜택을 점검합니다.
          오산 48개교의 학사일정도 당일에 확인한 학교를 제외하고 네 곳씩 조회합니다.
          유효한 목록은 그대로 쓰고, 공공데이터포털의 배포 정보가 바뀌면 검토 후 반영합니다.
          자료마다 기준일은 다를 수 있습니다.</p>
        {groups.map(([title, entries]) => (
          <details key={title}>
            <summary>{title} · {entries.length}건</summary>
            {title===serviceTopic && <div className="small">
              <p><Link href="/#services" prefetch={false}>생활시설 안내</Link>는 공공데이터포털에서 오산시 자료를 골라 정리했습니다.
                같은 위치의 제설함은 묶었습니다. 옐로카펫은 원자료의 학교명·도로명주소가 등록 지점과 어긋나 지번과 좌표로 안내합니다.
                도로명은 같은 지번에서 대조한 횡단보도 자료를 사용했습니다. 학교명은 반경 400m 내 초등학교와의 직선거리만 뜻합니다.</p>
              <p>여기 표시한 곳은 민방위 대피시설입니다. 지진 옥외대피장소는 국민안전24에서 따로 확인하세요. 대피할 때는 재난 안내와 현장 지시를 따르세요.
                지도 위치는 출입구와 다를 수 있습니다. 현재 개방 여부, 노면 결빙과 제설제 잔량은 이 자료로 판단할 수 없습니다.</p>
              <p>발급기는 설치 건물의 대표점으로 표시합니다. 발급기와 충전기의 공휴일 시간은 주말과 다를 수 있습니다. 시간이 비어 있으면 시설에 문의하세요.
                이동지원은 운행과 접수 시간이 다릅니다. 돌봄 신청과 차량별 검사 가능 여부는 기관에 확인하세요.</p>
            </div>}
            <ul>
              {entries.map((entry, index) => {
                const href = sourceHref(entry.url);
                const day = checkedDay(entry.checked_at);
                const basis = checkedDay(entry.reference_date);
                const note = [entry.source, basis && basis + " 자료 기준", day && day + " 확인"].filter(Boolean).join(" · ");
                return (
                  <li key={index}>
                    {href ? <a href={href} target="_blank" rel="noreferrer">{entry.title}</a> : entry.title}
                    {note && <span className="small muted">{note}</span>}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
      </section>
      <PrivacyChoices />
      <section>
        <h2>교통 CCTV</h2>
        <p>교통 CCTV를 열면 오산IC를 먼저 보여 드립니다. 지도나 목록에서 지점을 고르면 이전 영상은 멈추고 선택한 곳만 연결됩니다.</p>
        <p>국도 1호선과 고속도로 17곳은 <a href={cameras.itsUrl}>국토교통부 국가교통정보센터</a>에서 제공하는 영상을 먼저 재생합니다.
          오산IC와 운암교차로는 <a href="https://mylink.kr/cctv/region.php?sido=경기도&amp;sigungu=오산시">모두의 CCTV</a>를 통해 도시교통정보센터 영상에 연결됩니다.
          국토교통부 영상이 열리지 않으면 같은 지점의 공개 플레이어에 다시 연결합니다.</p>
        <p>지점명과 위치는 <a href={cameras.url}>경기도교통정보센터</a>와 각 제공처의 자료를 대조했습니다.
          경부고속도로 원동은 공개 플레이어에서 고현동으로 표기됩니다.
          세교지하차도 세 곳은 제공처별 방향 표기가 달라 영상에 나온 도로를 대조해 번호로 구분했습니다.</p>
        <p>화면에는 제공처의 광고가 포함될 수 있고, IP 주소와 선택한 지점이 제공처에 전달될 수 있습니다.
          오산 트윈은 집 좌표를 전달하거나 영상을 녹화·저장하지 않습니다.
          <a href="https://mylink.kr/cctv/terms.php">모두의 CCTV 이용약관</a></p>
      </section>
      <section id="facebook" className="card" style={{scrollMarginTop:84}}>
        <h2>인물별 SNS와 개인정보</h2>
        <p><Link href="/#civic" prefetch={false}>시정·의정</Link>에서 이름을 고르면 이 기기에서 해당 인물의 자료를 골라 보여줍니다.
          공개 블로그 글은 작성자가 배포한 RSS에 근거하며 따옴표 안의 짧은 문장은 직접 인용입니다.
          발언 요약과 발의안은 오산시의회 회의록과 의안에서 정리했습니다. 발의일과 시행일은 다릅니다.</p>
        <p>의원별 ‘공식 소개·활동사진’은 오산시의회가 올린 자료입니다. 개인 페이스북에 올린 게시물과 구분해 보세요.</p>
        <p>‘페이스북 글·사진’에서 ‘여기서 보기’를 선택할 때만 이 화면에서 <a href="https://developers.facebook.com/docs/plugins/page-plugin/">Meta의 페이지 플러그인</a>에 연결합니다.
          게시물이 표시되지 않는 계정은 ‘페이스북에서 열기’로 해당 계정에 직접 연결합니다.
          어느 쪽이든 해당 페이스북 페이지 주소와 IP 주소, 브라우저·기기 정보가 Meta에 전달될 수 있습니다.
          로그인 상태와 쿠키 설정에 따라 방문이 계정과 연결될 수 있습니다.</p>
        <p>오산 트윈은 페이스북에 집 위치를 전달하거나 게시물과 열람 이력을 저장하지 않습니다.
          원문 링크를 누르면 해당 외부 서비스로 이동합니다. 자세한 내용은 <a href="https://www.facebook.com/privacy/policy/">Meta 개인정보처리방침</a>과{" "}
          <a href="https://www.facebook.com/policies/cookies/">쿠키 정책</a>에서 확인하세요.</p>
      </section>
      <section id="youtube" className="card" style={{scrollMarginTop:84}}>
        <h2>영상 이용 및 개인정보 처리방침</h2>
        <p><Link href="/#videos" prefetch={false}>영상으로 보는 오산</Link>은 오산시·오산문화재단·오산시립미술관의 공개 영상과 YouTube API 서비스를 이용합니다.
          영상 이용 시 <a href="https://www.youtube.com/t/terms">YouTube 이용약관</a>이 적용됩니다.</p>
        <p>서버가 모든 이용자에게 같은 영상 목록을 제공합니다. 집 위치와 보고 있는 지도 범위, 개인별 시청 내역을 YouTube 조회에 사용하지 않습니다.
          오산 트윈은 Google 계정에 접근하거나 개인별 재생 기록을 저장하지 않습니다.</p>
        <p>원문으로 이동하거나 동의 후 이 화면에서 재생기를 열면 Google에 연결됩니다.
          Google은 IP 주소와 브라우저·기기 정보, 이용 내역 등을 처리하고 기기의 쿠키나 저장소를 사용할 수 있습니다.
          개인정보 보호 강화 모드에서도 광고가 표시될 수 있습니다. 재생기를 닫으면 이 페이지의 연결이 종료됩니다.
          자세한 내용은 <a href="https://policies.google.com/privacy?hl=ko">Google 개인정보처리방침</a>을 확인하세요.</p>
      </section>
      <section id="directions" className="card" style={{scrollMarginTop:84}}>
        <h2>외부 지도로 길찾기</h2>
        <p>시설 화면에서 지도를 고르면 해당 서비스에 목적지 이름과 좌표 또는 주소를 보냅니다.
          오산 트윈에 저장한 집 위치는 보내지 않습니다. 현재 위치 사용 여부는 선택한 지도에서 정할 수 있습니다.</p>
        <p>네이버 지도 앱, 카카오맵, Google 지도는 길찾기를 지원합니다. 네이버 지도 웹은 주소나 장소를 검색하고 Apple 지도는 목적지를 표시합니다.
          단지나 건물 대표 위치는 실제 출입구와 다를 수 있습니다.</p>
        <p>모바일에서 카카오내비를 눌렀을 때만 카카오의 실행 도구를 불러옵니다.
          이때 카카오에 접속 기기와 IP 주소, 사이트 주소 등 연결 정보가 전달될 수 있습니다.
          앱 설치 여부에 따라 설치 화면이 열릴 수 있습니다.</p>
      </section>
      <section id="jobs" className="card" style={{scrollMarginTop:84}}>
        <h2>오산 일자리와 근무지</h2>
        <p>경기도일자리재단의 <a href="https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=BF99Q5LCFU0G5XMU9B8L31468278&infSeq=1">채용정보</a>와
          {" "}<a href="https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=VAFPYPI2D6NZ5H6KKAI629495055&infSeq=1">공공일자리</a>에서 오산시 공고를 골라 직무와 조건을 요약했습니다.
          접수 기간이 명확한 공고만 담아 잡아바의 반경 검색 결과와 수가 다릅니다. 제휴사 공고는 잡아바에서 해당 회사나 직무로 좁힌 결과를 엽니다.</p>
        <p>근무지 지도는 건물과 단지의 대표 지점을 도로별로 묶었습니다. 행정동 경계는 아래 SGIS 자료를 가공했습니다.
          공고를 살펴보는 동안 집 위치와 선택한 조건을 잡아바에 보내지 않습니다. 지원 링크를 누를 때만 잡아바에 연결합니다.</p>
      </section>
      <section className="card" id="local-services">
        <h2>생활 혜택과 공공 대여, 오색전</h2>
        <p><Link href="/#benefits" prefetch={false}>생활 혜택</Link>은 정부24와 신청 기관 안내를 대조해 정리했습니다.
          구비서류는 정부24에서 함께 불러옵니다. 이용자의 지역 선택과 개별 제도 열람 내역은 정부24로 전송하지 않습니다.</p>
        <p><Link prefetch={false} href="/#rentals">공구·공간 대여</Link>는 공유누리와 도서관별 안내를 대조해 정리했습니다.
          대여소별 품목 수와 방 수는 등록 규모입니다. 남은 수량과 시간은 신청할 때 확인하세요.</p>
        <p><Link prefetch={false} href="/#osaek-pay">오색전 가맹점</Link>은 경기도 지역화폐 명부의 오산시 계속사업자 중 도로명주소가 있는 곳입니다.
          같은 주소의 같은 상호는 한 건으로 묶고, 상품권 전용·유흥 등 일부 업종은 제외합니다.
          가맹점 검색과 우리집에서의 거리 계산은 기기에서 처리합니다.</p>
        <p>지도는 건물 위치를 보여 줍니다. 단지 중심으로 안내할 때는 따로 표시하고, 위치를 특정하기 어려우면 주소만 제공합니다.
          날짜는 경기도 명부를 조회한 날입니다. 새 자료를 받지 못하면 최대 30일 전까지의 조회 결과를 표시합니다.</p>
        <p>기존 장소의 오색전 표시는 상호와 주소를 따로 대조한 결과입니다. 표시가 없어도 결제가 가능할 수 있습니다.
          온누리상품권은 가맹 기준이 다릅니다. 방문 전 해당 지점에 결제 가능 여부를 확인하세요.</p>
      </section>
      <DataLicenses />
      <section className="card" id="facility-districts" style={{scrollMarginTop:84}}>
        <h2>시설 위치와 동별 집계</h2>
        <p>동별 시설 수는 기초 명부의 등록 지점 수입니다. 같은 건물의 시설은 각각 세고 지도에서 겹치는 이름은 줄여 보여줍니다.
          운영 중인 시설을 찾을 때는 해당 장소의 영업시간을 확인하세요.</p>
        <ul>
          <li>도로명으로 위치를 정한 공장·중개업소·체육시설·실내놀이터·실내공기질 관리시설·착한가격업소는
            {" "}<a href="https://business.juso.go.kr/jst/jstAddressCuration">행정안전부 도로명주소</a> 2026년 11월 자료의 행정동과 대조했습니다.
            지도 경계와 다르면 주소 기준임을 따로 표시합니다.</li>
          <li>경기도 오산시가 <a href={typeOneTerms}>공공누리 제1유형</a>으로 개방한
            {" "}<a href={osanFactorySource}>기업체 현황(공장등록현황)</a>에서 위치를 대조한 사업장을 추려 행정동을 붙였습니다.
            명부는 2026년 6월 30일, 위치 대조에 쓴 <a href="https://www.data.go.kr/data/15057023/openapi.do">경기도 공장등록 현황</a>은 2025년 12월 31일 기준입니다.</li>
          <li>건강보험심사평가원이 <a href={typeOneTerms}>공공누리 제1유형</a>으로 개방한
            {" "}<a href={hiraFacilitySource}>전국 병의원 및 약국 현황</a>에서 오산시 병·의원 267곳과 약국 103곳을 추려
            시설 유형과 행정동을 붙였습니다. 2026년 9월 30일 기준이며 진료·영업시간은 별도로 갱신합니다. 국립중앙의료원의 주소와 좌표가 어긋난 15곳은 같은 시설의 심평원 좌표와 대조해 조정했습니다. 대단지 상가는 건물 대표점과 출입구가 다를 수 있습니다.</li>
          <li>시설 보관본의 <a href={archivedChargerSource}>전국전기차충전소표준데이터</a> 24곳은 2020년 9월 22일 기록으로
            현재 지도에서 제외했습니다. 한국환경공단은 현행 자료에 <a href={typeOneTerms}>공공누리 제1유형</a>과
            제3자 저작권 표시 조건을 안내합니다. 보관본은 당시 배포 조건을 확인한 뒤 이용하세요.</li>
          <li>우리집 주소 검색에 쓰는 <a href="#apartments">상가·승강기 건물 자료</a>도 위치 대조에 이용했습니다.
            주소 대표점은 실제 출입구와 떨어져 있을 수 있어요.</li>
          <li>지도에만 있는 유치원 표식은 어린이집과 중복될 수 있어 동별 집계에서 뺐습니다. 학교와 의료기관의 전용 지도 정보는 별도 명부로 갱신합니다.</li>
        </ul>
      </section>
      <section className="card source-groups" id="apartments" style={{scrollMarginTop:84}}>
        <h2>아파트 단지와 주변 거리</h2>
        <p><Link href="/apt" prefetch={false}>8개 동 단지 목록</Link>에서 단지를 선택하면 주변 다섯 시설까지의 직선거리를 볼 수 있어요.</p>
        <ul>
          <li><a href="https://www.data.go.kr/data/3082160/fileData.do">오산시 공동주택 현황</a> 2026년 6월 11일 기준 110곳입니다.
            주거동 주소·법정동·사용승인일은 <a href="https://www.data.go.kr/data/15044720/fileData.do">국토교통부 건축물대장 11월 표제부</a>를 우선합니다.
            행정동은 지도 경계에서 단지 대표점이 속한 동입니다.</li>
          <li>집을 찾을 때는 단지 대표점과 함께
            <a href="https://www.data.go.kr/data/15083033/fileData.do">소상공인시장진흥공단 상가정보</a>(2026년 9월 30일)와
            <a href="https://www.data.go.kr/data/15156424/fileData.do">한국승강기안전공단 승강기 설치 건물 좌표</a>(2025년 12월 12일)의
            오산시 건물 주소를 이용합니다. 같은 도로명주소는 한 번만 보여주고 아파트 단지 위치를 우선합니다.
            일부 주택과 새 주소가 빠져 있을 수 있습니다. 입구와 다른 경우 지도를 움직여 저장할 위치를 조정하세요.</li>
          <li>가수주공·청구·우남퍼스트빌·오산세교2 7단지는 <a href="https://www.data.go.kr/data/15083033/fileData.do">소상공인시장진흥공단 상가정보</a> 9월 30일 자료의 같은 주소를 대조했습니다.
            오산청학행복주택은 <a href="https://info.childcare.go.kr/info/pnis/search/preview/SummaryInfoSlPu.jsp?STCODE_POP=41370000358&amp;flag=YJ">시립청학행복어린이집이 있는 관리동</a>,
            하우스토리더센트럴은 <a href="https://life.ttpk.co.kr/ev/HM110296">지하주차장 충전소 위치</a>를 대표점으로 썼습니다. 정문과 다를 수 있습니다.</li>
          <li><a href="https://www.data.go.kr/data/15021148/standard.do">초·중·고 위치</a> 10월 1일 47곳,
            <a href="https://www.data.go.kr/data/15012890/standard.do"> 도시공원</a> 12월 15일 오산시 자료 110곳,
            <a href="https://www.data.go.kr/data/15067528/fileData.do"> 국토교통부 정류장</a> 11월 9일 공개본 484곳을 비교합니다.</li>
          <li><a href="https://www.data.go.kr/data/15013109/standard.do">시립도서관</a> 6월 4일 자료 7곳과
            <a href="https://www.osanlibrary.go.kr/intro/menu/10065/program/30041/smallLibraryMap.do"> 공립 작은도서관</a> 3곳을 포함합니다.
            <a href="https://www.osanlibrary.go.kr/cheonghak/index.do">청학도서관</a>은 청학로 80 남촌동 복합청사 위치로 바로잡았습니다.</li>
          <li>병·의원은 <a href="https://www.data.go.kr/data/15000736/openapi.do">국립중앙의료원 병·의원 자료</a> 12월 30일 수집분 264곳을 비교합니다.
            <a href="#facility-districts">지도의 시설 수</a>는 심평원이 9월 30일에 집계한 수입니다.</li>
          <li>실거래 조회명은 <a href="https://rt.molit.go.kr/pt/xls/xls.do">국토교통부 실거래가 공개시스템</a>의 법정동·도로명·건축 연도와 대조했습니다.
            동일한 주소에 여러 단지명이 쓰이면 구분해 안내합니다.</li>
        </ul>
        <p className="small muted">2026년 12월 31일 대조 · 거리는 단지와 시설 대표점 기준으로 계산합니다.</p>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>자료와 표시 방법</h2>
        <ul>
          <li>생활시설 아이콘과 앱 아이콘, 장소 공유 이미지에 쓰인 마을과 로고는 오산 트윈이 직접 만든 3D 모형으로 제작했습니다.</li>
          <li>역과 경기장, 문화유산 등 주요 시설 모형은 지도에서 쉽게 찾을 수 있도록 형태와 크기를 조정했습니다. 나무와 차량 장식은 실제 수량이나 위치를 나타내지 않습니다.</li>
          <li>건물 9,108개 중 2,047개를 건축물대장에 연결했습니다. 높이는 건축물대장 기재값 1,297개, Overture/OSM 기재값 854개, 추정값 6,957개입니다. Overture 기재값은 개별 측정 방법을 확인할 수 없습니다. 지도 모형의 창문과 옥상 장식은 실제 층수나 건축 도면을 나타내지 않습니다.</li>
          <li>건물 높이가 없을 때는 건축물대장 또는 Overture 층수에 3.2m를 곱하거나, 주변 28m 이내 상가·실거래 층수로 하한을 추정하거나, 용도별 기본 높이를 씁니다. 주변 층수는 다른 건물의 기록일 수 있습니다.</li>
          <li>현재 날씨, 시간별 예보, 오늘·내일 최저·최고 기온과 강수확률은 기상청 격자 값입니다. 기상청 값이 없으면 Open-Meteo 모델 값을 추정으로 표시합니다. 월별 기온·강수 기록은 Open-Meteo 모델 값입니다.</li>
          <li>집 화면의 초미세먼지·미세먼지는 CAMS 자료를 바탕으로 Open-Meteo에서 제공한 오산 지역 추정치입니다. 실측값은 에어코리아에서 확인할 수 있습니다.</li>
          <li>오산천 수위는 <a href="https://www.hrfco.go.kr/sumun/waterlevelList.do">한강홍수통제소 오산시(탑동대교)</a> 관측값입니다. 앱에서는 갱신 실패 시 또는 관측 후 20분부터 오래된 값으로 표시하고, 60분부터 수치를 숨깁니다. <a href="https://www.hrfco.go.kr/flood/fldfctCurrentList.do">홍수특보</a>는 별도로 확인하세요.</li>
          <li>시설 위치는 명부 기준일을 따릅니다. 버스 도착 예정 시각은 별도로 갱신합니다.
            {" "}<a href="https://www.data.go.kr/data/15012891/standard.do">어린이보호구역</a>은 2026년 8월 3일,
            {" "}<a href="https://www.data.go.kr/data/15012896/standard.do">주차장 표준자료</a>는 10월 13일 기준입니다.
            유치원과 철도역의 <a href="https://download.geofabrik.de/asia/south-korea.html">OpenStreetMap 위치</a>는 12월 31일 추출본으로 대조했습니다.</li>
          <li>시설 좌표에는 확인된 위치, 도로명 보간, 대략 위치가 있습니다. 대략 위치는 실제와 수백 m 차이가 날 수 있습니다.</li>
          <li>정류장은 같은 이름이어도 번호와 운행 방향별로 나눕니다. 종점이나 승차 노선을 연결할 수 없는 곳은 도착 예측을 표시하지 않습니다.</li>
          <li>지도를 확대한 곳에서는 오산시와 시장의 최근 14일 공개 블로그 글을 먼저 표시합니다. 장소는 글이나 영상에서 다룬 시설을 가리킵니다.</li>
          <li>영상 소식은 공식 채널의 공개 목록에서 장소를 특정할 수 있는 게시물을 최대 30일간 보여 줍니다. 일정과 연결한 전시 영상은 전시 종료일까지, 장소 소개와 기록 영상은 별도로 표시합니다. 영상의 게시일과 실제 방문 가능일은 다를 수 있습니다.</li>
          <li>아파트 가까운 시설 거리는 직선거리이며 보행 경로가 아닙니다.</li>
          <li>2024년 이전 대원동·신장동 인구 시계열은 분동 전 자료입니다.</li>
          <li>침수 참고 레이어는 지형과 수계로 만든 스크리닝이며 공식 홍수위험지도나 침수흔적도가 아닙니다. 제방, 관거, 펌프장, 공식 침수흔적은 반영하지 않습니다.</li>
          <li>세교3지구 공식 경계 폴리곤은 포함하지 않으며, 지도에 가상 경계를 그리지 않습니다. 인구·학생 수는 계획 세대와 세대당 인구로 계산한 추정입니다.</li>
          <li>교통 색선은 국가교통정보센터의 도로별 양방향 평균 속도를 경기도 소통 기준에 맞춰 표시합니다. 개별 차로나 방향에 따라 다를 수 있습니다. 색선과 속도는 관측 후 10분이 지나면 사라집니다. 돌발 정보는 최근 10분 안에 조회한 사고·통제 내역만 표시합니다. 조회 한도나 연결 상태에 따라 두 정보 중 하나만 보일 수 있습니다. 색선이 없는 도로의 정체 여부는 알 수 없습니다.</li>
          <li>고속도로 교통량은 구간명에 오산이 들어간 구간만 포함합니다.</li>
          <li>사고다발지역은 사고가 반복된 지점만 포함하며 오산시 전체 사고 위치가 아닙니다.</li>
          <li>복지 화면은 오산시 자체 지원사업을 먼저 보여 주고, 복지로에 등록된 중앙부처 사업은 전국 공통으로 구분합니다.</li>
          <li>동네 일정, 생활 정보, 생활 장소, 변화는 공개 페이지에서 확인한 항목입니다. 좌표가 없는 항목은 목록과 상세에만 표시합니다.</li>
          <li>가까운 생활시설의 화장실은 <a href="https://water.gg.go.kr/main/ctzn/restroom.do">경기도 물정보시스템</a>에서 개방시간을 대조한 4곳입니다.
            전기차 충전소는 <a href="https://ev.or.kr/nportal/monitor/evMap.do">한국환경공단 무공해차 통합누리집</a>에서 이용 제한과 위치를 확인한 7곳입니다.
            2026년 12월 31일 확인했으며 위치는 건물 대표점입니다. 무더위쉼터는 <a href="https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2&amp;title=무더위쉼터">국민안전24 안전지도</a>에서 확인하세요.</li>
          <li>다음 원자료는 2020년 기준이어서 기타 시설 지도와 동별 시설 수에서 제외했습니다. 교통 영상은 경기도교통정보센터와 국가교통정보센터의 별도 자료입니다. 최신 자료는 공공데이터포털에서 확인하세요.{" "}
            <a href="https://www.data.go.kr/data/15013094/standard.do">CCTV</a> ·{" "}
            <a href="https://www.data.go.kr/data/15012892/standard.do">공중화장실</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013199/standard.do">무더위쉼터</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013115/standard.do">전기차충전소</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013194/standard.do">보호수</a>
          </li>
          <li><a href="https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&amp;svcseq=84&amp;total=42&amp;limit=10">교육부 어린이집정보공개포털 기본정보</a>에서 2026년 11월 30일 기준 정상 운영으로 공시한 오산시 어린이집 186곳을 수록했습니다. 파라곤햇살어린이집과 다솜어린이집은 공시 좌표가 시 경계 밖이라 도로명주소가 일치하는 아파트 단지 대표 위치로 표시합니다.</li>
          <li>소식과 날씨가 바로 갱신되지 않으면 저장된 목록과 값을 보여 줍니다. 연결되지 않은 실시간 항목은 값을 만들지 않습니다.</li>
          <li>버스 위치는 경기도 버스정보에서 받은 정류장 순번을 좌표로 옮긴 값입니다. 노선 선은 정류장을 순서대로 이은 것이며 도로 경로가 아닙니다.</li>
          <li>서버는 국립중앙의료원의 약국·병의원 명부를 수집 후 12시간이 지나면 다음 조회나 아침 점검 때 갱신합니다. 열린 지도는 15분마다 서버 자료를 확인합니다. 영업·진료 여부는 요일과 공휴일 시간표에 따라 기기에서 한국 시각 기준으로 매분 계산합니다. 자료에 없는 휴게시간과 임시 휴무는 반영되지 않을 수 있습니다.</li>
          <li>도서관은 자료실 기준으로 주말과 공휴일, 관별 월요일 휴관을 반영합니다. 햇살마루는 어린이자료실 기준입니다. 임시 변경은 도서관 공지를 확인해 주세요.</li>
          <li>주차장 총면수와 운영 요금은 오산도시공사 주차포털 자료입니다. 삼미는 두 요금표의 단가가 달라 안내에서 제외했습니다. 은빛개울공원 두 곳은 공사 지도에 표시된 위치입니다.</li>
          <li>종량제봉투 판매소는 공사 목록에서 상호와 주소가 구체적으로 기재된 오산 지역 등록 내역을 골랐습니다. 전체 {stores.rows.length}건 중 상호와 주소가 일치하는 {stores.locationSource.matched}곳에만 거리와 길찾기를 붙였습니다. {stores.locationSource.asOf} 기준 상가 주소의 건물 대표점으로 실제 매장 입구와 다를 수 있습니다. 판매소 목록에는 과거 상호가 남아 있을 수 있습니다.</li>
        </ul>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>포함된 자료 파일</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>파일</th><th>크기</th></tr></thead>
            <tbody>
              {manifest.files.map((file) => (
                <tr key={file.file}><td>{file.file}</td><td>{file.size_mb} MB</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
