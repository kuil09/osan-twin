import schedules from "@/lib/live/restaurant-hours.json";
import civicLinks from "@/lib/map/civic-links.json";
import catalog from "@/lib/osan-catalog.json";
import parking from "@/lib/map/parking.json";
import stores from "@/lib/bag-stores.json";
import { librarySource } from "@/lib/map/libraries";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";
import civic from "@/lib/civic.json";
import { sites } from "@/lib/map/sites";
import { readDataJson } from "@/lib/data";
import { publicHref } from "@/lib/incoming";
import { loadNeighborhood, type LifeRecord } from "@/lib/local-data";

type Reference = { title: string; url?: string | null; source?: string; checked_at?: string };

function positionSource(name: string, source: string): Reference {
  const url = source.match(/https:\/\/\S+/)?.[0];
  const note = source.startsWith("data/facilities.") ? "같은 도로명주소에 있는 건물의 대표 위치"
    : source.startsWith("소상공인") ? "소상공인시장진흥공단 상가정보 · 2026-09-30 기준" : "";
  return { title: [name + " 위치", note].filter(Boolean).join(" · "), url, checked_at: "2026-12-31" };
}

function references(records: LifeRecord[]): Reference[] {
  return records.flatMap(item => [
    item,
    ...(item.extra_url ? [{ title: item.title + " 관련 기사", url: item.extra_url }] : []),
    ...item.positions.filter(position => position.url).map(position => ({
      title: [item.title, position.who, position.stance].filter(Boolean).join(" · "),
      url: position.url,
    })),
  ]);
}

