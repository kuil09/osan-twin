# 오산시 생활폐기물 안내

2026년 12월 31일 오산시 분야별 포털 원문을 대조했다. 공공누리 출처표시 조건에 따라 시청 안내를 요약하고 화면에 기관과 확인일을 표시한다.

## 배출과 수거

[오산시 배출 방법](https://www.osan.go.kr/depart/contents.do?mId=0602010000)과 [배출 장소·수거일 안내](https://www.osan.go.kr/depart/contents.do?mId=0602040200)를 함께 적용한다. 주민은 정해진 수거일에 맞춰 일몰 후 집이나 건물 앞에 배출한다. 수거차 방문 시각은 별도로 확인한다. 공동주택은 단지별 수거장과 안내를 따른다.

| 구분 | 확인한 내용 |
| --- | --- |
| [음식물](https://www.osan.go.kr/depart/contents.do?mId=0602020000) | 물기와 이물질 제거. 단독주택은 전용봉투를 묶어 배출하고 아파트 RFID 수거기에는 음식물만 넣는다. 청소행정팀 031-8036-6711 |
| [재활용품](https://www.osan.go.kr/depart/contents.do?mId=0602030000) | 종류별 투명봉투 또는 끈. 종이팩은 헹궈 펴서 묶는다. [투명 페트병](https://www.wasteguide.or.kr/front/dischargeMethod/dictionaryView.do?niIdx=633)은 일반 플라스틱과 분리한다. |
| [대형폐기물](https://www.osan.go.kr/depart/contents.do?mId=0601010000) | 판매소 스티커 또는 빼기 신청 후 예약번호를 부착한다. 예약한 장소와 일정을 따른다. 취소 문의는 자원순환과 031-8036-6736 |
| [폐가전](https://15990903.or.kr/portal/cnts/selectContents.do?cntnts_id=A1000005) | 대형 단일 대상 또는 다량 대상 5개 이상 등 품목별 무상 방문수거 조건을 확인한다. 1599-0903 |

## 주소와 예외

- [시청 수집·운반업체 현황](https://www.osan.go.kr/depart/contents.do?mId=0601050000)의 법정동 24개와 업체 5곳을 기준으로 한다. 지번 또는 도로명 주소 괄호 속 법정동이 명확할 때 해당 업체를 먼저 표시한다.
- 중앙동·남촌동·대원1동·대원2동·신장1동·신장2동·세마동·초평동은 행정동 이름만으로 업체를 선택하지 않는다. 기존 자료의 행정동 설명과 [대형폐기물 수거업체 자료](https://www.data.go.kr/data/15097809/fileData.do)는 참고용으로 보존한다.
- [전국생활쓰레기배출정보표준데이터](https://www.data.go.kr/data/15025450/standard.do)의 제공기관 파일을 직접 대조할 수 없었다. 동별 요일, 고정 시각, 휴일 예외는 관할 기관이 품목과 적용 범위를 명시한 자료가 있을 때만 추가한다. 다음 확인 때 배출일과 수거일, 효력 시작일과 종료일을 별개로 기록한다.

변경 시 \`data/osan_life.json\`과 \`src/lib/waste.ts\`를 함께 대조하고 \`node --test scripts/check-waste.test.mjs\`를 실행한다.
