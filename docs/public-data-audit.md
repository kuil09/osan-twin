# 오산 트윈 공공데이터포털 검토

2027년 1월 2일 한국시간 조회. [이슈 #184](https://github.com/kuil09/osan-twin/issues/184)에 미해결 범위를 이어서 기록한다. [도입 판단 25건](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/decisions.psv)에 판단별 원문 ID, 주민 동선, 오산 근거, 시점, 갱신 제안과 제한을 적었다. [선별 규칙](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/screen.py)에 시청 29건·도시공사 4건·화성오산교육지원청 3건의 개별 판단이 있다. [건수와 해시](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/baseline.json) 및 [결과 파일 읽는 법](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/guide.md)을 함께 확인한다.

이 조사는 목록 단위의 선별과 우선 후보의 원문 검증이다. 검색서비스에 명세된 세 유형의 목록 ID를 모두 대조했다. **연계 원장과 최신 표준 발행기관 명부는 일부만 확보했다.** 포털의 모든 파일 본문을 검토했거나 모든 API를 호출했다고 해석할 수 없다. 운영에서 [마대 규격을 정정](https://github.com/kuil09/osan-twin/commit/0f24e61)하고 [심평원 시설](https://github.com/kuil09/osan-twin/commit/2527201)과 [과거 충전소 기록](https://github.com/kuil09/osan-twin/commit/dcd267a)의 파일 출처를 보완했다. 제안한 새 기능은 도입 결정 전 단계다.

## 먼저 검증할 7가지

| 제안과 공식 원문 | 지역 근거 | 적용 범위와 조건 |
|---|---|---|
| [서류별 무인민원발급기](https://www.data.go.kr/data/15076764/fileData.do) | 사용 상태 21대, 18개 주소. 등기사항 12대, 공휴일 시간 18대. 2026년 12월 행별 갱신 | 우리집에서 서류·요일을 선택해 방문 가능 기기를 좁힌다. 같은 건물의 기기는 묶고 출입·층·휴일을 재확인한다. |
| [민방위 대피시설](https://www.data.go.kr/data/15044951/fileData.do) | 사용중으로 등록된 지하 시설 71곳, 관리번호와 시내 좌표 각 71개 | 재난 종류에 맞춰 공식 조회와 주소·지하 위치를 함께 안내한다. 지진 옥외대피장소와 분리하고, 실시간 개방이나 수용 가능 인원을 추정하지 않는다. |
| [전동휠체어 급속충전기](https://www.data.go.kr/data/15034533/standard.do) | 24행 23좌표. 토·공휴일 시작과 종료가 모두 자정인 21행 | 건물과 역 상세에서 충전 위치·이동지원 창구를 함께 표시한다. 평일과 휴일을 분리하고 자정 중복은 운영 판정에서 제외한다. |
| [결빙 취약 구간](https://www.data.go.kr/data/15067396/fileData.do)과 [제설함](https://www.data.go.kr/data/15114125/standard.do) | 11구간 끝점 22개 중 도로·경계 거리 대조를 통과한 고유 지점 19개. 제설함 105행 86좌표 | 강설·한파 때 아침 출발에서 과거 취약 지점을 안내한다. 중간 형상·실시간 결빙·제설제 재고를 만들지 않는다. |
| [옐로카펫](https://www.data.go.kr/data/15139216/standard.do) | 25개. [횡단보도](https://www.data.go.kr/data/15028201/standard.do)와 같은 좌표 19개, 30m 이내 23개 | 학교 선택 시 해당 구간의 바닥 표시만 강조한다. 전국 횡단보도 파일은 5만 행 상한에 닿았다. |
| [지역아동센터](https://www.data.go.kr/data/15129438/standard.do) | 시내 좌표 9개, 2026-08-20 기준 | 학교 근처 돌봄 문의처로 연결한다. 기존 복지시설과 병합하고 대상·정원·즉시 입소를 단정하지 않는다. |
| [자동차 검사소](https://www.data.go.kr/data/15021107/standard.do) | 민간 정기검사 9곳, 기존 상점과 동명 5곳 | 검사 종류와 문의처를 제공한다. 상호·주소, 허용 차종 확인 후 연결한다. |

지도 전체에 상시 아이콘을 늘리기보다 고정 장소, 시설 상세, 상황별 안내에서 필요한 정보만 연다. 공개 파일로 가능한 항목은 지역별로 한 번 검증한 버전을 제공한다. 방문자마다 공공 API를 호출하지 않는다. 하루 1회 같은 주기는 제안이며 실제 사용 한도와 공급자 변동 주기를 대조한 후 결정한다. 실시간 관측을 요구하는 항목에 오래된 파일을 사용하지 않는다.

### 추가 시범·대조 후보

- [광역버스 잔여 좌석 이력](https://www.data.go.kr/data/282126/linkedData.do)에는 오산 9개 노선이 명시된다. [경기데이터드림](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=95606815F8ACB218240439711375&infSeq=1)의 실제 월별 파일과 가공·재표시 범위 대조가 남았다. 같은 제목의 [파일데이터 15178764](https://www.data.go.kr/data/15178764/fileData.do)는 수시 1회성, 공공누리 제1유형이다. 연계자료와 같은 배포판인지는 알 수 없다. 허락을 받으면 고정한 정류장별로 진행 방향, 노선, 요일과 시간대를 나눠 잔여 좌석 분포와 표본 수를 제공한다. 차량 ID나 개인 이동기록은 배포하지 않는다.
- [공중화장실](https://www.data.go.kr/data/15075531/fileData.do)의 158행 중 개방 후보 151행에 기저귀교환대 56행, 어린이용 대변기 27행, 장애인용 대변기 87행이 있다. 세 집단은 겹친다. 좌표가 없어 주소·출입구 대조가 필요하다. [그늘막](https://www.data.go.kr/data/15129447/standard.do) 497행 중 시 경계 밖 5행과 경계 안 30m 이내 6행은 보류한다. 30m는 이번 조사의 보수적인 비교 거리다.
- [안전상비의약품 판매업소](https://www.data.go.kr/data/15045034/fileData.do)는 영업 등록 215행 중 건물과 대조한 157행·156지점부터 확인한다. 재고나 현재 영업 여부는 판단할 수 없다. [안전비상벨](https://www.data.go.kr/data/15075539/fileData.do) 28행의 점검일은 2023~2026년에 걸쳐 있다.
- [공공시설 개방정보](https://www.data.go.kr/data/15013117/standard.do) 22행은 주소 17개다. 공식 대관 중단과 승인 조건을 우선한다. [와이파이](https://www.data.go.kr/data/15075537/fileData.do) 132행 중 131행이 지도 경계 안이지만 기준일은 2025-06-25다.
- [급수시설](https://www.data.go.kr/data/15044950/fileData.do)은 사용중 24행, 사용중지 26행이다. 좌표계와 공급 상태를 확인해야 하며 음용 가능 여부는 수록되지 않았다. [가로수길](https://www.data.go.kr/data/15021145/standard.do)은 시내 좌표를 포함한 8행 중 오산시 관리 6구간만 검토한다.
- [충전소](https://www.data.go.kr/data/15102458/fileData.do) 16곳 중 충전기 상세와 연결되는 곳은 5곳이다. [무더위쉼터](https://www.data.go.kr/data/15138456/openapi.do)는 [원기관](https://safetydata.go.kr/disaster-data/view?dataSn=1338)의 이용허락 안내가 달라 재표시를 보류했다. [자동심장충격기](https://www.data.go.kr/data/15000652/openapi.do)는 현행 설치 층과 출입 조건을 확인해야 한다.

### 반영하면 오해가 생기는 자료

- [도로사용허가](https://www.data.go.kr/data/15139220/standard.do) 303행 모두 2025년 허가이며 착공·준공일과 좌표가 없다. [평생학습](https://www.data.go.kr/data/15013110/standard.do) 701행의 최종 접수 종료일은 2026-12-21이다. 현재 공사나 현재 모집으로 분류하지 않는다.
- [종량제봉투 판매소](https://www.data.go.kr/data/15114144/standard.do) 595행 중 시 밖 32행, 시 안 경계 30m 이내 1행이다. 건물 대조가 가능한 510행의 거리 차이 중앙값은 478.83m로 기존 검증 좌표 171개를 유지한다. [가격표](https://www.data.go.kr/data/15025538/standard.do) 4행의 유효한 18개 규격 중 1,500원 마대만 과거 앱과 달랐다. 2026-08-25 제공 표준을 근거로 20L로 고쳤다. 시청 별도 안내 페이지는 재열람할 수 없었다.
- [사고다발지역](https://www.data.go.kr/data/15029185/standard.do) 55행은 기존 앱의 61행 중 55행과 9가지 항목이 일치했다. 2012~2024년의 사고를 실시간 위험도로 바꾸지 않는다. [치매센터](https://www.data.go.kr/data/15021138/standard.do) 본소는 기존 자료와 중복이다. 분소와 연락처를 별도 확인한다.

## 이용 조건과 연계자료 중복

[검토 도구](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/conditions.py)는 개별 원문, 검색 응답, 월간 배포본을 나란히 보존한다. [공공데이터포털 이용정책](https://www.data.go.kr/ugs/selectPortalPolicyView.do)과 개별 기관의 제공 조건을 함께 확인한다. 무료 표기는 수수료에 관한 정보다.

- 파일·API·표준 ID 103,885개 중 검색 응답에 제한 없음으로 표기된 98,777개를 월간 목록과 대조했다. 그중 3,752건(파일 3,588·API 164)은 11월 목록에 비영리, 상업적 이용금지, 변경금지 등의 조건이 있었다. 별도로 6,704건(파일 6,486·API 218)에는 제1유형이 적혀 있었다. 이 중 7건은 제3자 표시도 있다. 두 시점의 차이만으로 실제 권리가 바뀌었다고 단정하지 않는다.
- `36_권리표기대조.csv`는 기존 근거, 제안과 연관 자료, 지역 발행처, 대조용 목록에서 고른 129건이다. 개별 고지에 제한 없음 95건, 제1유형 7건, 제3자 권리와 제1·3유형 병기 3건, 표준에서 조건명 공란 24건이다. 공란은 각 기관 배포판과 대조한다. 검색과 월간 표기가 모두 제한 없음이었던 [GIS건물통합정보](https://www.data.go.kr/data/15123970/openapi.do)도 개별 고지에 제1유형을 명시한다.
- [현재 적용한 조건](license-audit.md)을 확인한다. 시청 기업체 현황·심평원 병의원 및 약국 현황·국토부 CCTV는 개별 원문이 모두 제1유형이다. 2020년 충전소 과거 자료에는 현행 고지와 당시 배포 조건을 구별한다.
- `37_경기연계명칭대조.csv`는 연계 응답에서 제공처 호스트가 `data.gg.go.kr`인 2,123개 조합 전부를 대조했다. [경기데이터드림 서비스 목록](https://www.data.go.kr/data/15148290/openapi.do) 자체의 최신 전체 건수와 구별한다. 경기도 명의의 파일 962건·API 838건과 제목을 비교했다. 앞의 ‘경기도’와 일부 구분자·공백을 정리하면 1,301건은 후보가 하나, 24건은 복수, 798건은 같은 제목이 없다. 연도, 자료 버전, 원문, 이용 허락이 다를 수 있어 병합하지 않는다. [체험관 공휴일 파일](https://www.data.go.kr/data/15149332/fileData.do)처럼 비슷한 이름도 따로 표시했다. 이번 확인에서 경기도의 독립 목록 API는 접근 제한 안내를 반환해 대조에 포함하지 않았다.

## 조사 설계와 재현

| 출처 | 사용한 값 | 제한 |
|---|---|---|
| [포털 화면](https://www.data.go.kr/tcs/dss/selectDataSetList.do) | 파일 91,212, API 12,189, 표준 300종의 기관 등 13,089행, 연계 261,436. 합계 377,926 | 화면과 API의 집계 기준시각이 같다는 근거가 없다. |
| [검색서비스](https://www.data.go.kr/data/15160586/openapi.do) | 파일 91,329, API 12,255, 표준 301. 응답 합계와 세 유형 고유 ID 합계가 103,885로 일치 | [전국영재교육기관](https://www.data.go.kr/data/15180130/standard.do)은 [전용 내려받기](https://www.data.go.kr/download/columList.json?pk=15180130&ext=JSON) 0행이다. 표준 300종과 따로 기록했다. |
| [월간 목록](https://www.data.go.kr/data/15062804/fileData.do) | 2026-11-30 기준 103,410건. 파일 91,003, API 12,107, 표준 300 | 검색에만 443·189·1, 11월에만 117·41·0. 등장·소실을 신규·폐지로 확정하지 않는다. |
| [기관 메타정보](https://www.data.go.kr/data/15121937/fileData.do) | 2026-07-03 표준 12,428행, 표준·기관 코드 12,418개 쌍, 오산시 코드 4000000의 62종 | 화면 13,089행을 7월 것으로 대체하지 않는다. 실제 통합 파일에서 발견한 16,226개 쌍과 비교했다. |
| [제공 표준 현황](https://mois.go.kr/frt/sub/a06/b02/openData_3/screen.do) | [20차 전문](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003528776&fileDetailSn=1&insertDataPrcus=N)과 [요약](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003528776&fileDetailSn=2&insertDataPrcus=N) 300종, 항목 6,555개 | 142·296·297·300번의 갱신주기가 달라 전문 우선. 지역화폐 가맹점도 그중 하나다. |
| 연계 검색 응답 | 수정월 합계 269,025, 발행기관·제목·제공처 URL 기준 153,620개 조합. 차이 115,405 | 문서에 열거된 유형은 FILE·API·STD다. 관측된 LINKED 유형의 원장 공개 여부는 미확정이다. |

검색 결과와 월간 자료 월을 분리하고 발행기관·분류·키워드·설명·항목명에서 단서를 찾았다. 지역과 주제 선별은 [screen.py](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/screen.py)의 휴리스틱이다. 명칭만으로는 오산 수록, 권리, 비용, 접근 가능 여부를 판단할 수 없다. ID가 있는 자료는 자료 유형을 함께 대조한다. 파일·API의 링크형 제공과 독립 연계자료는 서로 다른 분류다.

표준 통합 파일 대조 결과는 226종 2,110,580행이다. 11종은 0행, 18종은 5만 행 상한에 닿았다. 다른 74종은 기관 링크다. 102종 11,464행은 시군구명·주소가 명시적이고 충돌하지 않은 1차 결과다. 좌표는 [오산 8개 행정동](../src/lib/map/district-boundaries.json) 경계와 별도 검증했다. 제공기관만 일치한 43행, 소재 충돌 42행, 좌표만 일치한 63행을 이 수치에서 제외했다. 63행 중 사고 55행, 가로수길 6행은 별도로 위치명과 관리 주체를 확인했다. 기관코드만으로 위치를 추정하지 않는다.

### 검색서비스 한계

- 기본 목록은 `dataType`, `page`, `size`, `sort=updtDt`, `sortOrder=DESC` 기준이다. 5천 건씩 조회한 파일 경계의 15088130 중복을 발견해, 경계 주변을 999건 등 다른 크기로 겹쳐 받아 15062442를 복구했다. 응답 합계와 고유 ID 수를 맞춘 뒤 11월 기준표와 비교했다.
- 연계의 전체는 2026년 각 월과 그 전후 기간을 `gte`, `lt`로 나눴다. 광주광역시 빅데이터 통합플랫폼의 16개 분류 합계 164,313 중 수신 조합 64,988, 한국법제연구원 64,602 중 64,602, 나머지 40,110 중 24,030이다. 조회 한도 준수를 위해 실행할 때마다 이 과거 질의들을 재전송하지 않는다.
- 포털 ID가 없는 연계 응답을 서로 겹치는 조회에서 합쳤다. 세 값의 JSON 배열을 UTF-8로 인코딩해 만든 SHA-256 앞 26자리는 이 자료 안에서만 쓰는 비교키다. 별도 원문 18개 중 15개는 세 값이 일치했다. [79899](https://www.data.go.kr/data/79899/linkedData.do), [160723](https://www.data.go.kr/data/160723/linkedData.do), [252477](https://www.data.go.kr/data/252477/linkedData.do)는 원문만 확인했고 합계에서 뺐다.
- 1,200회 중 정상 943회, 오류 코드 04는 257회였다. 오류 중 1회는 비JSON 응답으로 코드만 기록했다. HTTP 200이어도 본문의 오류를 검사해야 한다. 단일 행 요청에서도 같은 코드가 나와 빈 페이지로 처리하지 않았다. [목록조회서비스](https://www.data.go.kr/data/15077093/openapi.do)는 파일·API 중심이며 [제공표준 조회](https://www.data.go.kr/data/15156266/openapi.do)는 표준의 정의를 제공한다. 두 서비스에서 별도 연계 원장을 확인하지 못했다.
- [제공신청 문안](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/request.txt)은 초안이다. [정부 제공신청](https://www.data.go.kr/tcs/dor/insertDataOfferReqstProcssView.do)을 통해 목록 ID와 기준시각이 있는 자료를 받으면 공개 ID 기준으로 누락과 같은 조합의 중복을 분리해 이슈를 갱신한다. 이 차이에는 동일한 조합의 중복이 포함될 수 있다.

### 실행 방법

조사 도구는 [tools/portal-review](https://github.com/kuil09/osan-twin/tree/main/tools/portal-review)에 있다. 앱의 JS·API 경로, 빌드와 분리했다. 입력 보관본은 작업 기기의 `~/Library/Application Support/osan-twin/reviews/20270102-public-data/inputs`에 있다. 공개 배포본의 취득 조건이 제각각이므로 원본·대량 목록·엑셀과 검토용 HTML은 Git 및 웹 배포 대상에서 제외한다. 목록 검토에 대한 계정의 개별 승인을 실제 서비스의 데이터 활용 승인으로 확장하지 않는다.

- `portal-main/search`에는 매개변수와 해시만 남긴 `activity.ndjson`, 응답별 `.json.gz`, `live.sqlite`, `links.sqlite`, `records.csv`가 있다. 비JSON 오류 1회는 기록만 있다. `portal-main/browse.sqlite`는 `portal-linked/15062804.csv`의 필요 열을 추린 월간 표다. 두 공식 CSV는 CP949다. 응답을 재수신하지 않고 `replay.py`로 빈 경로에 SQLite를 복원할 수 있다.
- `portal-standard`의 HWPX 두 파일, `portal-main/15121937.csv`와 월간 CSV를 `definitions.py`로 대조했다. `portal-main/allstd/reports`에는 통합 표준 조회의 지역별 집계·기준일·조각별 해시만 있다. 자료 시점의 차이를 없애려는 목적으로 과거 파일을 변경하지 않는다.
- `portal-rights/checks.json`은 기존 포털 ID 77개와 오산권 기관 36개, 후보와 연관 ID, 목록·지역 비교자료의 합집합이다. 고유 공개 ID가 없는 연계 항목은 제외한다. 오산시·도시공사 32개는 `docs/osan-releases.json`의 개별 고지를 이용하고 나머지 97개는 [공식 메타데이터 JSON 예시](https://www.data.go.kr/catalog/15051059/fileData.json)와 같은 형식의 배포 파일이다. `conditions.py`는 입력 해시, 목록키, 조건명과 원문의 수정일을 대조한다. 원자료는 `portal-rights/<목록키>.json`에 보관한다. 36번 CSV에는 판정에 사용한 각 공개 URL과 개별 해시를 남겼다.
- `portal-existing`의 기존 서비스 대조·현행 배포본·좌표·동일 업소·내용 검증은 수작업 근거도 포함한다. `portal-linked`의 개별 원문 및 보완 검증과 함께 [catalog.py](https://github.com/kuil09/osan-twin/blob/main/tools/portal-review/catalog.py)의 `EVIDENCE` 및 `linked_checks`에 입력 경로가 정의돼 있다. 같은 보관본이 없는 환경에서는 아래 단위 테스트와 공개 근거 점검부터 시작한다. 원본을 새로 받는다면 새 기준일과 별도 디렉터리를 사용한다.
- 표준 재조회는 명시한 키 하나의 공개 다운로드만 허용한다. 예시는 `python3 -B tools/portal-review/recheck.py --root "$root/inputs" --fetch 15025538 --out "$root/price-new.json"`이다. 기존 경로에 덮어쓰지 않고 반환 수, 기준일과 자료 해시를 비교한다. 고유 ID 경계, 원문 해시, 단위가 달라지면 원인 확인 뒤 버전과 검증 기준을 함께 바꾼다. 과거 판정과 새 수신분을 섞지 않는다.

```sh
root="$HOME/Library/Application Support/osan-twin/reviews/20270102-public-data"
work="$(mktemp -d)"
t=tools/portal-review
python3 -B -m unittest discover -s "$t" -p 'test_*.py'
python3 -B "$t/replay.py" --root "$root/inputs" --destination "$work/portal-main"
python3 -B "$t/catalog.py" --root "$root/inputs" --out "$work/catalog"
python3 -B "$t/publish.py" --data "$work/catalog" --out "$work/out" --excel-data "$work/report.json"
python3 -B "$t/verify.py" --data "$work/catalog" --out "$work/out"
```

`replay.py`는 새 경로에서의 원본·건수 검증이다. `catalog.py`는 보관본의 기존 SQLite를 읽기 전용으로 연다. 내보낸 `manifest.json`의 항목과 `baseline.json`을 JSON으로 비교한다. 00~37번 CSV 38개의 해시를 모두 대조한다. 실시간 API를 다시 호출하려면 해당 서비스의 별도 인증과 이용 한도가 필요하다. 인증키를 URL 로그, 예시 파일, 코드 또는 이슈에 넣지 않는다.

엑셀은 별도 Node 작업 디렉터리에 `@oai/artifact-tool`을 준비하고 `workbook.mjs`를 복사한 뒤 `node workbook.mjs <미리보기폴더> <출력.xlsx> <report.json>`으로 생성한다. `verify.py`에 `--book <출력.xlsx>`을 붙이면 저장본의 셀 오류, 집계, 필터, 고정 창을 추가 대조한다. 앱 의존성으로 설치하지 않는다.
