# 아파트와 주변 시설의 기준

2026년 12월 31일에 다시 대조했다. 시점이 다른 자료의 날짜는 각각 남긴다.

## 단지

- [오산시 공동주택 현황](https://www.data.go.kr/data/3082160/fileData.do) 2026년 6월 11일 파일에서 단지명, 동수, 세대수와 사용검사일을 읽는다. 공공데이터포털 수정일을 현황 기준일로 쓰지 않는다. 이번 대조 대상은 이 명부의 110단지다.
- [국토교통부 건축물대장](https://www.data.go.kr/data/15044720/fileData.do) 2026년 11월 표제부에서 오산시 주거동의 도로명, 본번과 부번, 법정동, 지번, 동수와 승인일을 대조한다. 건축물대장 사용승인일을 상세에 쓴다. 시 명부 사용검사일이 다른 오산원동한양수자인, 호반써밋라테라스, 세교2 SK뷰 1차와 하우스토리더센트럴은 inspection_date 에 원래 날짜도 보존한다. 하우스토리더센트럴 2개 동 192세대의 승인일 2025-06-11은 [K-apt](https://www.k-apt.go.kr/cmmn/introMmentPop.do?bjdCode=41&searchOccuDate=202610&upYn=Y)에서도 대조했다.
- 주거동에 맞춰 가수주공은 가수1로 13, 청구는 남부대로 330-14, 우남퍼스트빌은 궐리사로29번길 13으로 바꾸었다. 오산센트럴푸르지오와 운암주공3단지는 법정동이 부산동이고 행정동이 중앙동이다. 대우(1,2차)는 같은 필지 내 주거동에 배정된 도로명주소 다섯 개를 펼쳐 볼 수 있다.
- [실거래가 공개시스템](https://rt.molit.go.kr/pt/xls/xls.do) 아파트 매매와 전월세 공개본에서 법정동, 도로명과 건물 번호, 지번, 건축 연도를 비교한다. 조회명 하나로 일치한 곳은 102단지다. 동부삼환과 두산동아는 주소당 조회명이 두 개여서 둘 다 안내한다. 나머지 6곳은 주소만 안내한다. 조회명을 확인한 것만으로 실거래 수치를 연결하지 않는다. 공개 데이터와 페이지에서 오래된 거래 집계를 제거하는 검사를 유지한다.

## 좌표와 직선거리

- 주소 대표점 108곳은 정문 위치를 보장하지 않는다. 위 세 단지와 좌표가 없던 오산세교2 7단지 송로 11은 [소상공인시장진흥공단 상가정보](https://www.data.go.kr/data/15083033/fileData.do) 2026-09-30의 동일한 도로명주소를 대조했다.
- 오산청학행복주택은 단지 내 [시립청학행복어린이집](https://info.childcare.go.kr/info/pnis/search/preview/SummaryInfoSlPu.jsp?STCODE_POP=41370000358&flag=YJ) 관리동, 하우스토리더센트럴은 [단지 내 충전소](https://life.ttpk.co.kr/ev/HM110296) 위치로 각각 구분했다. 충전소 이용 가능 여부나 출입구를 뜻하지 않는다.
- 위경도 순서에 주의한다. GeoJSON 좌표는 경도, 위도 순이다. 행정동은 단지 대표점과 서비스의 8개 동 경계로 결정한다. 단지 목록과 지도, 우리집 데이터의 좌표와 명칭을 함께 검사한다.
- 학교 47곳은 [전국 학교 표준자료](https://www.data.go.kr/data/15021148/standard.do) 10월 1일, 공원 110곳은 [오산시 도시공원](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007806344&fileDetailSn=1) 12월 15일, 정류장 484곳은 [국토교통부](https://www.data.go.kr/data/15067528/fileData.do) 11월 9일 공개본과 대조했다. 정류장별 수집일은 제공되지 않는다.
- 시립도서관 7곳과 [공립 작은도서관](https://www.osanlibrary.go.kr/intro/menu/10065/program/30041/smallLibraryMap.do) 3곳을 포함한다. 청학도서관은 청학로 80 남촌동 복합청사로 바로잡았다. 병·의원은 12월 30일 수집한 국립중앙의료원 264곳을 쓴다. [심평원 3분기 명부](https://www.data.go.kr/data/15051059/fileData.do) 267곳은 구 지도용이다.
- 각 종류에서 반올림 전에 최단거리를 비교한다. 최종값만 미터 단위로 반올림한다. 도보 접근성, 통학구역과 현재 진료 가능 여부는 따로 확인해야 한다.

## 검증

Node.js 22.15 이상에서 아래 명령을 실행한다. 자료를 교체할 때는 먼저 원문 기준일, 대상 수와 대표점 변경을 대조한다. 이력과 기준일을 갱신하고 거리만 다시 계산할 때 첫 명령에 `--write`를 붙인다. 변경한 배포 자료의 manifest 해시도 갱신한다.

```sh
node --experimental-strip-types scripts/check-apt-access.mjs
node scripts/check-facilities.mjs
node --experimental-strip-types --test scripts/check-apt-trades.test.mjs scripts/check-parks.test.mjs
node scripts/check-apt-navigation.mjs http://localhost:3000
```
