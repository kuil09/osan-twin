# 데이터와 API 찾아보기

이 파일은 [출처 등록부](source-catalog.json)와 실제 파일에서 생성한다. 변경 절차는 [인수인계 안내](architecture.md)에 있다. 수치와 날짜는 현재 체크아웃한 자료의 메타데이터다. 기관의 최신 게시 여부와 실제 운영 응답은 별도로 확인한다.

정보 묶음 33개 · 데이터 및 공개 자료 282개 · API 38개 · 파일 다운로드 허용 목록 18개

## 화면과 자료별 경로

화면에서 필요한 항목을 골라 상세 절차를 따라간다. 표의 ‘처리 이력’은 화면과 가공 코드, API 및 등록된 검사 파일의 경로와 내용에서 계산한 SHA-256 앞 16자리다. 이 값이 바뀌면 해당 묶음의 변환·캐시·표시 설명을 다시 검토한다.

| 묶음 | 제공자·근거 | 구성과 예외 | 상세 절차 | 처리 이력 |
|---|---|---|---|---|
| [건물·도로·철도·토지·물·지형](#basemap) | Overture, OSM, TomTom, 건축물대장, Copernicus DEM [1](https://docs.overturemaps.org/attribution/) [2](https://www.openstreetmap.org/copyright) [3](https://www.data.go.kr/data/15044720/fileData.do) [4](https://registry.opendata.aws/copernicus-dem/) | 도시 범위와 서쪽 확장분을 결합한다. 건물 높이의 추정 근거와 지형 단위를 유지하고 다운로드에 레이어별 귀속 문구를 붙인다. | [map-data.md](map-data.md) | `97b827208b0a09a9` |
| [행정동 경계와 동 통계](#boundary) | 행정동 경계 자료, 주민등록 지표, 앱의 동별 집계 [1](https://github.com/vuski/admdongkor) [2](https://jumin.mois.go.kr/) | 지도 경계와 통계 기준을 따로 본다. 법정동과 행정동을 혼합하지 않고 면 경계와 화면 색을 검증한다. | [map-data.md](map-data.md) | `a62ca508f6e7e96e` |
| [아파트·우리집 주소·근접 거리](#housing) | 오산시 공동주택, 건축물대장, 상가·승강기 자료 [1](https://www.data.go.kr/data/3082160/fileData.do) [2](https://www.data.go.kr/data/15044720/fileData.do) | 단지·도로명·건물번호로 결합한다. 공개 자료는 대표점과 실제 현관을 구분하고 실거래 원행과 내부 집계는 노출하지 않는다. | [map-data.md](map-data.md) | `9958ee31f69907b8` |
| [학교·어린이집·공원·문화·공공시설](#poi) | 공공데이터포털 전국 표준자료, 어린이집 공시, OSM, 시설별 홈페이지와 원문 [1](https://www.data.go.kr/) [2](https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&svcseq=84&total=42&limit=10) [3](https://www.osan.go.kr/) [4](https://www.data.go.kr/data/15012891/standard.do) [5](https://www.data.go.kr/data/15012896/standard.do) [6](https://www.data.go.kr/data/15051059/fileData.do) [7](https://download.geofabrik.de/asia/south-korea.html) [8](https://business.juso.go.kr/jst/jstAddressCuration) [9](https://www.data.go.kr/data/15057023/openapi.do) | 시설 ID·기준일·좌표 정밀도를 보존한다. 사이트별 공지와 연락처를 결합하고 같은 건물 중복 및 축척별 충돌을 검사한다. | [map-data.md](map-data.md) | `9a4fd582d47ef1cb` |
| [의료기관·약국·동물병원](#health) | 국립중앙의료원 병의원·약국 API와 건강보험심사평가원 시설 좌표, 동물병원별 인허가·기관 안내 [1](https://www.data.go.kr/data/15051059/fileData.do) [2](https://apis.data.go.kr/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire) [3](https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire) | 기관별 요일, 공휴일, 자정 경계와 예외를 반영한다. 시간 정보가 없으면 진료 여부를 단정하지 않는다. | [map-data.md](map-data.md) | `ed47dbe0176ffe17` |
| [동네 가게·마트·다이소·지점](#retail) | 소상공인시장진흥공단 상가정보, 인허가, 체인 공식 매장과 검토한 안내 [1](https://www.data.go.kr/data/15083033/fileData.do) [2](https://store.emart.com/branch/view.do?id=1070) [3](https://m.culture.lottemart.com/cu/gus/course/courseinfo/courseview.do?cls_cd=20260441011056) | 지점·건물·주소를 대조한다. 음식점은 데이터에 남기되 독립 지도 모형을 만들지 않는다. 휴무일이 있으면 평소 영업시간보다 먼저 적용한다. | [map-data.md](map-data.md) | `95c5de5776e2baf0` |
| [오색시장 내부 골목과 점포](#market) | 온누리 가맹점 CSV, 상가정보 ZIP, 시장 안내도 대조 [1](https://www.data.go.kr/data/3060079/fileData.do) [2](https://www.data.go.kr/data/15083033/fileData.do) | 주소와 건물로 묶고 골목을 연결한다. 안내도와 실제 점포 진입점을 구별한다. 가맹 여부로 영업 상태를 판단하지 않는다. | [map-data.md](map-data.md) | `15d2a28e3708e833` |
| [점토 아이콘과 지도 재질](#icons) | 프로젝트 그림, 생성·가공한 아이콘, Three.js와 claymation [1](https://github.com/fournarin/claymation) [2](https://github.com/mrdoob/three.js) | 에셋과 지도의 입체 모형을 구분한다. 출처와 라이선스는 각 파일 및 이력에서 확인한다. | [map-data.md](map-data.md) | `3e2c5ddd8121f3d4` |
| [정류장·경유 순서·도착·차량 위치](#bus) | 국토교통부 정류장·TAGO, 경기도 GBIS, 사업자 시간표 공지 [1](https://www.data.go.kr/data/15067528/fileData.do) [2](https://www.data.go.kr/data/15080346/openapi.do) [3](https://www.gbis.go.kr/gbis2014/schBus.action) | 정류장 ID·노선·다음 정류장을 대조한다. 길 건너 정류장과 회차 지점을 구분한다. 도착 예측과 정적 경유 노선, 표본은 독립적으로 다룬다. | [transport-data.md](transport-data.md) | `0c56cca3a7b16aef` |
| [오산역 전철·일반열차와 환승](#rail) | 버스트레인 및 한국철도도감 대조본, 코레일 공식 예매 [1](https://bustrain.kr/subway/74) [2](https://k-raildex.com/stations/stn-osan/?tt=train#timetable) [3](https://www.korail.com/) | 정적 시각표를 한국 운행일, 열차 구분, 방향과 공휴일에 맞춘다. 현장 지연이나 예약 가능 좌석으로 표시하지 않는다. | [transport-data.md](transport-data.md) | `3f6a6ff164970757` |
| [도로 소통·돌발 및 공사](#road) | ITS 국가교통정보센터, 경기 교통정보센터 기준, 시·기관 공사 공고 [1](https://www.its.go.kr/opendata/opendataList) [2](https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=6) | 도로명 단위 관측을 지도 구간과 연결한다. 10분을 넘긴 관측은 폐기한다. 관리 기관 공사 기간과 실시간 돌발은 구분한다. | [transport-data.md](transport-data.md) | `c2e51c0393b9b21d` |
| [공개 교통 CCTV](#cameras) | GITS와 ITS 공개 교통 카메라, 모두의 CCTV 공개 재생기 [1](https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3) [2](https://www.its.go.kr/opendata/opendataList?service=cctv) [3](https://mylink.kr/cctv/) | 허용한 카메라 ID로 재생 경로를 결정한다. 영상 주소는 유효기간이 있으며 일반 방범 CCTV나 녹화 영상과 구분한다. | [transport-data.md](transport-data.md) | `a4036a7e22bfd21a` |
| [날씨·대기·수위와 출처 상태](#weather) | 기상청, AirKorea, 한강홍수통제소, Open-Meteo [1](https://apihub.kma.go.kr/) [2](https://www.data.go.kr/data/15073861/openapi.do) [3](https://www.hrfco.go.kr/web/openapiPage/openApi.do) [4](https://open-meteo.com/) | 도시 격자·측정소·수위 관측소 단위로 읽는다. 실황과 모델 추정값을 분리한다. 조회 시각과 관측 시각을 구분하며 표본으로 현재값을 만들지 않는다. | [transport-data.md](transport-data.md) | `a40f4670cf701c0a` |
| [재난문자와 안전 안내](#safety) | 행정안전부 안전데이터 DSSP-IF-00247과 국민안전24 직접 조회 [1](https://www.safetydata.go.kr/disaster-data/view?dataSn=228) [2](https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y) | 승인과 전용 캐시 구성 전에는 공식 조회 링크를 안내한다. 조회 불능을 재난 없음으로 해석하지 않는다. | [transport-data.md](transport-data.md) | `765d3842d5a4bab5` |
| [행사·공지·접수·동네 변화](#calendar) | 오산시와 시설별 공식 문서, 게시물별 링크, 검토한 보관본, 나이스 학사일정 [1](https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000) [2](https://www.osan.go.kr/portal/saeol/gosi/list.do?mId=0302010000) | 접수·행사와 게시일을 구분하고 출처, 학교 코드, 날짜와 제목으로 중복을 제거한다. 자동으로 갱신되는 부분만 현재 자료로 다룬다. | [community-data.md](community-data.md) | `3df2798e45e4effe` |
| [시청 관련 서비스·주차·폐기물](#catalog) | 시청 연관 사이트와 담당 기관 안내, 오산시·도시공사 공식 파일과 판매소·주차장 [1](https://www.osan.go.kr/) [2](https://www.osuc.or.kr/brd/board/340/L/menu/214) [3](https://parking.osuc.or.kr/park/introduction) [4](https://www.data.go.kr/data/15097803/fileData.do) [5](https://www.data.go.kr/data/15025538/standard.do) [6](https://www.data.go.kr/data/15033599/fileData.do) [7](https://www.osuc.or.kr/brd/board/339/L/menu/211) | 주제별 공식 링크를 분류하고 주차장·판매소·수거 권역은 이름과 도로명으로 대조한다. 예약 가능 여부는 추정하지 않는다. | [community-data.md](community-data.md) | `2a253c08b688b259` |
| [행정복지센터 강좌·접수 일정](#centers) | 오산 교육포털, 행정복지센터별 공지와 강좌 원문 [1](https://www.osanedu.go.kr/) | 강좌 번호와 회차를 연결한다. 접수 기간과 실제 수업 일자를 별도로 검토한다. | [community-data.md](community-data.md) | `ce03e41e6a65d977` |
| [공공·민간 채용과 근무지](#jobs) | 경기도일자리재단 잡아바 두 정식 API, 배포 파일과 오산시 공고 원문 [1](https://www.data.go.kr/data/15119896/openapi.do) [2](https://www.data.go.kr/data/15059343/openapi.do) | 오산 단일 근무지·기간·기관 및 공고 ID로 걸러낸다. 완전한 공공 응답만 공공 저장본을 대체한다. 신청은 해당 공고 접수처에서 한다. | [community-data.md](community-data.md) | `72548f63a17263b9` |
| [생활 혜택·복지](#benefits) | 정부24 공공서비스 상세, 경기민원24 및 기관·복지로 공개 자료 [1](https://www.data.go.kr/data/15113968/openapi.do) [2](https://gg24.gg.go.kr/svcreqst/selectSvcReqst.do?sch_tab_code=10&svc_seq=803) [3](https://www.data.go.kr/data/15083323/fileData.do) | 검토 목록의 서비스 ID로 구비서류와 수정일을 보강한다. 복지로 전체 안내와 분리하고 소득이나 건강 상태를 수집하지 않는다. | [community-data.md](community-data.md) | `ec0722255773bea5` |
| [공공 대여·공간](#rentals) | 공유누리 자원 번호, 오산시 교육포털 공간별 안내 [1](https://www.eshare.go.kr/) [2](https://www.osanedu.go.kr/) | 자원과 운영 기관을 대조한 안내와 신청 링크를 제공한다. API 승인과 재고 확인은 별도로 다룬다. | [community-data.md](community-data.md) | `10557d83c18ad3d0` |
| [오색전 가맹점](#pay) | 경기도 지역화폐 가맹점 공식 API·파일 [1](https://www.data.go.kr/data/15058640/openapi.do) [2](https://www.osan.go.kr/money/front/member/search.do) | 오산시 가맹 목록의 휴폐업·중복과 주소·좌표를 확인해 동·업종별로 안내한다. 장소 상세는 상호·주소를 모두 대조한다. | [community-data.md](community-data.md) | `fd9afca647db31d9` |
| [시장·국회의원·시의회 기록과 주변 게시물](#council) | 의회 회의록과 의안, 공식 블로그·개별 공개 계정과 기관 피드 [1](https://www.osancouncil.go.kr/council/assembly/main.do) [2](https://www.osancouncil.go.kr/council/kr/member/name.do) [3](https://blog.naver.com/osan_si) [4](https://developers.facebook.com/docs/plugins/page-plugin/) | 발행 주체·게시일·활동일을 나누고 링크와 공개 피드를 구분한다. 페이스북은 개인별로 비로그인 표시 범위를 따로 점검한다. 지도에는 연결 근거가 있는 지점만 노출한다. | [community-data.md](community-data.md) | `2417019c6cd7ace4` |
| [기관 동영상](#video) | 공식 채널과 YouTube 공개 피드·지원 API [1](https://www.youtube.com/@osan_si) [2](https://developers.google.com/youtube/v3) | 영상 식별자와 게시 주체를 확인하고 장소 단위로 연결한다. 재생 동작과 목록 조회를 분리한다. | [community-data.md](community-data.md) | `c40911cd88e1ddb5` |
| [학교·급식·일정·시간표](#school) | 교육부 나이스 학교기본정보·급식·일정·학급·학과·계열·강의실과 학교급별 시간표, 학교 홈페이지 [1](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17020190531110010104913&infSeq=2) [2](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2) [3](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2) [4](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15320190408174919197546&infSeq=2) [5](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN13920190311110530306647&infSeq=2) [6](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14020190311111456561190&infSeq=2) [7](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN14120190311112536362172&infSeq=2) [8](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15020190408160341416743&infSeq=2) [9](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN15120190408165334348844&infSeq=2) [10](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18620200826103326268120&infSeq=2) [11](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN18520200826093359591792&infSeq=2) | J10과 학교 코드·명칭·주소·공식 도메인을 대조한다. 학년도는 3월에 바뀌며, 학교 선택과 별개로 학년·반은 기기에서만 고른다. 무자료와 오류를 구분한다. | [education-data.md](education-data.md) | `b588dd597f49f971` |
| [학원·교습소와 공개 교습비](#academies) | 교육부 나이스와 경기도 주소·좌표, 오산시 공동주택·기존 건물 주소록 [1](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN19220231012134453534385&infSeq=2) [2](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=POQF9EVK5RB8XOPTEH3D21077469&infSeq=1) [3](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=M9L8CJ5197ZGJ7G86014712182&infSeq=1) [4](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=3NPA52LBMO36CQEQ1GMY28894927&infSeq=1) [5](https://www.data.go.kr/data/3082160/fileData.do) | 관할과 실제 주소가 달라 경기도 전체를 오산시·화성시 조회와 대조한다. 금액이 공개된 과정과 대표 위치의 종류를 구분한다. 키와 휴대전화, 대표자 이름을 저장하지 않는다. | [education-data.md](education-data.md) | `c4f73abd4c52f1da` |
| [도시 통계와 가정 시나리오](#city) | 공개 지표와 앱 내 기준 자료, 파일별 작성 가정 [1](https://www.osan.go.kr/portal/contents.do?mId=0502010000) [2](https://jumin.mois.go.kr/) [3](https://www.data.go.kr/data/15062243/fileData.do) [4](https://www.data.go.kr/data/15125239/fileData.do) [5](https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=626159) [6](https://www.korea.kr/news/policyNewsView.do?newsId=148957377) | 도시 개황과 침수·교통·세교 시나리오를 분리한다. 모형 결과는 공식 예측에 쓰지 않는다. 원문 없는 수치와 실거래 자료의 공개 범위를 확인한다. | [architecture.md](architecture.md) | `54d96deb29791a35` |
| [한국 날짜·공휴일](#day) | 우주항공청 월력요항과 관공서 공휴일 규정 [1](https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?plcyBrfNo=431) [2](https://www.law.go.kr/lsInfoP.do?chrClsCd=010102&lsiSeq=285779&viewCls=lsRvsDocInfoR) | 서울 날짜로 오늘과 내일을 정한다. 공휴일과 별도 휴무, 교통 운행일을 구분한다. | [architecture.md](architecture.md) | `62eca1a01f8c6c2e` |
| [제보·게시와 검토](#community) | 내부 작성 및 검토 기록  | 운영 플래그와 권한 확인을 거친다. 보류된 자료와 내부 식별자를 공개 응답이나 문서에 복제하지 않는다. | [architecture.md](architecture.md) | `9e4bc24427e58513` |
| [동의와 이용 집계](#usage) | 앱의 제한된 이벤트와 사용자 선택  | 기본·확장 동의를 나눠 메뉴와 활용도 등 일별 합계만 저장한다. 방문자 ID·주소·시설명·검색어·URL은 통계에 넣지 않는다. | [architecture.md](architecture.md) | `3ac3ab72821efca6` |
| [배포·공개 범위·중계기·초기 자료](#system) | 저장소 내부 생성 기록·기술 구성  | manifest는 초기 패키지의 지정 파일만 검증한다. 파일 공개 허용 목록과 서버 전용 자료를 따로 검사한다. 중계기는 운영 서버를 인증한 뒤 캐시와 호출 예산을 확인한다. pilot과 cleanup은 초기 기획·감사 근거다. 운영 전용 일일 점검은 자료별로 기존 캐시를 사용하고 배포 정보 차이를 기록한다. 읽기 전용 운영 보고서에서만 확인한다. | [architecture.md](architecture.md) | `2742200df79963f9` |
| [생활시설과 도로 안전](#local-services) | 행정안전부와 오산시 파일·표준데이터 [1](https://www.data.go.kr/data/15076764/fileData.do) [2](https://www.data.go.kr/data/15044951/fileData.do) [3](https://www.data.go.kr/data/15034533/standard.do) [4](https://www.data.go.kr/data/15028207/standard.do) [5](https://www.data.go.kr/data/15129438/standard.do) [6](https://www.data.go.kr/data/15021107/standard.do) [7](https://www.data.go.kr/data/15067396/fileData.do) [8](https://www.data.go.kr/data/15114125/standard.do) [9](https://www.data.go.kr/data/15139216/standard.do) [10](https://www.data.go.kr/data/15028201/standard.do) [11](https://www.data.go.kr/data/15021148/standard.do) [12](https://www.osuc.or.kr/cms/content/view/222) [13](https://www.gov.kr/portal/onestopSvc/alltowncare) [14](https://www.car365.go.kr/ccpt/carlife/operate/carInspRsvtView.do?_menuId=M620301000) [15](https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=235) [16](https://www.ggc.go.kr/site/regional/communicate/view/17410) [17](https://www.osancouncil.go.kr/council/viewer/minutes/2745.do) [18](https://eminwon.osan.go.kr/emwp/emwpIndex.html) [19](https://findby.co.kr/details/18119-413703198045-st-69af9b53129ffcf5de6c193b) [20](https://findby.co.kr/details/18148-413703351514-st-69af9b5e129ffcf5de6c6134) | 오산 자료만 추려 시설별로 묶고 거리순이나 이름순으로 표시한다. 옐로카펫은 등록 좌표와 지번을 쓰고 인근 학교는 거리로 구분한다. 현장 개방·재고·실시간 결빙을 추측하지 않는다. | [local-services.md](local-services.md) | `7fee470ff9930db4` |
| [시설 공유와 링크 미리보기](#share) | 공개 시설 목록과 직접 제작한 이미지, node-qrcode, Gaegu Bold [1](https://github.com/soldair/node-qrcode) [2](https://fonts.google.com/specimen/Gaegu) [3](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share) | 등록된 시설만 공개 주소에서 연다. 시설별 이용 정보가 담긴 안내 이미지와 이름 QR을 기기에서 만든다. 이름 QR에만 자체 호스팅하는 글꼴을 쓰며, 길면 이름을 코드 아래에 적는다. 집·거리·검색 조건은 공유하지 않는다. | [sharing.md](sharing.md) | `acaecba57c349145` |
| [지도 앱과 길찾기](#directions) | 시설별 공개 좌표와 주소, 지도 서비스 공식 연동 문서 [1](https://guide.ncloud-docs.com/docs/application-maps-url-scheme-vpc) [2](https://apis.map.kakao.com/web/guide/) [3](https://developers.kakao.com/docs/ko/kakaonavi/js) [4](https://developers.google.com/maps/documentation/urls/get-started) [5](https://developer.apple.com/library/archive/featuredarticles/iPhoneURLScheme_Reference/MapLinks/MapLinks.html) | 목적지만 전달한다. 주소 검색과 단지·건물 대표 위치는 별도 표시한다. SDK는 카카오내비 선택 시에만 불러온다. | [sharing.md](sharing.md) | `74abec067c8f0b48` |

## API에서 역으로 찾기

인자·상태 코드·응답 헤더는 해당 구현에서 확인한다. 인증키와 실제 주소, 사용자 요청은 이 문서에 포함하지 않는다.

| 요청 | 처리 경로 | 묶음 |
|---|---|---|
| `GET` | [/api/academies](../src/app/api/academies/route.ts) | [학원·교습소와 공개 교습비](#academies) |
| `GET` | [/api/arrivals](../src/app/api/arrivals/route.ts) | [정류장·경유 순서·도착·차량 위치](#bus) |
| `GET` | [/api/benefits](../src/app/api/benefits/route.ts) | [생활 혜택·복지](#benefits) |
| `GET` | [/api/bus-route](../src/app/api/bus-route/route.ts) | [정류장·경유 순서·도착·차량 위치](#bus) |
| `GET` | [/api/bus-stops](../src/app/api/bus-stops/route.ts) | [정류장·경유 순서·도착·차량 위치](#bus) |
| `GET` | [/api/buses](../src/app/api/buses/route.ts) | [정류장·경유 순서·도착·차량 위치](#bus) |
| `GET` | [/api/calendar](../src/app/api/calendar/route.ts) | [행사·공지·접수·동네 변화](#calendar) |
| `GET` | [/api/cameras](../src/app/api/cameras/route.ts) | [공개 교통 CCTV](#cameras) |
| `GET` | [/api/civic-feed](../src/app/api/civic-feed/route.ts) | [시장·국회의원·시의회 기록과 주변 게시물](#council) |
| `GET` | [/api/data-refresh](../src/app/api/data-refresh/route.ts) | [배포·공개 범위·중계기·초기 자료](#system) |
| `GET` | [/api/data/\[file\]](../src/app/api/data/%5Bfile%5D/route.ts) | [건물·도로·철도·토지·물·지형](#basemap) |
| `GET` | [/api/events](../src/app/api/events/route.ts) | [행사·공지·접수·동네 변화](#calendar) |
| `GET` | [/api/feeds](../src/app/api/feeds/route.ts) | [날씨·대기·수위와 출처 상태](#weather) |
| `GET` | [/api/its](../src/app/api/its/route.ts) | [도로 소통·돌발 및 공사](#road) |
| `GET` | [/api/jobs](../src/app/api/jobs/route.ts) | [공공·민간 채용과 근무지](#jobs) |
| `GET` | [/api/life](../src/app/api/life/route.ts) | [행사·공지·접수·동네 변화](#calendar) |
| `GET` | [/api/live](../src/app/api/live/route.ts) | [날씨·대기·수위와 출처 상태](#weather) |
| `GET` | [/api/local-posts](../src/app/api/local-posts/route.ts) | [시장·국회의원·시의회 기록과 주변 게시물](#council) |
| `GET` | [/api/municipal-documents](../src/app/api/municipal-documents/route.ts) | [행사·공지·접수·동네 변화](#calendar) |
| `GET` | [/api/municipal](../src/app/api/municipal/route.ts) | [학교·어린이집·공원·문화·공공시설](#poi) |
| `GET · POST` | [/api/nearby](../src/app/api/nearby/route.ts) | [아파트·우리집 주소·근접 거리](#housing) |
| `GET · POST` | [/api/neighborhood](../src/app/api/neighborhood/route.ts) | [아파트·우리집 주소·근접 거리](#housing) |
| `GET` | [/api/osaek-pay](../src/app/api/osaek-pay/route.ts) | [오색전 가맹점](#pay) |
| `GET` | [/api/osan-catalog/\[category\]](../src/app/api/osan-catalog/%5Bcategory%5D/route.ts) | [시청 관련 서비스·주차·폐기물](#catalog) |
| `GET` | [/api/osan-catalog](../src/app/api/osan-catalog/route.ts) | [시청 관련 서비스·주차·폐기물](#catalog) |
| `GET` | [/api/osan-notices](../src/app/api/osan-notices/route.ts) | [행사·공지·접수·동네 변화](#calendar) |
| `GET` | [/api/place-videos/players](../src/app/api/place-videos/players/route.ts) | [기관 동영상](#video) |
| `GET` | [/api/place-videos](../src/app/api/place-videos/route.ts) | [기관 동영상](#video) |
| `GET` | [/api/places](../src/app/api/places/route.ts) | [의료기관·약국·동물병원](#health) |
| `GET · POST · PATCH` | [/api/posts](../src/app/api/posts/route.ts) | [제보·게시와 검토](#community) |
| `GET · POST` | [/api/reports](../src/app/api/reports/route.ts) | [제보·게시와 검토](#community) |
| `GET` | [/api/safety](../src/app/api/safety/route.ts) | [재난문자와 안전 안내](#safety) |
| `GET` | [/api/school-calendar](../src/app/api/school-calendar/route.ts) | [학교·급식·일정·시간표](#school) |
| `GET` | [/api/school-classes](../src/app/api/school-classes/route.ts) | [학교·급식·일정·시간표](#school) |
| `GET` | [/api/school-meals](../src/app/api/school-meals/route.ts) | [학교·급식·일정·시간표](#school) |
| `GET` | [/api/station-times](../src/app/api/station-times/route.ts) | [오산역 전철·일반열차와 환승](#rail) |
| `GET` | [/api/traffic](../src/app/api/traffic/route.ts) | [도로 소통·돌발 및 공사](#road) |
| `POST · GET` | [/api/usage](../src/app/api/usage/route.ts) | [동의와 이용 집계](#usage) |

## 입력과 검증

‘파일 API’는 `/api/data/[file]`의 이름 허용 여부다. 지도 전용 압축, 편집, 필드 제거 및 라이선스 고지가 적용될 수 있다. ‘내부’ 자료도 선별한 값은 화면이나 API에 포함될 수 있다. 지문은 저장 자료의 경로와 SHA-256에서 계산하며 원본 추출일이나 운영 배포 시각을 뜻하지 않는다.

<a id="basemap"></a>

### 건물·도로·철도·토지·물·지형

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/CityMap.tsx](../src/components/CityMap.tsx) · [src/components/CityMapLoader.tsx](../src/components/CityMapLoader.tsx) · [src/components/DataLicenses.tsx](../src/components/DataLicenses.tsx)
- 구현 [src/lib/data.ts](../src/lib/data.ts) · [src/lib/licenses.ts](../src/lib/licenses.ts) · [src/lib/map/map-data.ts](../src/lib/map/map-data.ts) · [src/lib/map/initial-files.ts](../src/lib/map/initial-files.ts) · [src/lib/map/build-tasks.ts](../src/lib/map/build-tasks.ts) · [src/lib/map/meshes.ts](../src/lib/map/meshes.ts) · [src/lib/map/project.ts](../src/lib/map/project.ts) · [scripts/reconcile-building-heights.py](../scripts/reconcile-building-heights.py) · [scripts/extend-west-roads.py](../scripts/extend-west-roads.py) · [scripts/extend-west-terrain.py](../scripts/extend-west-terrain.py) · [scripts/extract-sema.py](../scripts/extract-sema.py) · [src/lib/map/groves.ts](../src/lib/map/groves.ts) · [src/lib/map/camera.ts](../src/lib/map/camera.ts)
- 검증 [scripts/check-building-heights.test.mjs](../scripts/check-building-heights.test.mjs) · [scripts/check-motorways.test.mjs](../scripts/check-motorways.test.mjs) · [scripts/check-map-build.test.mjs](../scripts/check-map-build.test.mjs) · [scripts/check-licenses.test.mjs](../scripts/check-licenses.test.mjs) · [scripts/check-map-startup.test.mjs](../scripts/check-map-startup.test.mjs) · [scripts/check-map-cache.test.mjs](../scripts/check-map-cache.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/buildings.geojson](../data/buildings.geojson) | 파일 API | features 9108 | `dc23d43ae9d37351` |
| [data/roads.geojson](../data/roads.geojson) | 파일 API | features 4817 | `671b25afb2321125` |
| [data/landuse.geojson](../data/landuse.geojson) | 파일 API | features 429 | `a4716f41eb6e6578` |
| [data/water.geojson](../data/water.geojson) | 파일 API | features 42 | `8374888fcc9ac2f1` |
| [data/terrain.json](../data/terrain.json) | 파일 API | values_dm 46170 | `4e7f35fcbcf120de` |

<a id="boundary"></a>

### 행정동 경계와 동 통계

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/app/dong/page.tsx](../src/app/dong/page.tsx) · [src/app/dong/\[name\]/page.tsx](../src/app/dong/%5Bname%5D/page.tsx)
- 구현 [src/lib/map/district-floor.ts](../src/lib/map/district-floor.ts) · [src/lib/dong-pref.ts](../src/lib/dong-pref.ts) · [src/lib/map/neighborhood-points.ts](../src/lib/map/neighborhood-points.ts)
- 검증 [scripts/check-district-floor.test.mjs](../scripts/check-district-floor.test.mjs) · [scripts/check-public-stats.test.mjs](../scripts/check-public-stats.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/dong_stats.json](../data/dong_stats.json) | 파일 API | features 8 · generated_at 2026-12-30 | `c071cb47bcceeb3b` |
| [src/lib/map/district-boundaries.json](../src/lib/map/district-boundaries.json) | 내부 | features 8 | `fc7628760df2b74e` |
| [public/licenses/admdongkor.txt](../public/licenses/admdongkor.txt) | 정적 공개 | TXT · 2757 B | `dc0d8ee41c0972e5` |

<a id="housing"></a>

### 아파트·우리집 주소·근접 거리

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/HomeFinder.tsx](../src/components/HomeFinder.tsx) · [src/components/HomePins.tsx](../src/components/HomePins.tsx) · [src/components/HomeView.tsx](../src/components/HomeView.tsx) · [src/components/PinButton.tsx](../src/components/PinButton.tsx) · [src/app/apt/page.tsx](../src/app/apt/page.tsx) · [src/app/apt/\[name\]/page.tsx](../src/app/apt/%5Bname%5D/page.tsx)
- 구현 [src/lib/home-search.ts](../src/lib/home-search.ts) · [src/lib/home-candidate.ts](../src/lib/home-candidate.ts) · [src/lib/home-range.ts](../src/lib/home-range.ts) · [src/lib/nearby.ts](../src/lib/nearby.ts) · [src/lib/home-pins.ts](../src/lib/home-pins.ts) · [scripts/build-home-addresses.py](../scripts/build-home-addresses.py) · [src/lib/live/poll-nearby.ts](../src/lib/live/poll-nearby.ts)
- 검증 [scripts/check-home-search.test.mjs](../scripts/check-home-search.test.mjs) · [scripts/check-home-candidate.test.mjs](../scripts/check-home-candidate.test.mjs) · [scripts/check-home-pins.test.mjs](../scripts/check-home-pins.test.mjs) · [scripts/check-apt-trades.test.mjs](../scripts/check-apt-trades.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/apt_profiles.json](../data/apt_profiles.json) | 파일 API | complexes 110 · generated_at 2026-12-31 | `83f4ea749575e3ae` |
| [src/lib/apt-review.json](../src/lib/apt-review.json) | 내부 | rows 110 · checkedAt 2026-12-31 | `b45420d749ac6d07` |
| [src/lib/home-addresses.json](../src/lib/home-addresses.json) | 내부 | rows 4808 · liftsAsOf 2025-12-12 · shopsAsOf 2026-09-30 | `1a27ef330d650bf0` |

<a id="poi"></a>

### 학교·어린이집·공원·문화·공공시설

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/CivicPlacePanel.tsx](../src/components/CivicPlacePanel.tsx) · [src/components/PlaceDetails.tsx](../src/components/PlaceDetails.tsx) · [src/components/FacilityDetails.tsx](../src/components/FacilityDetails.tsx) · [src/components/FamilyVisit.tsx](../src/components/FamilyVisit.tsx) · [src/components/Camping.tsx](../src/components/Camping.tsx) · [src/components/CityHallGuide.tsx](../src/components/CityHallGuide.tsx)
- 구현 [src/lib/map/municipal.ts](../src/lib/map/municipal.ts) · [src/lib/map/municipal-sites.ts](../src/lib/map/municipal-sites.ts) · [src/lib/map/parks.ts](../src/lib/map/parks.ts) · [src/lib/map/sites.ts](../src/lib/map/sites.ts) · [src/lib/map/civic-places.ts](../src/lib/map/civic-places.ts) · [src/lib/map/landmarks.ts](../src/lib/map/landmarks.ts) · [src/lib/map/venue-news.ts](../src/lib/map/venue-news.ts) · [src/lib/map/facility-layout.ts](../src/lib/map/facility-layout.ts) · [src/lib/map/host-buildings.ts](../src/lib/map/host-buildings.ts) · [src/lib/map/libraries.ts](../src/lib/map/libraries.ts) · [src/lib/map/camping.ts](../src/lib/map/camping.ts) · [src/lib/map/heritage.ts](../src/lib/map/heritage.ts) · [src/lib/map/service-facilities.ts](../src/lib/map/service-facilities.ts) · [src/lib/map/city-markers.ts](../src/lib/map/city-markers.ts) · [src/lib/map/legacy-layers.ts](../src/lib/map/legacy-layers.ts) · [src/lib/map/site-directory.ts](../src/lib/map/site-directory.ts) · [src/lib/map/park-model.ts](../src/lib/map/park-model.ts) · [src/lib/map/stadium.ts](../src/lib/map/stadium.ts) · [scripts/facility-provenance.mjs](../scripts/facility-provenance.mjs) · [scripts/read-facility-files.py](../scripts/read-facility-files.py) · [src/lib/map/facility-assignments.ts](../src/lib/map/facility-assignments.ts) · [scripts/build-facility-districts.py](../scripts/build-facility-districts.py)
- 검증 [scripts/check-facilities.mjs](../scripts/check-facilities.mjs) · [scripts/check-facility-details.test.mjs](../scripts/check-facility-details.test.mjs) · [scripts/check-parks.test.mjs](../scripts/check-parks.test.mjs) · [scripts/check-landmarks.test.mjs](../scripts/check-landmarks.test.mjs) · [scripts/check-facility-layout.test.mjs](../scripts/check-facility-layout.test.mjs) · [scripts/check-municipal-offices.test.mjs](../scripts/check-municipal-offices.test.mjs) · [scripts/check-city-markers.test.mjs](../scripts/check-city-markers.test.mjs) · [scripts/check-facility-provenance.test.mjs](../scripts/check-facility-provenance.test.mjs) · [scripts/check-facility-districts.mjs](../scripts/check-facility-districts.mjs) · [scripts/check-facility-districts.test.mjs](../scripts/check-facility-districts.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/facilities.geojson](../data/facilities.geojson) | 파일 API | features 2983 | `c586a2b4399bffb2` |
| [data/places.json](../data/places.json) | 내부 | items 26 · generated_at 2026-12-31 | `d292c4d5ce92e596` |
| [src/lib/map/civic-links.json](../src/lib/map/civic-links.json) | 내부 | 배열 58 | `cc096fd29e809d11` |
| [src/lib/map/municipal-culture.json](../src/lib/map/municipal-culture.json) | 내부 | 배열 13 | `ace817a6f4f5d55c` |
| [src/lib/map/municipal-libraries.json](../src/lib/map/municipal-libraries.json) | 내부 | 배열 10 | `30a7b053963df36a` |
| [src/lib/map/municipal-offices.json](../src/lib/map/municipal-offices.json) | 내부 | 배열 10 | `2225ddac998948d0` |
| [src/lib/map/municipal-welfare.json](../src/lib/map/municipal-welfare.json) | 내부 | 배열 15 | `7f74edde3490e628` |
| [src/lib/map/facility-review.json](../src/lib/map/facility-review.json) | 내부 | 최상위 키 7 · checkedOn 2027-01-01 | `b88c54cf920897cd` |

<a id="health"></a>

### 의료기관·약국·동물병원

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/HealthList.tsx](../src/components/HealthList.tsx) · [src/components/OpeningHours.tsx](../src/components/OpeningHours.tsx)
- 구현 [src/lib/live/schedule-clock.ts](../src/lib/live/schedule-clock.ts) · [src/lib/live/places.ts](../src/lib/live/places.ts) · [src/lib/live/medical-snapshot.ts](../src/lib/live/medical-snapshot.ts) · [src/lib/live/medical-location.ts](../src/lib/live/medical-location.ts) · [src/lib/live/hours.ts](../src/lib/live/hours.ts) · [src/lib/home-health.ts](../src/lib/home-health.ts) · [src/lib/map/services.ts](../src/lib/map/services.ts) · [src/lib/map/site-status.ts](../src/lib/map/site-status.ts) · [relay/src/public-readings.ts](../relay/src/public-readings.ts)
- 검증 [scripts/check-live-detail.mjs](../scripts/check-live-detail.mjs) · [scripts/check-medical-snapshot.test.mjs](../scripts/check-medical-snapshot.test.mjs) · [scripts/check-home-health.test.mjs](../scripts/check-home-health.test.mjs) · [scripts/check-traffic-cost.test.mjs](../scripts/check-traffic-cost.test.mjs) · [scripts/check-request-budget.test.mjs](../scripts/check-request-budget.test.mjs) · [relay/check-private-relay.test.mjs](../relay/check-private-relay.test.mjs) · [relay/test-auth.mjs](../relay/test-auth.mjs) · [scripts/check-service-day.test.mjs](../scripts/check-service-day.test.mjs) · [scripts/check-family-visit.test.mjs](../scripts/check-family-visit.test.mjs) · [relay/check-public-readings.test.mjs](../relay/check-public-readings.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/clinics.json](../data/clinics.json) | 내부 | items 264 · collected_at 2026-12-30 | `c146d08b4369cf90` |
| [data/pharmacies.json](../data/pharmacies.json) | 내부 | items 100 · collected_at 2026-12-30 | `2c9a7ccbadcb9f3e` |
| [src/lib/map/vets.json](../src/lib/map/vets.json) | 내부 | 배열 19 | `e255062f0c83061e` |

<a id="retail"></a>

### 동네 가게·마트·다이소·지점

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/Daiso.tsx](../src/components/Daiso.tsx) · [src/components/PlaceDetails.tsx](../src/components/PlaceDetails.tsx)
- 구현 [src/lib/nearby-shops.ts](../src/lib/nearby-shops.ts) · [src/lib/map/daiso.ts](../src/lib/map/daiso.ts) · [src/lib/place-format.ts](../src/lib/place-format.ts) · [src/lib/map/store-cutaway.ts](../src/lib/map/store-cutaway.ts) · [scripts/build-nearby-shops.py](../scripts/build-nearby-shops.py) · [src/lib/map/daiso-model.ts](../src/lib/map/daiso-model.ts) · [src/lib/map/mart-model.ts](../src/lib/map/mart-model.ts)
- 검증 [scripts/check-nearby-shops.test.mjs](../scripts/check-nearby-shops.test.mjs) · [scripts/check-exposure.test.mjs](../scripts/check-exposure.test.mjs) · [scripts/check-home-map.mjs](../scripts/check-home-map.mjs) · [scripts/check-map-silhouettes.test.mjs](../scripts/check-map-silhouettes.test.mjs) · [scripts/check-landmarks.test.mjs](../scripts/check-landmarks.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/stores.json](../data/stores.json) | 파일 API | rows 11316 · generated_at_kst 2026-12-30 | `48b797b58c480be0` |
| [src/lib/nearby-shops.json](../src/lib/nearby-shops.json) | 내부 | 배열 246 | `cf204ff55dcc509f` |
| [src/lib/live/restaurant-hours.json](../src/lib/live/restaurant-hours.json) | 내부 | 배열 10 | `d5c77ca53624c6f8` |
| [src/lib/map/branches.json](../src/lib/map/branches.json) | 내부 | 배열 5 | `915ba3d0d3d74eaa` |
| [src/lib/map/daiso.json](../src/lib/map/daiso.json) | 내부 | stores 6 · checkedAt 2027-01-01 | `00959eef0594dc45` |
| [src/lib/map/local-groceries.json](../src/lib/map/local-groceries.json) | 내부 | 배열 21 | `80b0db5a368e0be4` |
| [src/lib/map/marts.json](../src/lib/map/marts.json) | 내부 | 배열 6 | `9155b0a1f70a2ddf` |

<a id="market"></a>

### 오색시장 내부 골목과 점포

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/app/market/osaek/MarketGuide.tsx](../src/app/market/osaek/MarketGuide.tsx) · [src/app/market/osaek/MarketDrawing.tsx](../src/app/market/osaek/MarketDrawing.tsx) · [src/app/market/osaek/MarketMap.tsx](../src/app/market/osaek/MarketMap.tsx) · [src/app/market/osaek/page.tsx](../src/app/market/osaek/page.tsx) · [src/app/market/osaek/guide.ts](../src/app/market/osaek/guide.ts) · [src/app/market/osaek/useMapCamera.ts](../src/app/market/osaek/useMapCamera.ts) · [src/app/market/osaek/useMarketView.ts](../src/app/market/osaek/useMarketView.ts)
- 구현 [src/lib/map/osaek.ts](../src/lib/map/osaek.ts) · [scripts/build-osaek-directory.py](../scripts/build-osaek-directory.py) · [scripts/build-osaek-model.mjs](../scripts/build-osaek-model.mjs) · [scripts/render-osaek-clay.py](../scripts/render-osaek-clay.py)
- 검증 [scripts/check-osaek-directory.test.mjs](../scripts/check-osaek-directory.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/map/osaek-layout.json](../src/lib/map/osaek-layout.json) | 내부 | 최상위 키 5 | `f3822594ca8538a8` |
| [src/lib/map/osaek-shops.json](../src/lib/map/osaek-shops.json) | 내부 | buildings 127 · asOf 2026-10-31 · coordinatesAsOf 2026-09-30 | `7a5b51b515db5a7b` |
| [src/app/market/osaek/clay/guide.webp](../src/app/market/osaek/clay/guide.webp) | 화면 에셋 | WEBP · 239980 B | `238844e9a5c76bd1` |
| [src/app/market/osaek/clay/detail.webp](../src/app/market/osaek/clay/detail.webp) | 화면 에셋 | WEBP · 614636 B | `3afd5034afc2d9b9` |

<a id="icons"></a>

### 점토 아이콘과 지도 재질

- 원자료 및 처리 근거는 [map-data.md](map-data.md)에서 확인한다.
- 화면 [src/components/ClayBits.tsx](../src/components/ClayBits.tsx) · [src/components/AppShell.tsx](../src/components/AppShell.tsx) · [src/components/brand.css](../src/components/brand.css)
- 구현 [src/lib/clay-icons.ts](../src/lib/clay-icons.ts) · [src/lib/map/miniatures.ts](../src/lib/map/miniatures.ts) · [src/lib/map/civic-models.ts](../src/lib/map/civic-models.ts) · [src/lib/map/public-models.ts](../src/lib/map/public-models.ts) · [src/lib/map/tilt-shift.ts](../src/lib/map/tilt-shift.ts) · [scripts/render-station-icons.mjs](../scripts/render-station-icons.mjs) · [scripts/render-brand.mjs](../scripts/render-brand.mjs) · [scripts/service-icons.mjs](../scripts/service-icons.mjs)
- 검증 [scripts/check-map-silhouettes.test.mjs](../scripts/check-map-silhouettes.test.mjs) · [scripts/check-theme.test.mjs](../scripts/check-theme.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [public/clay/*](../public/clay) | 정적 공개 | 파일 41 | `54bb942017edb777` |
| [public/home/*](../public/home) | 정적 공개 | 파일 14 | `d76617ec10ebca61` |
| [public/licenses/claymation.txt](../public/licenses/claymation.txt) | 정적 공개 | TXT · 1075 B | `3c614c3bf42a9bab` |
| [public/licenses/three.txt](../public/licenses/three.txt) | 정적 공개 | TXT · 1081 B | `2525df1e12530994` |
| [src/app/favicon.ico](../src/app/favicon.ico) | 화면 에셋 | ICO · 14253 B | `b0575fa848893fe8` |

<a id="bus"></a>

### 정류장·경유 순서·도착·차량 위치

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/BusStops.tsx](../src/components/BusStops.tsx) · [src/components/BusPanel.tsx](../src/components/BusPanel.tsx) · [src/components/DailyBrief.tsx](../src/components/DailyBrief.tsx) · [src/components/MobilityGuide.tsx](../src/components/MobilityGuide.tsx)
- 구현 [src/lib/boarding-stops.ts](../src/lib/boarding-stops.ts) · [src/lib/osan-stops.ts](../src/lib/osan-stops.ts) · [src/lib/live/arrivals.ts](../src/lib/live/arrivals.ts) · [src/lib/live/buses.ts](../src/lib/live/buses.ts) · [src/lib/live/bus-positions.ts](../src/lib/live/bus-positions.ts) · [src/lib/live/bus-schedule.ts](../src/lib/live/bus-schedule.ts) · [src/lib/stop-directory.ts](../src/lib/stop-directory.ts) · [relay/src/gbis.ts](../relay/src/gbis.ts) · [relay/src/tago.ts](../relay/src/tago.ts) · [relay/src/tago-routes.ts](../relay/src/tago-routes.ts) · [relay/src/allowlist.ts](../relay/src/allowlist.ts) · [scripts/build-bus-stop-index.mjs](../scripts/build-bus-stop-index.mjs) · [relay/generate-allowlist.py](../relay/generate-allowlist.py) · [src/lib/map/bus-ground.ts](../src/lib/map/bus-ground.ts) · [src/lib/map/stop-view.ts](../src/lib/map/stop-view.ts) · [src/lib/live/use-arrivals.ts](../src/lib/live/use-arrivals.ts)
- 검증 [scripts/check-bus-arrivals.test.mjs](../scripts/check-bus-arrivals.test.mjs) · [scripts/check-bus-platforms.test.mjs](../scripts/check-bus-platforms.test.mjs) · [scripts/check-bus-stops.test.mjs](../scripts/check-bus-stops.test.mjs) · [scripts/check-bus-journey.test.mjs](../scripts/check-bus-journey.test.mjs) · [scripts/check-bus-positions.test.mjs](../scripts/check-bus-positions.test.mjs) · [scripts/check-village-bus.test.mjs](../scripts/check-village-bus.test.mjs) · [relay/check-tago.test.mjs](../relay/check-tago.test.mjs) · [relay/check-gbis.test.mjs](../relay/check-gbis.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/bus_routes.json](../data/bus_routes.json) | 파일 API | routes 137 · collected_at 2026-12-31 | `7b75739dd5f9f171` |
| [data/bus_shapes/*.json](../data/bus_shapes) | 내부 | 파일 137 | `c990bfe1d647efb7` |
| [data/bus_stop_lookup.json](../data/bus_stop_lookup.json) | 내부 | stops 46117 | `4875617ebdb06895` |
| [data/live_bus_sample.json](../data/live_bus_sample.json) | 내부 | buses 372 · collected_at 2026-12-30 · started_at 2026-12-30 | `33d87edd8782e554` |
| [data/osan_relay_stops.json](../data/osan_relay_stops.json) | 내부 | stops 469 · collected_at 2026-12-31 | `c5009d8aedfec010` |
| [src/lib/live/boarding-index.json](../src/lib/live/boarding-index.json) | 내부 | index 430 · collected_at 2026-12-31 · station_no_release 2026-11-09 | `2b7b7b562c68271a` |
| [src/lib/live/bus-holidays.json](../src/lib/live/bus-holidays.json) | 내부 | routes 119 · checked_at 2026-12-31 | `d4172ec67d5447b8` |
| [src/lib/live/bus-terminals.json](../src/lib/live/bus-terminals.json) | 내부 | 최상위 키 31 | `fff3b45157933890` |

<a id="rail"></a>

### 오산역 전철·일반열차와 환승

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/StationIcon.tsx](../src/components/StationIcon.tsx) · [src/components/StationTransfer.tsx](../src/components/StationTransfer.tsx) · [src/components/StationTimes.tsx](../src/components/StationTimes.tsx)
- 구현 [src/lib/station-times.ts](../src/lib/station-times.ts) · [src/lib/station-transfer.ts](../src/lib/station-transfer.ts) · [src/lib/schedule-file.ts](../src/lib/schedule-file.ts) · [src/lib/map/station.ts](../src/lib/map/station.ts)
- 검증 [scripts/check-station-times.test.mjs](../scripts/check-station-times.test.mjs) · [scripts/check-station-transfer.test.mjs](../scripts/check-station-transfer.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/map/osan-metro.json](../src/lib/map/osan-metro.json) | 내부 | rows 494 · asOf 2026-09-01 | `57ec1254e72a40d4` |
| [src/lib/map/osan-rail.json](../src/lib/map/osan-rail.json) | 내부 | rows 11 · asOf 2026-11-01 | `f9d74d10671ffd74` |

<a id="road"></a>

### 도로 소통·돌발 및 공사

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/Traffic.tsx](../src/components/Traffic.tsx) · [src/components/TrafficControls.tsx](../src/components/TrafficControls.tsx) · [src/components/WorkGuide.tsx](../src/components/WorkGuide.tsx)
- 구현 [src/lib/live/its.ts](../src/lib/live/its.ts) · [src/lib/live/traffic-time.ts](../src/lib/live/traffic-time.ts) · [src/lib/map/traffic-lines.ts](../src/lib/map/traffic-lines.ts) · [src/lib/map/works.ts](../src/lib/map/works.ts) · [src/lib/map/work-model.ts](../src/lib/map/work-model.ts) · [relay/src/its.ts](../relay/src/its.ts) · [migrations/003_its_traffic.sql](../migrations/003_its_traffic.sql) · [src/lib/live/watch-observation.ts](../src/lib/live/watch-observation.ts) · [scripts/check-gits.py](../scripts/check-gits.py)
- 검증 [scripts/check-feed-status.test.mjs](../scripts/check-feed-status.test.mjs) · [scripts/check-its.test.mjs](../scripts/check-its.test.mjs) · [scripts/check-traffic-lines.test.mjs](../scripts/check-traffic-lines.test.mjs) · [scripts/check-works.test.mjs](../scripts/check-works.test.mjs) · [relay/check-its.test.mjs](../relay/check-its.test.mjs) · [scripts/check-gits.test.py](../scripts/check-gits.test.py)

<a id="cameras"></a>

### 공개 교통 CCTV

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/CameraPlayer.tsx](../src/components/CameraPlayer.tsx) · [src/components/CameraPanel.tsx](../src/components/CameraPanel.tsx) · [src/components/useMediaDialog.ts](../src/components/useMediaDialog.ts)
- 구현 [src/lib/camera-link.ts](../src/lib/camera-link.ts) · [src/lib/live/cameras.ts](../src/lib/live/cameras.ts) · [src/lib/map/camera-points.ts](../src/lib/map/camera-points.ts) · [relay/src/traffic-cameras.ts](../relay/src/traffic-cameras.ts)
- 검증 [scripts/check-camera.test.mjs](../scripts/check-camera.test.mjs) · [scripts/check-camera-route.test.mjs](../scripts/check-camera-route.test.mjs) · [scripts/check-camera-points.test.mjs](../scripts/check-camera-points.test.mjs) · [relay/check-traffic-cameras.test.mjs](../relay/check-traffic-cameras.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/map/traffic-cameras.json](../src/lib/map/traffic-cameras.json) | 내부 | items 19 · checkedAt 2026-12-31 · itsCheckedAt 2027-01-01 · viewerCheckedAt 2027-01-01 | `ee49ceeb1b09556f` |

<a id="weather"></a>

### 날씨·대기·수위와 출처 상태

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/WeatherPanel.tsx](../src/components/WeatherPanel.tsx) · [src/components/WaterLevelPanel.tsx](../src/components/WaterLevelPanel.tsx)
- 구현 [src/lib/live/keyed.ts](../src/lib/live/keyed.ts) · [src/lib/live/air-hour.ts](../src/lib/live/air-hour.ts) · [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [src/lib/live/kma.ts](../src/lib/live/kma.ts) · [src/lib/live/openmeteo.ts](../src/lib/live/openmeteo.ts) · [src/lib/live/water.ts](../src/lib/live/water.ts) · [src/lib/live/water-reading.ts](../src/lib/live/water-reading.ts) · [src/lib/live/use-map-weather.ts](../src/lib/live/use-map-weather.ts) · [src/lib/map/precipitation.ts](../src/lib/map/precipitation.ts) · [relay/src/hrfco.ts](../relay/src/hrfco.ts) · [relay/src/kma.ts](../relay/src/kma.ts) · [src/lib/weather-status.ts](../src/lib/weather-status.ts) · [relay/src/public-readings.ts](../relay/src/public-readings.ts)
- 검증 [scripts/check-weather.test.mjs](../scripts/check-weather.test.mjs) · [scripts/check-feed-status.test.mjs](../scripts/check-feed-status.test.mjs) · [scripts/check-live-cache.test.mjs](../scripts/check-live-cache.test.mjs) · [scripts/check-water.test.mjs](../scripts/check-water.test.mjs) · [scripts/check-map-weather.test.mjs](../scripts/check-map-weather.test.mjs) · [relay/check-hrfco.test.mjs](../relay/check-hrfco.test.mjs) · [relay/check-public-readings.test.mjs](../relay/check-public-readings.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/live.json](../data/live.json) | 파일 API | 최상위 키 4 · generated_at_kst 2026-12-30 | `52238891493f1266` |

<a id="safety"></a>

### 재난문자와 안전 안내

- 원자료 및 처리 근거는 [transport-data.md](transport-data.md)에서 확인한다.
- 화면 [src/components/SafetyResources.tsx](../src/components/SafetyResources.tsx) · [src/components/SafetyMessages.tsx](../src/components/SafetyMessages.tsx) · [src/components/FloodGuide.tsx](../src/components/FloodGuide.tsx)
- 구현 [src/lib/live/safety-relay.ts](../src/lib/live/safety-relay.ts) · [src/lib/live/safety-messages.ts](../src/lib/live/safety-messages.ts) · [relay/src/safekorea.ts](../relay/src/safekorea.ts)
- 검증 [scripts/check-safekorea.test.mjs](../scripts/check-safekorea.test.mjs) · [scripts/check-safety-client.test.mjs](../scripts/check-safety-client.test.mjs)

<a id="calendar"></a>

### 행사·공지·접수·동네 변화

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/LifeContent.tsx](../src/components/LifeContent.tsx) · [src/components/CalendarArticle.tsx](../src/components/CalendarArticle.tsx) · [src/components/EventCalendar.tsx](../src/components/EventCalendar.tsx) · [src/components/CityNotices.tsx](../src/components/CityNotices.tsx) · [src/components/ApplicationList.tsx](../src/components/ApplicationList.tsx)
- 구현 [src/lib/incoming.ts](../src/lib/incoming.ts) · [src/lib/local-data.ts](../src/lib/local-data.ts) · [src/lib/live/events.ts](../src/lib/live/events.ts) · [src/lib/live/publisher-cache.ts](../src/lib/live/publisher-cache.ts) · [src/lib/live/feed-xml.ts](../src/lib/live/feed-xml.ts) · [src/lib/live/local-refresh.ts](../src/lib/live/local-refresh.ts) · [src/lib/live/notice-feed.ts](../src/lib/live/notice-feed.ts) · [src/lib/live/portal-board.ts](../src/lib/live/portal-board.ts) · [src/lib/municipal-minutes.ts](../src/lib/municipal-minutes.ts) · [src/lib/event-calendar.ts](../src/lib/event-calendar.ts) · [src/lib/life-timing.ts](../src/lib/life-timing.ts) · [src/lib/osan-notices.ts](../src/lib/osan-notices.ts) · [src/lib/public-exposure.ts](../src/lib/public-exposure.ts) · [migrations/002_local_refresh.sql](../migrations/002_local_refresh.sql) · [src/lib/current-articles.ts](../src/lib/current-articles.ts) · [src/lib/calendar-link.ts](../src/lib/calendar-link.ts)
- 검증 [scripts/check-event-calendar.test.mjs](../scripts/check-event-calendar.test.mjs) · [scripts/check-events.test.mjs](../scripts/check-events.test.mjs) · [scripts/check-current-articles.test.mjs](../scripts/check-current-articles.test.mjs) · [scripts/check-notice-feed.test.mjs](../scripts/check-notice-feed.test.mjs) · [scripts/check-notice-closures.test.mjs](../scripts/check-notice-closures.test.mjs) · [scripts/check-portal-board.test.mjs](../scripts/check-portal-board.test.mjs) · [scripts/check-neighborhood-changes.test.mjs](../scripts/check-neighborhood-changes.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/events.json](../data/events.json) | 파일 API | events 93 · generated_at_kst 2026-12-30 | `a7e39676b883972b` |
| [data/local_events.json](../data/local_events.json) | 내부 | items 27 · generated_at 2026-12-31 | `a90476750a7f583a` |
| [data/changes.json](../data/changes.json) | 내부 | items 15 · generated_at 2026-12-31 | `30ff9734d957d0ea` |
| [data/osan_life.json](../data/osan_life.json) | 내부 | support_programs 9 · waste_rules 6 · constructions_and_closures 5 · recent_business_changes 19 · generated_at 2026-12-31 | `05fb73057c9f684a` |
| [data/sources.json](../data/sources.json) | 내부 | items 14 · generated_at 2026-12-31 | `c58ecd120487e2c8` |
| [src/lib/live/verified-notices.json](../src/lib/live/verified-notices.json) | 내부 | 배열 20 | `d9513c177d797554` |

<a id="catalog"></a>

### 시청 관련 서비스·주차·폐기물

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/OsanCatalog.tsx](../src/components/OsanCatalog.tsx) · [src/components/WasteGuide.tsx](../src/components/WasteGuide.tsx) · [src/components/BusinessSupport.tsx](../src/components/BusinessSupport.tsx) · [src/components/osan-catalog.css](../src/components/osan-catalog.css)
- 구현 [src/lib/catalog-sections.ts](../src/lib/catalog-sections.ts) · [src/lib/waste.ts](../src/lib/waste.ts) · [scripts/osan_catalog.py](../scripts/osan_catalog.py) · [scripts/link-bag-stores.py](../scripts/link-bag-stores.py) · [scripts/check-portal-releases.mjs](../scripts/check-portal-releases.mjs) · [docs/osan-releases.json](osan-releases.json) · [docs/osan-file-audit.json](osan-file-audit.json) · [scripts/portal-release-core.mjs](../scripts/portal-release-core.mjs)
- 검증 [scripts/check-portal-inventory.test.mjs](../scripts/check-portal-inventory.test.mjs) · [scripts/check-city-round3.test.mjs](../scripts/check-city-round3.test.mjs) · [scripts/check-waste.test.mjs](../scripts/check-waste.test.mjs) · [scripts/check-portal-releases.test.mjs](../scripts/check-portal-releases.test.mjs) · [scripts/check-city-info.mjs](../scripts/check-city-info.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/osan-catalog.json](../src/lib/osan-catalog.json) | 내부 | items 32 · asOf 2026-12-31 | `ea1d23f15d9863e3` |
| [src/lib/bag-stores.json](../src/lib/bag-stores.json) | 내부 | rows 462 · asOf 2026-12-31 | `b58fa7c2c143d7d0` |
| [src/lib/map/parking.json](../src/lib/map/parking.json) | 내부 | rows 26 · asOf 2026-12-31 | `dd81f408cd7144a1` |
| [public/osan-portal-inventory.csv](../public/osan-portal-inventory.csv) | 정적 공개 | CSV · 306604 B | `4d5f1e0fe67928e2` |

<a id="centers"></a>

### 행정복지센터 강좌·접수 일정

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/CivicPlacePanel.tsx](../src/components/CivicPlacePanel.tsx)
- 구현 [src/lib/center-visit.ts](../src/lib/center-visit.ts) · [src/lib/municipal-calendar.ts](../src/lib/municipal-calendar.ts)
- 검증 [scripts/check-center-visit.test.mjs](../scripts/check-center-visit.test.mjs) · [scripts/check-municipal-calendar.test.mjs](../scripts/check-municipal-calendar.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/community-courses.json](../src/lib/community-courses.json) | 내부 | 최상위 키 7 | `300abe8b3b670229` |
| [src/lib/community-lessons.json](../src/lib/community-lessons.json) | 내부 | 최상위 키 14 | `bee9abf643ec6e1a` |

<a id="jobs"></a>

### 공공·민간 채용과 근무지

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/Jobs.tsx](../src/components/Jobs.tsx) · [src/components/WorkplaceMap.tsx](../src/components/WorkplaceMap.tsx)
- 구현 [src/lib/jobs.ts](../src/lib/jobs.ts) · [src/lib/job-locations.ts](../src/lib/job-locations.ts) · [src/lib/job-view.ts](../src/lib/job-view.ts) · [src/lib/verified-jobs.ts](../src/lib/verified-jobs.ts) · [src/lib/live/jobaba.ts](../src/lib/live/jobaba.ts) · [scripts/import-jobaba.py](../scripts/import-jobaba.py) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/live/daily-directories.ts](../src/lib/live/daily-directories.ts)
- 검증 [scripts/check-jobs.test.mjs](../scripts/check-jobs.test.mjs) · [scripts/check-public-directory.test.mjs](../scripts/check-public-directory.test.mjs) · [scripts/check-daily-directories.test.mjs](../scripts/check-daily-directories.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/live/jobaba-open.json](../src/lib/live/jobaba-open.json) | 내부 | GGJOBABARECRUSTM 30 · JobFndtnPublJob 3 · date 2027-01-01 | `5480759c4b919495` |

<a id="benefits"></a>

### 생활 혜택·복지

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/Benefits.tsx](../src/components/Benefits.tsx)
- 구현 [src/lib/benefits.ts](../src/lib/benefits.ts) · [src/lib/live/benefits.ts](../src/lib/live/benefits.ts) · [src/app/welfare/page.tsx](../src/app/welfare/page.tsx) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/live/daily-check.ts](../src/lib/live/daily-check.ts)
- 검증 [scripts/check-benefits.test.mjs](../scripts/check-benefits.test.mjs) · [scripts/check-public-directory.test.mjs](../scripts/check-public-directory.test.mjs) · [scripts/check-daily-check.test.mjs](../scripts/check-daily-check.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/welfare.json](../data/welfare.json) | 파일 API | programs 461 · generated_at_kst 2026-12-30 | `fc9495a3b18c6a67` |

<a id="rentals"></a>

### 공공 대여·공간

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/OsanRentals.tsx](../src/components/OsanRentals.tsx) · [src/components/RentalDirectory.tsx](../src/components/RentalDirectory.tsx)
- 구현 [src/lib/osan-rentals.ts](../src/lib/osan-rentals.ts) · [src/lib/live/osan-rentals-api.ts](../src/lib/live/osan-rentals-api.ts) · [scripts/refresh-osan-rentals.mjs](../scripts/refresh-osan-rentals.mjs)
- 검증 [scripts/check-osan-rentals.test.mjs](../scripts/check-osan-rentals.test.mjs) · [scripts/check-osan-rentals-api.test.mjs](../scripts/check-osan-rentals-api.test.mjs)

<a id="pay"></a>

### 오색전 가맹점

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/OsaekPay.tsx](../src/components/OsaekPay.tsx) · [src/components/OsaekDirectory.tsx](../src/components/OsaekDirectory.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx) · [src/components/CityMap.tsx](../src/components/CityMap.tsx)
- 구현 [src/lib/live/osaek-register.ts](../src/lib/live/osaek-register.ts) · [src/lib/live/osaek-directory.ts](../src/lib/live/osaek-directory.ts) · [scripts/import-osaek-directory.mjs](../scripts/import-osaek-directory.mjs) · [src/lib/osaek-search.ts](../src/lib/osaek-search.ts) · [src/lib/osaek-pay.ts](../src/lib/osaek-pay.ts) · [src/lib/osaek-badges.ts](../src/lib/osaek-badges.ts) · [scripts/build-osaek-pay.mjs](../scripts/build-osaek-pay.mjs) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/live/daily-directories.ts](../src/lib/live/daily-directories.ts) · [src/lib/live/osaek-feed.ts](../src/lib/live/osaek-feed.ts)
- 검증 [scripts/check-osaek-pay.test.mjs](../scripts/check-osaek-pay.test.mjs) · [scripts/check-osaek-directory-api.test.mjs](../scripts/check-osaek-directory-api.test.mjs) · [scripts/check-osaek-stores.test.mjs](../scripts/check-osaek-stores.test.mjs) · [scripts/check-osaek-stores.mjs](../scripts/check-osaek-stores.mjs) · [scripts/check-osaek-pay.mjs](../scripts/check-osaek-pay.mjs) · [scripts/check-public-directory.test.mjs](../scripts/check-public-directory.test.mjs) · [scripts/check-daily-directories.test.mjs](../scripts/check-daily-directories.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/osaek-pay-data.json](../src/lib/osaek-pay-data.json) | 내부 | merchants 490 · checkedOn 2027-01-01 | `2c563b1512b0fd42` |
| [src/lib/live/osaek-reviewed.json](../src/lib/live/osaek-reviewed.json) | 내부 | items 6452 · asOf 2027-01-02 | `59aa50c11c747b1b` |

<a id="council"></a>

### 시장·국회의원·시의회 기록과 주변 게시물

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/CivicFeed.tsx](../src/components/CivicFeed.tsx) · [src/components/CivicPeople.tsx](../src/components/CivicPeople.tsx) · [src/components/CivicFacebook.tsx](../src/components/CivicFacebook.tsx) · [src/components/LocalPosts.tsx](../src/components/LocalPosts.tsx)
- 구현 [src/lib/civic-feed.ts](../src/lib/civic-feed.ts) · [src/lib/civic-publication.ts](../src/lib/civic-publication.ts) · [src/lib/civic-records.ts](../src/lib/civic-records.ts) · [src/lib/live/civic-posts.ts](../src/lib/live/civic-posts.ts) · [src/lib/live/mp-videos.ts](../src/lib/live/mp-videos.ts) · [src/lib/live/publisher-cache.ts](../src/lib/live/publisher-cache.ts) · [src/lib/live/feed-xml.ts](../src/lib/live/feed-xml.ts) · [src/lib/live/map-posts.ts](../src/lib/live/map-posts.ts) · [src/lib/live/map-libraries.ts](../src/lib/live/map-libraries.ts) · [src/lib/live/civic-reading.ts](../src/lib/live/civic-reading.ts) · [src/lib/live/feed-field.ts](../src/lib/live/feed-field.ts) · [src/lib/map/post-label.ts](../src/lib/map/post-label.ts)
- 검증 [scripts/check-civic-feed.test.mjs](../scripts/check-civic-feed.test.mjs) · [scripts/check-publishers.test.mjs](../scripts/check-publishers.test.mjs) · [scripts/check-civic-people.mjs](../scripts/check-civic-people.mjs) · [scripts/check-civic-posts.test.mjs](../scripts/check-civic-posts.test.mjs) · [scripts/check-map-post.test.mjs](../scripts/check-map-post.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/civic.json](../src/lib/civic.json) | 내부 | 배열 11 | `b0f4ebfb203856bb` |
| [src/lib/live/civic-council.json](../src/lib/live/civic-council.json) | 내부 | 배열 8 | `325a49fe39ab65a7` |
| [src/lib/live/civic-leaders.json](../src/lib/live/civic-leaders.json) | 내부 | 배열 2 | `bbd20b4d79fe8572` |

<a id="video"></a>

### 기관 동영상

- 원자료 및 처리 근거는 [community-data.md](community-data.md)에서 확인한다.
- 화면 [src/components/YouTubePlayer.tsx](../src/components/YouTubePlayer.tsx) · [src/components/PlaceVideos.tsx](../src/components/PlaceVideos.tsx)
- 구현 [src/lib/live/place-videos.ts](../src/lib/live/place-videos.ts) · [src/lib/live/youtube.ts](../src/lib/live/youtube.ts) · [src/lib/live/feed-xml.ts](../src/lib/live/feed-xml.ts) · [src/lib/live/publisher-cache.ts](../src/lib/live/publisher-cache.ts) · [src/lib/live/feed-field.ts](../src/lib/live/feed-field.ts)
- 검증 [scripts/check-place-videos.test.mjs](../scripts/check-place-videos.test.mjs) · [scripts/check-publishers.test.mjs](../scripts/check-publishers.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [public/youtube-16.svg](../public/youtube-16.svg) | 정적 공개 | SVG · 715 B | `9a38bfdf50c9b188` |

<a id="school"></a>

### 학교·급식·일정·시간표

- 원자료 및 처리 근거는 [education-data.md](education-data.md)에서 확인한다.
- 화면 [src/components/SchoolMeals.tsx](../src/components/SchoolMeals.tsx) · [src/components/CivicPlacePanel.tsx](../src/components/CivicPlacePanel.tsx) · [src/components/HomePins.tsx](../src/components/HomePins.tsx) · [src/components/Schools.tsx](../src/components/Schools.tsx) · [src/components/SchoolClasses.tsx](../src/components/SchoolClasses.tsx) · [src/components/SchoolCalendar.tsx](../src/components/SchoolCalendar.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx)
- 구현 [src/lib/school-meals.ts](../src/lib/school-meals.ts) · [src/lib/live/notice-feed.ts](../src/lib/live/notice-feed.ts) · [src/lib/live/local-refresh.ts](../src/lib/live/local-refresh.ts) · [src/lib/school-classes.ts](../src/lib/school-classes.ts) · [src/lib/live/school-classes.ts](../src/lib/live/school-classes.ts) · [src/lib/school-calendar.ts](../src/lib/school-calendar.ts) · [scripts/import-school-directory.mjs](../scripts/import-school-directory.mjs)
- 검증 [scripts/check-school-meals.test.mjs](../scripts/check-school-meals.test.mjs) · [scripts/check-notice-feed.test.mjs](../scripts/check-notice-feed.test.mjs) · [scripts/check-education-directory.test.mjs](../scripts/check-education-directory.test.mjs) · [scripts/check-school-calendar.test.mjs](../scripts/check-school-calendar.test.mjs) · [scripts/check-school-classes.test.mjs](../scripts/check-school-classes.test.mjs) · [scripts/check-school-meals.mjs](../scripts/check-school-meals.mjs) · [scripts/check-education.mjs](../scripts/check-education.mjs) · [scripts/check-education-api.mjs](../scripts/check-education-api.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/school-directory.json](../src/lib/school-directory.json) | 내부 | schools 48 · asOf 2027-01-01 | `bfa3f71958aa2636` |

<a id="academies"></a>

### 학원·교습소와 공개 교습비

- 원자료 및 처리 근거는 [education-data.md](education-data.md)에서 확인한다.
- 화면 [src/components/Academies.tsx](../src/components/Academies.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx)
- 구현 [src/lib/academies.ts](../src/lib/academies.ts) · [src/lib/academy-records.ts](../src/lib/academy-records.ts) · [src/lib/live/academy-directory.ts](../src/lib/live/academy-directory.ts) · [scripts/import-academies.mjs](../scripts/import-academies.mjs) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/live/daily-directories.ts](../src/lib/live/daily-directories.ts) · [src/lib/live/academy-feed.ts](../src/lib/live/academy-feed.ts)
- 검증 [scripts/check-academy-records.test.mjs](../scripts/check-academy-records.test.mjs) · [scripts/check-education-directory.test.mjs](../scripts/check-education-directory.test.mjs) · [scripts/check-education.mjs](../scripts/check-education.mjs) · [scripts/check-education-api.mjs](../scripts/check-education-api.mjs) · [scripts/check-public-directory.test.mjs](../scripts/check-public-directory.test.mjs) · [scripts/check-daily-directories.test.mjs](../scripts/check-daily-directories.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/live/academy-directory.json](../src/lib/live/academy-directory.json) | 내부 | items 578 · buildings 235 · asOf 2027-01-01 | `0d195ef59934f83a` |

<a id="city"></a>

### 도시 통계와 가정 시나리오

- 원자료 및 처리 근거는 [architecture.md](architecture.md)에서 확인한다.
- 화면 [src/components/Charts.tsx](../src/components/Charts.tsx) · [src/components/ScenarioView.tsx](../src/components/ScenarioView.tsx) · [src/components/Neighborhood.tsx](../src/components/Neighborhood.tsx) · [src/components/WelfareView.tsx](../src/components/WelfareView.tsx)
- 구현 [src/lib/segyo.ts](../src/lib/segyo.ts) · [src/app/overview/page.tsx](../src/app/overview/page.tsx) · [src/app/scenarios/page.tsx](../src/app/scenarios/page.tsx)
- 검증 [scripts/check-public-stats.test.mjs](../scripts/check-public-stats.test.mjs) · [scripts/check-exposure.test.mjs](../scripts/check-exposure.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [data/city_stats.json](../data/city_stats.json) | 파일 API | 최상위 키 13 · generated_at_kst 2026-12-30 | `252afd2f5295cf59` |
| [data/scenario_flood.json](../data/scenario_flood.json) | 파일 API | 최상위 키 8 · generated_at 2026-12-30 | `8345cb7fb830dfea` |
| [data/scenario_traffic.json](../data/scenario_traffic.json) | 파일 API | 최상위 키 7 · generated_at 2026-12-30 | `9fd49db995266047` |
| [data/scenario_segyo3.json](../data/scenario_segyo3.json) | 파일 API | 최상위 키 11 · checked_at 2026-12-31 · generated_at 2026-12-30 | `dcb1d27bc26141c8` |

<a id="day"></a>

### 한국 날짜·공휴일

- 원자료 및 처리 근거는 [architecture.md](architecture.md)에서 확인한다.
- 화면 [src/components/DailyBrief.tsx](../src/components/DailyBrief.tsx)
- 구현 [src/lib/service-day.ts](../src/lib/service-day.ts) · [src/lib/use-local-clock.ts](../src/lib/use-local-clock.ts)
- 검증 [scripts/check-service-day.test.mjs](../scripts/check-service-day.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/korean-holidays.json](../src/lib/korean-holidays.json) | 내부 | 최상위 키 46 | `8b8693c4d2bb8d59` |

<a id="community"></a>

### 제보·게시와 검토

- 원자료 및 처리 근거는 [architecture.md](architecture.md)에서 확인한다.
- 화면 [src/components/BulletinBoard.tsx](../src/components/BulletinBoard.tsx) · [src/features/community/ShopFeedback.tsx](../src/features/community/ShopFeedback.tsx)
- 구현 [src/lib/community-mode.ts](../src/lib/community-mode.ts) · [src/lib/community-policy.ts](../src/lib/community-policy.ts) · [src/lib/moderation.ts](../src/lib/moderation.ts) · [src/lib/visitor.ts](../src/lib/visitor.ts) · [src/lib/db.ts](../src/lib/db.ts) · [migrations/001_reports.sql](../migrations/001_reports.sql)
- 검증 [scripts/check-community.test.mjs](../scripts/check-community.test.mjs) · [scripts/check-moderation.test.mjs](../scripts/check-moderation.test.mjs)

<a id="usage"></a>

### 동의와 이용 집계

- 원자료 및 처리 근거는 [architecture.md](architecture.md)에서 확인한다.
- 화면 [src/components/PrivacyChoices.tsx](../src/components/PrivacyChoices.tsx) · [src/components/ReviewedAdSlot.tsx](../src/components/ReviewedAdSlot.tsx) · [src/components/HomePins.tsx](../src/components/HomePins.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx) · [src/components/SharePlace.tsx](../src/components/SharePlace.tsx) · [src/components/Directions.tsx](../src/components/Directions.tsx) · [src/components/DirectionOptions.tsx](../src/components/DirectionOptions.tsx)
- 구현 [src/lib/usage.ts](../src/lib/usage.ts) · [src/lib/usage-client.ts](../src/lib/usage-client.ts) · [src/lib/request-budget.ts](../src/lib/request-budget.ts) · [migrations/004_usage.sql](../migrations/004_usage.sql) · [migrations/005_usage_metrics.sql](../migrations/005_usage_metrics.sql) · [src/lib/live/freshness-view.ts](../src/lib/live/freshness-view.ts) · [src/lib/live/freshness.ts](../src/lib/live/freshness.ts) · [src/lib/live/publisher-check.ts](../src/lib/live/publisher-check.ts)
- 검증 [scripts/check-usage.test.mjs](../scripts/check-usage.test.mjs) · [scripts/check-usage-metrics.test.mjs](../scripts/check-usage-metrics.test.mjs) · [scripts/check-request-budget.test.mjs](../scripts/check-request-budget.test.mjs) · [scripts/check-usage-actions.mjs](../scripts/check-usage-actions.mjs) · [scripts/check-usage-dashboard.mjs](../scripts/check-usage-dashboard.mjs) · [scripts/check-usage-consent.mjs](../scripts/check-usage-consent.mjs) · [scripts/check-resident-privacy.mjs](../scripts/check-resident-privacy.mjs) · [scripts/check-daily-check.test.mjs](../scripts/check-daily-check.test.mjs)

<a id="system"></a>

### 배포·공개 범위·중계기·초기 자료

- 원자료 및 처리 근거는 [architecture.md](architecture.md)에서 확인한다.
- 화면 [src/components/MapPage.tsx](../src/components/MapPage.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx) · [src/components/usePanelStack.ts](../src/components/usePanelStack.ts) · [src/components/PublicTools.tsx](../src/components/PublicTools.tsx) · [src/components/AppShell.tsx](../src/components/AppShell.tsx) · [src/app/layout.tsx](../src/app/layout.tsx) · [src/app/page.tsx](../src/app/page.tsx) · [src/app/map/page.tsx](../src/app/map/page.tsx) · [src/app/search/page.tsx](../src/app/search/page.tsx) · [src/app/sources/page.tsx](../src/app/sources/page.tsx)
- 구현 [src/lib/request-budget.ts](../src/lib/request-budget.ts) · [src/lib/live/cache.ts](../src/lib/live/cache.ts) · [src/lib/live/publisher-check.ts](../src/lib/live/publisher-check.ts) · [src/lib/live/daily-check.ts](../src/lib/live/daily-check.ts) · [src/lib/live/provider-request.ts](../src/lib/live/provider-request.ts) · [src/lib/live/client-cache.ts](../src/lib/live/client-cache.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) · [src/lib/live/service-key.ts](../src/lib/live/service-key.ts) · [src/lib/live/sanitize.ts](../src/lib/live/sanitize.ts) · [src/lib/public-tools.ts](../src/lib/public-tools.ts) · [relay/src/index.ts](../relay/src/index.ts) · [relay/src/xml.ts](../relay/src/xml.ts) · [relay/wrangler.jsonc](../relay/wrangler.jsonc) · [scripts/migrate.mjs](../scripts/migrate.mjs) · [next.config.ts](../next.config.ts) · [vercel.json](../vercel.json) · [public/llms.txt](../public/llms.txt) · [public/webmcp.md](../public/webmcp.md) · [src/lib/format.ts](../src/lib/format.ts) · [src/lib/labels.ts](../src/lib/labels.ts) · [scripts/check-sources.mjs](../scripts/check-sources.mjs) · [package.json](../package.json) · [scripts/check-source-site.mjs](../scripts/check-source-site.mjs) · [scripts/prepare-web-release.py](../scripts/prepare-web-release.py) · [relay/src/relay-guard.ts](../relay/src/relay-guard.ts) · [src/lib/live/provider-budget.ts](../src/lib/live/provider-budget.ts) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/live/daily-check.ts](../src/lib/live/daily-check.ts) · [src/lib/live/daily-directories.ts](../src/lib/live/daily-directories.ts) · [src/lib/live/freshness-view.ts](../src/lib/live/freshness-view.ts) · [src/lib/live/freshness.ts](../src/lib/live/freshness.ts) · [scripts/portal-release-core.mjs](../scripts/portal-release-core.mjs)
- 검증 [scripts/check-typeface.mjs](../scripts/check-typeface.mjs) · [scripts/check-traffic-cost.test.mjs](../scripts/check-traffic-cost.test.mjs) · [scripts/check-request-budget.test.mjs](../scripts/check-request-budget.test.mjs) · [relay/check-private-relay.test.mjs](../relay/check-private-relay.test.mjs) · [relay/test-auth.mjs](../relay/test-auth.mjs) · [scripts/check-mobile-navigation.mjs](../scripts/check-mobile-navigation.mjs) · [scripts/check-detail-journey.mjs](../scripts/check-detail-journey.mjs) · [scripts/check-daily-dates.mjs](../scripts/check-daily-dates.mjs) · [scripts/check-home-finder.mjs](../scripts/check-home-finder.mjs) · [scripts/check-home-pins.mjs](../scripts/check-home-pins.mjs) · [scripts/check-weather-ui.mjs](../scripts/check-weather-ui.mjs) · [scripts/check-traffic-ui.mjs](../scripts/check-traffic-ui.mjs) · [scripts/check-theme.mjs](../scripts/check-theme.mjs) · [scripts/check-live-cache.test.mjs](../scripts/check-live-cache.test.mjs) · [scripts/check-provider-request.test.mjs](../scripts/check-provider-request.test.mjs) · [scripts/check-public-tools.test.mjs](../scripts/check-public-tools.test.mjs) · [scripts/check-webmcp.mjs](../scripts/check-webmcp.mjs) · [scripts/check-source-dates.test.mjs](../scripts/check-source-dates.test.mjs) · [scripts/check-source-catalog.test.mjs](../scripts/check-source-catalog.test.mjs) · [scripts/check-source-site.test.mjs](../scripts/check-source-site.test.mjs) · [scripts/check-web-release.test.mjs](../scripts/check-web-release.test.mjs) · [scripts/check-client-requests.test.mjs](../scripts/check-client-requests.test.mjs) · [scripts/check-provider-budget.test.mjs](../scripts/check-provider-budget.test.mjs) · [scripts/check-public-directory.test.mjs](../scripts/check-public-directory.test.mjs) · [scripts/check-daily-check.test.mjs](../scripts/check-daily-check.test.mjs) · [scripts/check-daily-directories.test.mjs](../scripts/check-daily-directories.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [public/robots.txt](../public/robots.txt) | 정적 공개 | TXT · 161 B | `fc2767aa07f1f08b` |
| [data/manifest.json](../data/manifest.json) | 파일 API | files 20 · generated_at_kst 2026-12-30 | `8633ed1b46fb59e4` |
| [data/pilot.json](../data/pilot.json) | 내부 | 최상위 키 16 · checked_at 2026-12-31 | `1384220a36d4e25b` |
| [data/cleanup.json](../data/cleanup.json) | 내부 | 최상위 키 10 · checked_at 2026-12-31 · generated_at 2026-12-31 | `4a1962ab1f01c914` |
| [public/licenses/pretendard.txt](../public/licenses/pretendard.txt) | 정적 공개 | TXT · 4418 B | `0505e3b9fdbf301f` |
| [public/file.svg](../public/file.svg) | 정적 공개 | SVG · 391 B | `aee05bd588b8c1d4` |
| [public/globe.svg](../public/globe.svg) | 정적 공개 | SVG · 1035 B | `156dc18c8ae3179a` |
| [public/next.svg](../public/next.svg) | 정적 공개 | SVG · 1375 B | `5cc83c2aa4cee73e` |
| [public/vercel.svg](../public/vercel.svg) | 정적 공개 | SVG · 128 B | `260df6f6788443b5` |
| [public/window.svg](../public/window.svg) | 정적 공개 | SVG · 385 B | `8b911d9b73d4cef8` |

<a id="local-services"></a>

### 생활시설과 도로 안전

- 원자료 및 처리 근거는 [local-services.md](local-services.md)에서 확인한다.
- 화면 [src/components/ServiceLinks.tsx](../src/components/ServiceLinks.tsx) · [src/components/LocalServices.tsx](../src/components/LocalServices.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx) · [src/components/CityMap.tsx](../src/components/CityMap.tsx) · [src/components/CivicPlacePanel.tsx](../src/components/CivicPlacePanel.tsx) · [src/components/TrafficControls.tsx](../src/components/TrafficControls.tsx) · [src/components/DailyBrief.tsx](../src/components/DailyBrief.tsx) · [src/components/SafetyResources.tsx](../src/components/SafetyResources.tsx) · [src/components/PlaceDetails.tsx](../src/components/PlaceDetails.tsx) · [src/components/useServices.ts](../src/components/useServices.ts) · [src/components/services.module.css](../src/components/services.module.css) · [src/app/sources/page.tsx](../src/app/sources/page.tsx)
- 구현 [src/lib/local-services/catalog.ts](../src/lib/local-services/catalog.ts) · [src/lib/local-services/guide.ts](../src/lib/local-services/guide.ts) · [src/lib/map/local-points.ts](../src/lib/map/local-points.ts) · [src/lib/public-tools.ts](../src/lib/public-tools.ts) · [scripts/import-civic-services.py](../scripts/import-civic-services.py) · [scripts/import-daily-services.py](../scripts/import-daily-services.py) · [scripts/import-street-services.py](../scripts/import-street-services.py) · [src/lib/map/public-models.ts](../src/lib/map/public-models.ts) · [src/lib/map/host-buildings.ts](../src/lib/map/host-buildings.ts) · [src/lib/map/landmarks.ts](../src/lib/map/landmarks.ts) · [src/lib/map/civic-places.ts](../src/lib/map/civic-places.ts)
- 검증 [scripts/check-local-points.test.mjs](../scripts/check-local-points.test.mjs) · [scripts/check-public-tools.test.mjs](../scripts/check-public-tools.test.mjs) · [scripts/check-webmcp.mjs](../scripts/check-webmcp.mjs) · [scripts/check-local-services.test.mjs](../scripts/check-local-services.test.mjs) · [scripts/check-local-services.mjs](../scripts/check-local-services.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [src/lib/local-services/civic.json](../src/lib/local-services/civic.json) | 내부 | 최상위 키 3 | `a27169e57f36f9af` |
| [src/lib/local-services/daily.json](../src/lib/local-services/daily.json) | 내부 | 최상위 키 5 | `d09875eef7fac76c` |
| [src/lib/local-services/street.json](../src/lib/local-services/street.json) | 내부 | 최상위 키 4 | `01d3590579c88a28` |

<a id="share"></a>

### 시설 공유와 링크 미리보기

- 원자료 및 처리 근거는 [sharing.md](sharing.md)에서 확인한다.
- 화면 [src/app/shared-place/page.tsx](../src/app/shared-place/page.tsx) · [src/components/MapPage.tsx](../src/components/MapPage.tsx) · [src/components/SharePlace.tsx](../src/components/SharePlace.tsx) · [src/components/CityMap.tsx](../src/components/CityMap.tsx) · [src/components/HomeApp.tsx](../src/components/HomeApp.tsx) · [src/components/PlaceDetails.tsx](../src/components/PlaceDetails.tsx) · [src/components/CivicPlacePanel.tsx](../src/components/CivicPlacePanel.tsx) · [src/components/BusStops.tsx](../src/components/BusStops.tsx) · [src/components/BusPanel.tsx](../src/components/BusPanel.tsx) · [src/components/RentalDirectory.tsx](../src/components/RentalDirectory.tsx) · [src/components/OsanRentals.tsx](../src/components/OsanRentals.tsx) · [src/components/Academies.tsx](../src/components/Academies.tsx) · [src/components/OsaekDirectory.tsx](../src/components/OsaekDirectory.tsx) · [src/components/DataLicenses.tsx](../src/components/DataLicenses.tsx) · [src/components/useMediaDialog.ts](../src/components/useMediaDialog.ts) · [src/components/usePanelStack.ts](../src/components/usePanelStack.ts) · [src/components/share-place.module.css](../src/components/share-place.module.css) · [src/app/not-found.tsx](../src/app/not-found.tsx) · [src/app/page.tsx](../src/app/page.tsx) · [src/app/layout.tsx](../src/app/layout.tsx) · [src/app/market/osaek/MarketGuide.tsx](../src/app/market/osaek/MarketGuide.tsx) · [src/app/market/osaek/useMarketView.ts](../src/app/market/osaek/useMarketView.ts) · [src/app/market/osaek/page.tsx](../src/app/market/osaek/page.tsx)
- 구현 [src/lib/share.ts](../src/lib/share.ts) · [src/lib/share-card.ts](../src/lib/share-card.ts) · [src/lib/share-visit.ts](../src/lib/share-visit.ts) · [src/lib/bus-share.ts](../src/lib/bus-share.ts) · [src/lib/local-services/share-facts.ts](../src/lib/local-services/share-facts.ts) · [src/lib/visit-day.ts](../src/lib/visit-day.ts) · [src/lib/name-qr.ts](../src/lib/name-qr.ts) · [src/lib/share-directory.ts](../src/lib/share-directory.ts) · [src/lib/share-eligibility.ts](../src/lib/share-eligibility.ts) · [src/lib/shared-page.ts](../src/lib/shared-page.ts) · [src/lib/live/places.ts](../src/lib/live/places.ts)
- 검증 [scripts/check-bus-share.test.mjs](../scripts/check-bus-share.test.mjs) · [scripts/check-share-directory.test.mjs](../scripts/check-share-directory.test.mjs) · [scripts/check-share-directory.mjs](../scripts/check-share-directory.mjs) · [scripts/check-share.mjs](../scripts/check-share.mjs) · [scripts/check-name-qr.mjs](../scripts/check-name-qr.mjs) · [scripts/check-name-qr.test.mjs](../scripts/check-name-qr.test.mjs) · [scripts/check-share.test.mjs](../scripts/check-share.test.mjs) · [scripts/check-exposure.test.mjs](../scripts/check-exposure.test.mjs)

| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |
|---|---|---|---|
| [public/licenses/qrcode.txt](../public/licenses/qrcode.txt) | 정적 공개 | TXT · 1075 B | `70366ea419eecd63` |
| [public/licenses/gaegu.txt](../public/licenses/gaegu.txt) | 정적 공개 | TXT · 4343 B | `f0190be4d0324ff4` |
| [public/fonts/gaegu-qr-a44771825a.woff2](../public/fonts/gaegu-qr-a44771825a.woff2) | 정적 공개 | WOFF2 · 224700 B | `d51d1135f74bd510` |

<a id="directions"></a>

### 지도 앱과 길찾기

- 원자료 및 처리 근거는 [sharing.md](sharing.md)에서 확인한다.
- 화면 [src/components/AppShell.tsx](../src/components/AppShell.tsx) · [src/components/Directions.tsx](../src/components/Directions.tsx) · [src/components/DirectionOptions.tsx](../src/components/DirectionOptions.tsx) · [src/components/directions.module.css](../src/components/directions.module.css) · [src/components/useMediaDialog.ts](../src/components/useMediaDialog.ts) · [src/app/market/osaek/MarketGuide.tsx](../src/app/market/osaek/MarketGuide.tsx) · [src/app/market/osaek/useMarketView.ts](../src/app/market/osaek/useMarketView.ts)
- 구현 [src/lib/directions.ts](../src/lib/directions.ts) · [src/lib/kakao-navi.ts](../src/lib/kakao-navi.ts) · [src/lib/format.ts](../src/lib/format.ts)
- 검증 [scripts/check-directions.test.mjs](../scripts/check-directions.test.mjs) · [scripts/check-directions.mjs](../scripts/check-directions.mjs)

<a id="facility-origins"></a>

## 기본 지도 시설 원장

원장 2983개 지점 · 원천 코드 25개 · 유형 26개. 시설 자료 기준일 2955곳, 위치 시점만 있는 곳 25곳, 두 시점 모두 보류 3곳.

좌표 정밀도별 건수는 `complex_center` 4 · `exact` 2900 · `interpolated` 77 · `low_precision_centroid` 2이다. [시설 대조 절차](map-data.md#facility-validation)에서 각 열의 의미와 노출 예외를 확인한다. [외부 파일 대조 기록](facility-evidence.json)은 2027-01-01에 확인한 공개본의 크기·해시와 대조 집계를 담는다. 원본 행과 심평원·정류장·OSM의 분수는 원장에 연결된 건수와 대조 대상 건수다. OSM은 지역 범위 안의 태그별 후보 수다. ‘기존 원장’은 저장 필드를 검사한 자료다.

| 시설과 유형 | 원천 코드 | 근거 | 기준일 있음/원장 | 시설 자료 기준일 | 좌표 근거별 건수 | 대조 범위 |
|---|---|---|---:|---|---|---|
| 아파트 단지 (`apartment_complex`) | `datago_osan_apartments` | [3082160](https://www.data.go.kr/data/3082160/fileData.do) | 110/110 | 2026-06-11 | `community_building` 1 · `exact_road_match` 108 · `garage_point` 1 | 기존 원장 · 위치 2026-09-30 ~ 2026-11-30 (2일) |
| 버스정류장(국토부) (`bus_stop_molit`) | `datago_molit_bus_stops` | [15067528](https://www.data.go.kr/data/15067528/fileData.do) | 484/484 | 2026-11-09 | `source` 484 | 정보수집일 · 484/484 · 좌표 대조 · 공개 2026-11-09 |
| 방범·교통 CCTV (`cctv_official`) | `std_osan_cctv` | [15013094](https://www.data.go.kr/data/15013094/standard.do) | 185/185 | 2020-09-10 | `source` 185 | 기존 원장 · 보관 |
| 어린이집 (`childcare`) | `childcare_84` | [childcare_84](https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&svcseq=84&total=42&limit=10) | 186/186 | 2026-11-30 | `apt_profiles` 2 · `source` 184 | 기존 원장 |
| 전기차충전소 (`ev_charger`) | `std_osan_ev_chargers` | [15013115](https://www.data.go.kr/data/15013115/standard.do) | 24/24 | 2020-09-22 | `source` 24 | 기존 원장 · 보관 |
| 공장·제조시설 (`factory`) | `datago_osan_factories` | [15033599](https://www.data.go.kr/data/15033599/fileData.do) | 212/212 | 2026-06-30 | `exact_road_match` 152 · `low_precision_centroid` 1 · `road_interpolated` 59 | 원본 행 · 212/381 |
| 착한가격업소 (`goodprice_store`) | `datago_osan_goodprice` | [3082153](https://www.data.go.kr/data/3082153/fileData.do) | 8/8 | 2026-10-13 | `exact_road_match` 7 · `matched_std` 1 | 시 자료 대조 |
| 무더위쉼터 (`heat_shelter`) | `std_osan_heat_shelters` | [15013199](https://www.data.go.kr/data/15013199/standard.do) | 121/121 | 2020-07-01 | `source` 121 | 기존 원장 · 보관 |
| 병·의원 (`hospital_clinic`) | `datago_hira_pharmacies` | [15051059](https://www.data.go.kr/data/15051059/fileData.do) | 267/267 | 2026-09-30 | `source` 267 | 심평원 분기본 · 267/267 · 전용 표시 · 좌표 대조 |
| 실내공기질 관리시설 (`indoor_air_facility`) | `datago_osan_indoor_air` | [15152164](https://www.data.go.kr/data/15152164/fileData.do) | 102/105 | 2026-10-26 | `exact_road_match` 97 · `matched_osm` 1 · `road_interpolated` 7 | 시 자료 대조 · 복수 후보 3 |
| 어린이놀이시설(실내) (`indoor_playground`) | `datago_osan_indoor_playgrounds` | [15128240](https://www.data.go.kr/data/15128240/fileData.do) | 26/26 | 2026-12-07 | `exact_road_match` 26 | 시 자료 대조 |
| IoT 중계기 (`iot_repeater`) | `datago_osan_iot_repeaters` | [15178010](https://www.data.go.kr/data/15178010/fileData.do) | 50/50 | 2026-10-29 | `source` 50 | 원본 행 · 50/50 · 좌표 대조 |
| 유치원 (`kindergarten`) | `osm_osan_childcare_kindergartens` | [osm](https://download.geofabrik.de/asia/south-korea.html) | 0/21 | — | `source` 21 | 추출본 위치 · 21/32 · 위치 2026-12-31 |
| 지식산업센터 (`knowledge_center`) | `datago_osan_knowledge_centers` | [15116967](https://www.data.go.kr/data/15116967/fileData.do) | 3/3 | 2026-11-30 | `source` 3 | 시 자료 대조 |
| 공공도서관 (`library`) | `std_osan_libraries` | [15013109](https://www.data.go.kr/data/15013109/standard.do) | 7/7 | 2026-06-04 | `cheonghak_complex` 1 · `source` 6 | 기존 원장 |
| 공영·민영 주차장 (`parking_lot`) | `std_osan_parking_lots` | [15012896](https://www.data.go.kr/data/15012896/standard.do) | 44/44 | 2026-10-13 | `source` 44 | 원본 행 · 44/44 · 좌표 대조 |
| 약국 (`pharmacy`) | `datago_hira_pharmacies` | [15051059](https://www.data.go.kr/data/15051059/fileData.do) | 103/103 | 2026-09-30 | `source` 103 | 심평원 분기본 · 103/103 · 전용 표시 · 좌표 대조 |
| 보호수 (`protected_tree`) | `std_osan_protected_trees` | [15013194](https://www.data.go.kr/data/15013194/standard.do) | 4/4 | 2020-09-18 | `source` 4 | 기존 원장 · 보관 |
| 공중화장실 (`public_toilet`) | `std_osan_public_toilets` | [15012892](https://www.data.go.kr/data/15012892/standard.do) | 60/60 | 2020-03-10 | `source` 60 | 기존 원장 · 보관 |
| 철도·전철역 (`rail_station`) | `osm_pois_landuse` | [osm](https://download.geofabrik.de/asia/south-korea.html) | 0/4 | — | `source` 4 | 추출본 위치 · 4/6 · 위치 2026-12-31 |
| 공인중개사 (`realtor`) | `datago_osan_realtors` | [3063140](https://www.data.go.kr/data/3063140/fileData.do) | 392/392 | 2026-08-07 | `exact_road_match` 385 · `road_interpolated` 7 | 원본 행 · 392/419 |
| 학교(초·중·고) (`school_official`) | `std_osan_schools` | [15021148](https://www.data.go.kr/data/15021148/standard.do) | 47/47 | 2026-10-01 | `source` 47 | 기존 원장 · 전용 표시 |
| 어린이보호구역 (`school_zone`) | `std_osan_school_zones` | [15012891](https://www.data.go.kr/data/15012891/standard.do) | 78/78 | 2026-08-03 | `source` 78 | 원본 행 · 78/78 · 좌표 대조 |
| 체육시설 (`sports_facility`) | `datago_osan_sports` | [15033610](https://www.data.go.kr/data/15033610/fileData.do) | 328/328 | 2026-11-27 | `exact_road_match` 323 · `low_precision_centroid` 1 · `road_interpolated` 4 | 시 자료 대조 |
| 도시공원 (`urban_park`) | `std_osan_parks` | [15012890](https://www.data.go.kr/data/15012890/standard.do) | 110/110 | 2026-12-15 | `source` 110 | 기존 원장 |
| 복지시설 (`welfare_facility`) | `datago_osan_welfare_facilities` | [3072088](https://www.data.go.kr/data/3072088/fileData.do) | 4/4 | 2026-06-02 | `source` 4 | 시 자료 대조 |

<a id="osan-files"></a>

## 오산시와 도시공사 공개 자료

[카탈로그](../src/lib/osan-catalog.json)의 2026-12-31 저장본. 원본 32종 중 17종이 표시용 행을 담고 있다. 가공 행 수는 [열 변환](../scripts/osan_catalog.py)을 거친 저장 행 수다. 화면의 필터와 별도로 센다. 2027-01-01에 [공식 CSV와 표시 결과](osan-file-audit.json) 2480행을 대조했다. 수정일은 포털 메타데이터, 행 기준일은 변환 결과의 세 번째 열이다. ‘—’는 비어 있는 값이다. API는 포털의 공개 경로이며 발급·승인이나 운영 호출을 뜻하지 않는다.

자료 ID는 포털의 공식 JSON 배포 정보로 연결된다. 2027-01-01에 대조한 [배포본명·게시일·열·이용 조건](osan-releases.json)을 따로 보관한다. 이용 조건은 자료별 표시이며 API 신청·호출 한도와는 별개다. [다시 확인하는 방법](architecture.md#verify-external).

| 자료 | 제공기관 | 자료 ID | 수정일 | 원본 행 | 가공 행 | 행 기준일 | API | 이용 조건 |
|---|---|---|---|---:|---:|---|---|---|
| [대형폐기물 수수료](https://www.data.go.kr/data/15097803/fileData.do) | 경기도 오산시 | [15097803](https://www.data.go.kr/catalog/15097803/fileData.json) | 2026-09-21 | 220 | 220 | 2026-08-25 | [경로](https://api.odcloud.kr/api/15097803/v1/uddi:77c9af5a-5240-4ebc-8ad8-e37aaf529321) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [대형폐기물 수거업체](https://www.data.go.kr/data/15097809/fileData.do) | 경기도 오산시 | [15097809](https://www.data.go.kr/catalog/15097809/fileData.json) | 2026-09-10 | 5 | 5 | — | [경로](https://api.odcloud.kr/api/15097809/v1/uddi:a152bc17-ac45-497d-b23f-f55e0624e662) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [착한가격업소](https://www.data.go.kr/data/3082153/fileData.do) | 경기도 오산시 | [3082153](https://www.data.go.kr/catalog/3082153/fileData.json) | 2026-10-13 | 35 | 35 | 2026-10-13 | [경로](https://api.odcloud.kr/api/3082153/v1/uddi:73550604-10c9-4530-a2b4-e10c5e6db861) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [공영주차장](https://www.data.go.kr/data/15139670/fileData.do) | 오산도시공사 | [15139670](https://www.data.go.kr/catalog/15139670/fileData.json) | 2026-05-06 | 24 | 24 | 2026-05-06 | [경로](https://api.odcloud.kr/api/15139670/v1/uddi:be863eef-2328-4200-8454-fa3e93e75b87) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [의류수거함](https://www.data.go.kr/data/15127124/fileData.do) | 경기도 오산시 | [15127124](https://www.data.go.kr/catalog/15127124/fileData.json) | 2025-03-17 | 814 | 814 | 2025-03-01 | [경로](https://api.odcloud.kr/api/15127124/v1/uddi:bc8eb523-756f-4d54-a81f-bb36890de9dc) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [반려동물 배변봉투함](https://www.data.go.kr/data/15142404/fileData.do) | 경기도 오산시 | [15142404](https://www.data.go.kr/catalog/15142404/fileData.json) | 2026-03-13 | 19 | 19 | 2026-03-12 | [경로](https://api.odcloud.kr/api/15142404/v1/uddi:0f9f25a4-0be3-4024-8361-c7db5f0a8771) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [복지시설](https://www.data.go.kr/data/3072088/fileData.do) | 경기도 오산시 | [3072088](https://www.data.go.kr/catalog/3072088/fileData.json) | 2026-06-02 | 4 | 4 | 2026-06-02 | [경로](https://api.odcloud.kr/api/3072088/v1/uddi:6aee0e26-332c-427e-b80b-913069b13c28) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [실내 놀이터](https://www.data.go.kr/data/15128240/fileData.do) | 경기도 오산시 | [15128240](https://www.data.go.kr/catalog/15128240/fileData.json) | 2026-12-07 | 28 | 28 | 2026-12-07 | [경로](https://api.odcloud.kr/api/15128240/v1/uddi:9ac5a676-dd7e-43a0-b767-afb988557a5f) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [체육시설](https://www.data.go.kr/data/15033610/fileData.do) | 경기도 오산시 | [15033610](https://www.data.go.kr/catalog/15033610/fileData.json) | 2026-11-27 | 352 | 352 | 2026-11-27 | [경로](https://api.odcloud.kr/api/15033610/v1/uddi:1d5e1fb2-6834-4fe6-a122-bd88ce943dc0) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [병원·의원](https://www.data.go.kr/data/15131101/fileData.do) | 경기도 오산시 | [15131101](https://www.data.go.kr/catalog/15131101/fileData.json) | 2026-01-16 | 254 | 254 | 2026-01-16 | [경로](https://api.odcloud.kr/api/15131101/v1/uddi:8c91d81d-490f-44a0-aa25-d3bf777f55c8) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [오산·원동초 강습표(2020년)](https://www.data.go.kr/data/15004587/fileData.do) | 오산도시공사 | [15004587](https://www.data.go.kr/catalog/15004587/fileData.json) | 2020-06-11 | 170 | 170 | 2020-05-08 | — | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [세교복지타운 수영 강습표(2020년)](https://www.data.go.kr/data/15034207/fileData.do) | 오산도시공사 | [15034207](https://www.data.go.kr/catalog/15034207/fileData.json) | 2020-06-11 | 19 | 19 | 2020-05-08 | — | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [오산역 유동인구](https://www.data.go.kr/data/15155301/fileData.do) | 경기도 오산시 | [15155301](https://www.data.go.kr/catalog/15155301/fileData.json) | 2026-10-29 | 294 | 294 | 2026-10-21 | [경로](https://api.odcloud.kr/api/15155301/v1/uddi:46784f45-e40e-4693-9eb6-b1cc31e92fee) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [공동주택](https://www.data.go.kr/data/3082160/fileData.do) | 경기도 오산시 | [3082160](https://www.data.go.kr/catalog/3082160/fileData.json) | 2026-10-30 | 110 | 110 | — | [경로](https://api.odcloud.kr/api/3082160/v1/uddi:9406354f-cfe4-4a50-b865-d1188035a1cb) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [지식산업센터](https://www.data.go.kr/data/15116967/fileData.do) | 경기도 오산시 | [15116967](https://www.data.go.kr/catalog/15116967/fileData.json) | 2026-12-01 | 3 | 3 | 2026-11-30 | [경로](https://api.odcloud.kr/api/15116967/v1/uddi:04572b6d-5f21-4fb6-8584-eb09562abf6f) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [도로 굴착허가](https://www.data.go.kr/data/15085140/fileData.do) | 경기도 오산시 | [15085140](https://www.data.go.kr/catalog/15085140/fileData.json) | 2025-06-25 | 8 | 8 | — | [경로](https://api.odcloud.kr/api/15085140/v1/uddi:c0b93c88-f7af-490a-88cd-fa38762792af) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [실내공기질 관리시설](https://www.data.go.kr/data/15152164/fileData.do) | 경기도 오산시 | [15152164](https://www.data.go.kr/catalog/15152164/fileData.json) | 2026-10-28 | 121 | 121 | 2026-10-26 | [경로](https://api.odcloud.kr/api/15152164/v1/uddi:bbaad85f-1800-4744-93d6-9e4fcc9ec1ac) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [등록 공장](https://www.data.go.kr/data/15033599/fileData.do) | 경기도 오산시 | [15033599](https://www.data.go.kr/catalog/15033599/fileData.json) | 2026-07-14 | 381 | 0 | — | [경로](https://api.odcloud.kr/api/15033599/v1/uddi:aab4225f-5a24-44ad-a4c1-eb095df7ebc2) | [제1유형](https://www.kogl.or.kr/info/licenseType1.do) |
| [통신판매업체](https://www.data.go.kr/data/15085719/fileData.do) | 경기도 오산시 | [15085719](https://www.data.go.kr/catalog/15085719/fileData.json) | 2025-12-24 | 5421 | 0 | — | [경로](https://api.odcloud.kr/api/15085719/v1/uddi:fe3f533c-42e3-4197-a163-a3881193caf5) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [주정차 단속](https://www.data.go.kr/data/15125239/fileData.do) | 경기도 오산시 | [15125239](https://www.data.go.kr/catalog/15125239/fileData.json) | 2026-02-03 | 81639 | 0 | — | [경로](https://api.odcloud.kr/api/15125239/v1/uddi:bb9b6f75-9a76-4554-a0ec-abff67ad1865) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [폐기물 요금표(2020년)](https://www.data.go.kr/data/15024724/fileData.do) | 오산도시공사 | [15024724](https://www.data.go.kr/catalog/15024724/fileData.json) | 2020-06-11 | 88 | 0 | — | — | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [액화석유가스](https://www.data.go.kr/data/15033608/fileData.do) | 경기도 오산시 | [15033608](https://www.data.go.kr/catalog/15033608/fileData.json) | 2026-06-18 | 16 | 0 | — | [경로](https://api.odcloud.kr/api/15033608/v1/uddi:473c156f-6cf9-4a5e-9622-dde2edca6519) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [공중위생업소](https://www.data.go.kr/data/15033607/fileData.do) | 경기도 오산시 | [15033607](https://www.data.go.kr/catalog/15033607/fileData.json) | 2026-12-04 | 1112 | 0 | — | [경로](https://api.odcloud.kr/api/15033607/v1/uddi:866e388f-f83c-4994-ac3c-8f6f003ff962) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [부동산 중개업소](https://www.data.go.kr/data/3063140/fileData.do) | 경기도 오산시 | [3063140](https://www.data.go.kr/catalog/3063140/fileData.json) | 2026-08-31 | 419 | 0 | — | [경로](https://api.odcloud.kr/api/3063140/v1/uddi:8cb36a67-b472-4d59-92af-f70b6533963d) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [부서별 문자 발송](https://www.data.go.kr/data/15049971/fileData.do) | 경기도 오산시 | [15049971](https://www.data.go.kr/catalog/15049971/fileData.json) | 2026-07-03 | 145 | 0 | — | [경로](https://api.odcloud.kr/api/15049971/v1/uddi:bbd596f6-ddae-41d4-9c8c-be8d95ebbcba) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [고압가스](https://www.data.go.kr/data/15083479/fileData.do) | 경기도 오산시 | [15083479](https://www.data.go.kr/catalog/15083479/fileData.json) | 2026-06-18 | 103 | 0 | — | [경로](https://api.odcloud.kr/api/15083479/v1/uddi:fd617ee2-723e-48cc-b54c-9873f0b85eb9) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [기초생활수급 통계](https://www.data.go.kr/data/15124327/fileData.do) | 경기도 오산시 | [15124327](https://www.data.go.kr/catalog/15124327/fileData.json) | 2026-12-04 | 856 | 0 | — | [경로](https://api.odcloud.kr/api/15124327/v1/uddi:4098570d-3497-4da3-8086-e9c0163c2c0f) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [국제물류주선업](https://www.data.go.kr/data/15102090/fileData.do) | 경기도 오산시 | [15102090](https://www.data.go.kr/catalog/15102090/fileData.json) | 2026-07-27 | 6 | 0 | — | [경로](https://api.odcloud.kr/api/15102090/v1/uddi:0af37278-1dd5-4d6c-80c4-882a29daf17e) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [기계설비 성능점검](https://www.data.go.kr/data/15124641/fileData.do) | 경기도 오산시 | [15124641](https://www.data.go.kr/catalog/15124641/fileData.json) | 2026-10-28 | 164 | 0 | — | [경로](https://api.odcloud.kr/api/15124641/v1/uddi:0e26c1d8-2389-4938-8a51-b61ec310ca22) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [함께온 스마트온 모니터링](https://www.data.go.kr/data/15167884/fileData.do) | 경기도 오산시 | [15167884](https://www.data.go.kr/catalog/15167884/fileData.json) | 2026-09-30 | 37421 | 0 | — | [경로](https://api.odcloud.kr/api/15167884/v1/uddi:7f5b135b-0ee8-4c9d-ba98-b0f11d20e2e9) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [지방세 비과세·감면](https://www.data.go.kr/data/15159168/fileData.do) | 경기도 오산시 | [15159168](https://www.data.go.kr/catalog/15159168/fileData.json) | 2026-04-23 | 349 | 0 | — | [경로](https://api.odcloud.kr/api/15159168/v1/uddi:268ebf24-c645-4817-9e00-c5991cd2b94f) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |
| [사물인터넷 중계기](https://www.data.go.kr/data/15178010/fileData.do) | 경기도 오산시 | [15178010](https://www.data.go.kr/catalog/15178010/fileData.json) | 2026-10-30 | 50 | 0 | — | [경로](https://api.odcloud.kr/api/15178010/v1/uddi:2b72e2bf-edb2-4e62-953e-ab8987a6cb4d) | [제한 없음](https://www.data.go.kr/ugs/selectPortalPolicyView.do) |

### 주소와 행정동 재검토

[대조 결과](../src/lib/map/facility-review.json) · 2027-01-01 확인. [도로명주소 한글](https://business.juso.go.kr/jst/jstAddressCuration) 2026-11 오산시 10447개 주소와 [공장등록 API](https://www.data.go.kr/data/15057023/openapi.do) 2025-12-31 기준 364행을 사용했다. [재현 절차](map-data.md#district-review)를 따른다.

- 원장 행정동과 지도 경계 불일치 127곳. 주소가 경계와 같은 곳 122곳, 원장과 같은 곳 5곳. 경계 밖 보관 자료 1곳.
- 대상 1069곳 중 주소 일치 1062곳. 주소 대조 보류 7곳. 경기도 공장등록 명칭·주소·지점 대조 178곳.
- 교정 적용 239행 중 행정동 변경 124곳, 공장 위치 91곳, 주소록 대표점 41곳. 행정동과 위치 집계는 중복될 수 있다. 경계와 다른 주소 기준 표기 2곳.

## 실행 설정의 참조 위치

값과 등록 상태는 읽지 않는다. 사용처와 장애 시 동작은 [운영 설명](architecture.md)에서 확인한다.

| 이름 | 참조 파일 |
|---|---|
| `AIRKOREA_API_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) |
| `CAMERA_CACHE` | [relay/src/index.ts](../relay/src/index.ts) |
| `CRON_SECRET` | [src/app/api/data-refresh/route.ts](../src/app/api/data-refresh/route.ts) |
| `DATABASE_URL` | [src/app/api/data-refresh/route.ts](../src/app/api/data-refresh/route.ts) · [src/app/api/usage/route.ts](../src/app/api/usage/route.ts) · [src/lib/community-mode.ts](../src/lib/community-mode.ts) · [src/lib/db.ts](../src/lib/db.ts) · [src/lib/live/its.ts](../src/lib/live/its.ts) · [src/lib/live/jobaba.ts](../src/lib/live/jobaba.ts) · [src/lib/live/local-refresh.ts](../src/lib/live/local-refresh.ts) · [src/lib/live/medical-snapshot.ts](../src/lib/live/medical-snapshot.ts) · [src/lib/live/places.ts](../src/lib/live/places.ts) · [src/lib/live/provider-request.ts](../src/lib/live/provider-request.ts) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [scripts/migrate.mjs](../scripts/migrate.mjs) |
| `DATABASE_URL_UNPOOLED` | [scripts/migrate.mjs](../scripts/migrate.mjs) |
| `DATA_GO_KR_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [relay/src/gbis.ts](../relay/src/gbis.ts) · [relay/src/index.ts](../relay/src/index.ts) · [relay/src/public-readings.ts](../relay/src/public-readings.ts) · [relay/src/tago.ts](../relay/src/tago.ts) |
| `DATA_PROXY_BASE` | [src/lib/live/its.ts](../src/lib/live/its.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) |
| `ESHARE_API_KEY` | [scripts/refresh-osan-rentals.mjs](../scripts/refresh-osan-rentals.mjs) |
| `ESHARE_DETAIL_API_KEY` | [scripts/refresh-osan-rentals.mjs](../scripts/refresh-osan-rentals.mjs) |
| `ESHARE_LIST_API_KEY` | [scripts/refresh-osan-rentals.mjs](../scripts/refresh-osan-rentals.mjs) |
| `GBIS_API_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) |
| `GBIS_CACHE` | [relay/src/index.ts](../relay/src/index.ts) |
| `GG_OPENAPI_KEY` | [src/lib/live/jobaba.ts](../src/lib/live/jobaba.ts) · [src/lib/live/osaek-feed.ts](../src/lib/live/osaek-feed.ts) · [scripts/build-facility-districts.py](../scripts/build-facility-districts.py) · [scripts/build-osaek-pay.mjs](../scripts/build-osaek-pay.mjs) · [scripts/import-academies.mjs](../scripts/import-academies.mjs) · [scripts/import-osaek-directory.mjs](../scripts/import-osaek-directory.mjs) |
| `HRFCO_API_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [relay/src/hrfco.ts](../relay/src/hrfco.ts) |
| `HRFCO_CACHE` | [relay/src/hrfco.ts](../relay/src/hrfco.ts) · [relay/src/index.ts](../relay/src/index.ts) |
| `ITS_API_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [relay/src/traffic-cameras.ts](../relay/src/traffic-cameras.ts) |
| `ITS_CACHE` | [relay/src/index.ts](../relay/src/index.ts) |
| `ITS_CCTV_API_KEY` | [src/lib/live/cameras.ts](../src/lib/live/cameras.ts) · [relay/src/traffic-cameras.ts](../relay/src/traffic-cameras.ts) |
| `ITS_CCTV_APPROVED_AT` | [relay/src/traffic-cameras.ts](../relay/src/traffic-cameras.ts) |
| `ITS_EVENTS_MONTHLY_LIMIT` | [relay/src/its.ts](../relay/src/its.ts) |
| `ITS_TRAFFIC_MONTHLY_LIMIT` | [relay/src/its.ts](../relay/src/its.ts) |
| `KMA_APIHUB_KEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) |
| `KMA_AUTHKEY` | [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [relay/src/index.ts](../relay/src/index.ts) · [relay/src/public-readings.ts](../relay/src/public-readings.ts) |
| `NEIS_API_KEY` | [src/app/api/school-calendar/route.ts](../src/app/api/school-calendar/route.ts) · [src/app/api/school-meals/route.ts](../src/app/api/school-meals/route.ts) · [src/lib/live/academy-feed.ts](../src/lib/live/academy-feed.ts) · [src/lib/live/local-refresh.ts](../src/lib/live/local-refresh.ts) · [src/lib/live/school-classes.ts](../src/lib/live/school-classes.ts) · [scripts/import-academies.mjs](../scripts/import-academies.mjs) · [scripts/import-school-directory.mjs](../scripts/import-school-directory.mjs) |
| `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY` | [src/lib/kakao-navi.ts](../src/lib/kakao-navi.ts) |
| `NEXT_PUBLIC_OSAN_AD_HOSTING` | [src/components/ReviewedAdSlot.tsx](../src/components/ReviewedAdSlot.tsx) |
| `NEXT_PUBLIC_OSAN_AD_RELEASE` | [src/components/ReviewedAdSlot.tsx](../src/components/ReviewedAdSlot.tsx) |
| `NEXT_PUBLIC_OSAN_AD_WEATHER` | [src/components/ReviewedAdSlot.tsx](../src/components/ReviewedAdSlot.tsx) |
| `NODE_ENV` | [src/components/ReviewedAdSlot.tsx](../src/components/ReviewedAdSlot.tsx) · [src/lib/community-mode.ts](../src/lib/community-mode.ts) · [src/lib/community-policy.ts](../src/lib/community-policy.ts) · [src/lib/db.ts](../src/lib/db.ts) · [src/lib/incoming.ts](../src/lib/incoming.ts) · [src/lib/visitor.ts](../src/lib/visitor.ts) |
| `ODCLOUD_SERVICE_KEY` | [src/lib/live/benefits.ts](../src/lib/live/benefits.ts) · [scripts/osan_catalog.py](../scripts/osan_catalog.py) |
| `OSAN_DB_VERIFY_ONLY` | [scripts/migrate.mjs](../scripts/migrate.mjs) |
| `OSAN_DISABLE_LIVE_BUSES` | [src/lib/live/buses.ts](../src/lib/live/buses.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) |
| `OSAN_ENABLE_COMMUNITY` | [src/lib/community-mode.ts](../src/lib/community-mode.ts) |
| `OSAN_LIVE_BUSES` | [src/lib/live/buses.ts](../src/lib/live/buses.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) |
| `OSAN_RELAY_TOKEN` | [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) · [relay/src/index.ts](../relay/src/index.ts) |
| `OSAN_REVIEW_TOKEN` | [src/lib/community-mode.ts](../src/lib/community-mode.ts) · [src/lib/moderation.ts](../src/lib/moderation.ts) |
| `OSAN_SAFETY_RELAY_ENABLED` | [src/lib/live/safety-relay.ts](../src/lib/live/safety-relay.ts) |
| `OSAN_USAGE_REPORT_SHA256` | [src/app/api/usage/route.ts](../src/app/api/usage/route.ts) |
| `PATH` | [scripts/prepare-web-release.py](../scripts/prepare-web-release.py) |
| `PUBLIC_READINGS_CACHE` | [relay/src/index.ts](../relay/src/index.ts) |
| `RATE_LIMITER` | [relay/src/index.ts](../relay/src/index.ts) |
| `SAFEKOREA_API_KEY` | [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `SAFEKOREA_APPROVED_DAILY` | [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `SAFEKOREA_CACHE` | [relay/src/index.ts](../relay/src/index.ts) · [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `SAFEKOREA_COST` | [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `SAFEKOREA_DAILY_CAP` | [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `SAFEKOREA_ENABLED` | [relay/src/safekorea.ts](../relay/src/safekorea.ts) |
| `TAGO_CACHE` | [relay/src/index.ts](../relay/src/index.ts) |
| `VERCEL` | [src/app/api/data-refresh/route.ts](../src/app/api/data-refresh/route.ts) · [src/lib/live/cameras.ts](../src/lib/live/cameras.ts) · [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [src/lib/live/medical-snapshot.ts](../src/lib/live/medical-snapshot.ts) · [src/lib/live/places.ts](../src/lib/live/places.ts) · [src/lib/live/provider-request.ts](../src/lib/live/provider-request.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) · [src/lib/request-budget.ts](../src/lib/request-budget.ts) |
| `VERCEL_ENV` | [src/app/api/data-refresh/route.ts](../src/app/api/data-refresh/route.ts) · [src/app/api/usage/route.ts](../src/app/api/usage/route.ts) · [src/lib/live/benefits.ts](../src/lib/live/benefits.ts) · [src/lib/live/cameras.ts](../src/lib/live/cameras.ts) · [src/lib/live/its.ts](../src/lib/live/its.ts) · [src/lib/live/jobaba.ts](../src/lib/live/jobaba.ts) · [src/lib/live/keys.ts](../src/lib/live/keys.ts) · [src/lib/live/medical-snapshot.ts](../src/lib/live/medical-snapshot.ts) · [src/lib/live/places.ts](../src/lib/live/places.ts) · [src/lib/live/provider-request.ts](../src/lib/live/provider-request.ts) · [src/lib/live/proxy.ts](../src/lib/live/proxy.ts) · [src/lib/live/public-directory.ts](../src/lib/live/public-directory.ts) |
| `YOUTUBE_DATA_API_KEY` | [src/app/api/place-videos/players/route.ts](../src/app/api/place-videos/players/route.ts) · [src/lib/live/place-videos.ts](../src/lib/live/place-videos.ts) |