export default async function SourcesPage() {
  const local = await loadNeighborhood();
  const groups: Array<[string, Reference[]]> = [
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
    ["학교와 행정복지센터", civicLinks.map(place=>({title:place.name,url:place.url,checked_at:"2026-12-31"}))],
    ["오산시 생활정보", catalog.items.filter(i=>i.id!=='15139670').map(i=>({title:i.name,url:i.url,checked_at:catalog.asOf}))],
    ["시청 공지와 공개 활동", [{title:"오산시청 공지사항",url:"https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000"}, ...civic.map(i=>({title:i.role+" · "+i.title,url:i.url}))]],
    ["지도에서 찾을 수 있는 장소", sites.flatMap(site => [
      { title: site.name + (site.referenceDate ? " · "+site.referenceDate+" 기준" : ""), url: site.url, checked_at: site.checkedAt ?? "2026-12-31" },
      ...(site.hoursSource ? [{title:site.name + " 운영시간", url:site.hoursSource, checked_at:site.checkedAt}] : []),
      ...(site.coordSource && site.coordSource !== site.url ? [
        positionSource(site.name, site.coordSource),
      ] : []),
    ])],
    ["매장 휴점 안내", [
      {title:"롯데마트 오산점 정기휴점", url:"https://m.culture.lottemart.com/cu/gus/course/courseinfo/courseview.do?cls_cd=20260441011056"},
      {title:"마켓다원 업종과 사업 내용", url:"https://m.jobkorea.co.kr/company/44790419"},
    ]],
    ["음식점 영업시간", schedules.map(item => ({
      ...item, title: local.places.find(place => place.id === item.id)?.title ?? item.id,
    }))],
    ["지도 속 주요 시설과 문화유산", [
      {title:"오산종합운동장 시설 규격",url:"https://www.osuc.or.kr/cms/content/view/229"},
      {title:"오산종합운동장 위치",url:"https://www.kkgin.com/find/gym/오산시종합운동장_ecfe1b04b0/"},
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
    ["전철역 위치", [
      {title:"오산역", url:"https://k-raildex.com/stations/stn-osan/"},
      {title:"오산대역", url:"https://ko.wikipedia.org/wiki/오산대역"},
      {title:"세마역", url:"https://ko.wikipedia.org/wiki/세마역"},
    ]],
    ["기관과 공공데이터", local.sources.map(item => ({ ...item, title: item.name }))],
    ["행사·공지와 모집", references(local.events)],
    ["지원 사업과 생활 안내", references([...local.programs, ...local.waste])],
    ["동네 시설과 가게", references([...local.places, ...local.businesses])],
    ["도로 공사와 개발 계획", references([...local.roads, ...local.changes])],
  ];
  const manifest = await readDataJson<{ generated_at_kst: string; city: string; files: Array<{ file: string; size_mb: number }> }>("manifest.json");

  return (
    <main className="page">
      <h1>출처와 라이선스</h1>
      <p className="lede">
        이 앱은 오산시청 공식 서비스가 아닙니다. 공개 자료로 만든 독립 프로젝트이며, 자료 묶음 생성 시각은 {manifest.generated_at_kst}입니다.
      </p>

      <section className="card source-groups">
        <h2>주제별 자료</h2>
        {groups.map(([title, entries]) => (
          <details key={title}>
            <summary>{title} · {entries.length}건</summary>
            <ul>
              {entries.map((entry, index) => {
                const href = publicHref(entry.url);
                const note = [entry.source, entry.checked_at && `${entry.checked_at.slice(0, 10)} 확인`].filter(Boolean).join(" · ");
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
      <section className="card">
        <h2>필수 출처 표시</h2>
        <ul>
          <li>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> — 수계, 토지이용, 일부 시설. ODbL.</li>
          <li>© <a href="https://overturemaps.org/">Overture Maps Foundation</a> — 건물, 도로, 장소. ODbL / CDLA-Permissive-2.0.</li>
          <li>국토교통부 건축HUB 건축물대장 — 공공누리 등 해당 자료의 이용 조건.</li>
          <li>© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA — Copernicus DEM GLO-30 지형.</li>
          <li>Weather & Air Quality data by <a href="https://open-meteo.com/">Open-Meteo.com</a> — CC BY 4.0.</li>
          <li>기상청 초단기실황·초단기예보·단기예보 — 공공누리 등 기상청 자료 이용 조건.</li>
          <li><a href="https://www.gbis.go.kr/">경기도 버스정보</a> · 버스 도착과 위치</li>
          <li><a href="https://www.its.go.kr/">국가교통정보센터</a> · 도로별 속도와 돌발 상황</li>
          <li><a href="https://www.e-gen.or.kr/">국립중앙의료원 응급의료포털</a> · 병의원과 약국 운영시간</li>
          <li>한강홍수통제소 오산시(탑동대교) 수위 — 공공누리 등 해당 자료의 이용 조건.</li>
          <li>공공데이터포털, 행정안전부, 국토교통부, 경기도 버스정보, 국립중앙의료원, 한국도로교통공단, 소상공인시장진흥공단, 건강보험심사평가원, 한국사회보장정보원 — 공공누리 제1유형 등 각 자료의 이용 조건.</li>
          <li>행정동 경계: vuski/admdongkor, 통계청 SGIS 기반, MIT.</li>
          <li>뉴스: Google News RSS의 제목과 링크만 표시하며 본문을 복제하지 않습니다.</li>
          <li>점토 재질과 조명: claymation, MIT License, Copyright (c) 2026 Narinthon Yangngam.</li>
        </ul>
        <pre className="license" style={{ whiteSpace: "pre-wrap" }}>{`MIT License

Copyright (c) 2026 Narinthon Yangngam

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`}</pre>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>자료와 표시 방법</h2>
        <ul>
          <li>역과 경기장, 문화유산 등 주요 시설 모형은 지도에서 쉽게 찾을 수 있도록 형태와 크기를 조정했습니다. 나무와 차량 장식은 실제 수량이나 위치를 나타내지 않습니다.</li>
          <li>지도의 건물은 공개 자료의 실제 윤곽, 위치, 높이를 올립니다. 높이는 실측, 건축물대장 높이, 건축물대장 층수 계산, 층수 산정, 층수 하한, 용도 기본값이 섞여 있으며, 실측과 건축물대장 높이가 아니면 추정으로 표시합니다.</li>
          <li>층수 하한은 같은 위치의 상가 층정보 또는 실거래 층 중 최댓값에 층고를 곱한 값이라, 실제 높이는 그 이상일 수 있습니다. 층수 산정은 Overture 층수에 3.2m를 곱합니다.</li>
          <li>현재 날씨, 시간별 예보, 오늘·내일 최저·최고 기온과 강수확률은 기상청 격자 값입니다. 기상청 값이 없으면 Open-Meteo 모델 값을 추정으로 표시합니다. 월별 기온·강수 기록은 Open-Meteo 모델 값입니다.</li>
          <li>대기질은 에어코리아 오산동 측정소 값입니다. 최근 시각의 측정값이 비어 있으면 직전 유효 시각을 보여 주고, 측정소 값이 없으면 Open-Meteo 모델 값을 추정으로 표시합니다.</li>
          <li>오산천 수위는 한강홍수통제소 오산시(탑동대교) 관측값입니다. 최근 수신이 실패하면 직전에 받은 값을 보여 줍니다.</li>
          <li>시설 좌표에는 확인된 위치, 도로명 보간, 대략 위치가 있습니다. 대략 위치는 실제와 수백 m 차이가 날 수 있습니다.</li>
          <li>아파트 가까운 시설 거리는 직선거리이며 보행 경로가 아닙니다.</li>
          <li>2024년 이전 대원동·신장동 인구 시계열은 분동 전 자료입니다.</li>
          <li>침수 참고 레이어는 지형과 수계로 만든 스크리닝이며 공식 홍수위험지도나 침수흔적도가 아닙니다. 제방, 관거, 펌프장, 공식 침수흔적은 반영하지 않습니다.</li>
          <li>세교3지구 공식 경계 폴리곤은 포함하지 않으며, 지도에 가상 경계를 그리지 않습니다. 인구·학생 수는 계획 세대와 세대당 인구로 계산한 추정입니다.</li>
          <li>교통 화면은 도로망, 주정차 단속, 고속도로 조사 교통량입니다. 실시간 구간 속도와 기종점 통행량은 포함하지 않습니다.</li>
          <li>고속도로 교통량은 구간명에 오산이 들어간 구간만 포함합니다.</li>
          <li>사고다발지역은 사고가 반복된 지점만 포함하며 오산시 전체 사고 위치가 아닙니다.</li>
          <li>복지 화면은 오산시 자체 지원사업을 먼저 보여 주고, 복지로에 등록된 중앙부처 사업은 전국 공통으로 구분합니다.</li>
          <li>동네 일정, 생활 정보, 생활 장소, 변화는 공개 페이지에서 확인한 항목입니다. 좌표가 없는 항목은 목록과 상세에만 표시합니다.</li>
          <li>지도에 수록한 다음 시설은 2020년 기준입니다. 최신 자료는 공공데이터포털에서 확인하세요.{" "}
            <a href="https://www.data.go.kr/data/15013094/standard.do">CCTV</a> ·{" "}
            <a href="https://www.data.go.kr/data/15012892/standard.do">공중화장실</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013199/standard.do">무더위쉼터</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013115/standard.do">전기차충전소</a> ·{" "}
            <a href="https://www.data.go.kr/data/15013194/standard.do">보호수</a>
          </li>
          <li><a href="https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&amp;svcseq=84&amp;total=42&amp;limit=10">어린이집정보공개포털 기본정보</a>에서 2026년 11월 30일 기준 정상 운영으로 공시한 오산시 어린이집 186곳을 수록했습니다. 파라곤햇살어린이집과 다솜어린이집은 공시 좌표가 시 경계 밖이라 도로명주소가 일치하는 아파트 단지 대표 위치로 표시합니다.</li>
          <li>소식과 날씨가 바로 갱신되지 않으면 저장된 목록과 값을 보여 줍니다. 연결되지 않은 실시간 항목은 값을 만들지 않습니다.</li>
          <li>버스 위치는 경기도 버스정보에서 받은 정류장 순번을 좌표로 옮긴 값입니다. 노선 선은 정류장을 순서대로 이은 것이며 도로 경로가 아닙니다.</li>
          <li>약국과 병의원 영업 여부는 국립중앙의료원 요일·공휴일 시간으로 한국 시간에 맞춰 계산합니다. 점심시간과 임시 휴무는 반영하지 않습니다.</li>
          <li>도서관은 자료실 기준으로 주말과 공휴일, 관별 월요일 휴관을 반영합니다. 햇살마루는 어린이자료실 기준입니다. 임시 변경은 도서관 공지를 확인해 주세요.</li>
          <li>주차장 총면수와 운영 요금은 오산도시공사 주차포털 자료입니다. 삼미는 두 요금표의 단가가 달라 안내에서 제외했습니다. 은빛개울공원 두 곳은 공사 지도에 표시된 위치입니다.</li>
          <li>종량제봉투 판매소는 공사 목록에서 상호와 주소가 구체적으로 기재된 오산 지역 등록 내역을 골랐습니다. 목록에는 과거 상호가 남아 있을 수 있습니다.</li>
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
