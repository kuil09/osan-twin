# 오산시 무인민원발급기와 민방위 대피시설

2027-01-02 한국시간에 [행정안전부 무인민원발급기 설치 정보](https://www.data.go.kr/data/15076764/fileData.do)와 [행정안전부 민방위 대피시설](https://www.data.go.kr/data/15044951/fileData.do)의 **경기오산시** 공개 배포본을 확인했다. 두 파일 모두 무료이고 공공데이터포털의 이용허락범위는 제한 없음이다. 페이지 제목에 붙은 날짜와 개별 항목의 수정 시점은 다르다.

| 자료 | 오산 공개 파일 | 최종 수정일 범위 | 갱신일 범위 |
|---|---|---|---|
| 무인민원발급기 | [설치정보 조회](https://file.localdata.go.kr/file/kiosk_info/installation_info) 21대 | 2026-12-16 ~ 12-28 | 2026-12-17 ~ 12-29 |
| 민방위 대피시설 | [시설 정보](https://file.localdata.go.kr/file/civil_defense_shelter_info/info) 71곳 | 2024-01-05 ~ 2026-07-06 | 2025-12-15 ~ 2026-07-07 |

[공개 스냅샷](../src/lib/local-services/civic.json)의 `asOf`는 원본 최종수정시점, `updated`는 데이터갱신시점의 날짜다. `sources[].checked`는 배포본 확인일이다. 현장 운영 여부나 실시간 확인 시각을 뜻하지 않는다. `id`는 종류별 접두사에 관리번호의 SHA-256 앞 16자리를 붙인다. 정렬·명칭·일정이 바뀌어도 관리번호가 유지되면 같은 키다. 이름과 주소가 같아도 관리번호가 다른 두 기기를 합치지 않는다.

## 발급기 이용 안내

이용시간이 기재되지 않은 날의 문의에는 [오산시 새올전자민원창구](https://eminwon.osan.go.kr/emwp/emwpIndex.html)에 안내된 시청 대표전화를 제공한다. 각 설치처의 직통전화와 구별한다.

- 도로명과 본번·부번으로 구분하면 18개 주소다. 시청·대원1동·신장1동은 각각 2대로, `sameAddressCount`와 `detail`로 내부·외부나 좌우를 구별한다. 대원1동 두 번째 기기는 원문의 좌측 옥외부스 설명을 명칭에도 반영했다. 옥외부스와 출입구 설명은 설치 위치다. 건물 출입이나 장애물 없는 접근 경로를 보장하지 않는다.
- 평일 시간이 21대, 공휴일 시간이 18대에 명시됐다. 종료시각 2400은 24:00으로 표기한다. 토·일 별도 열이 없어 `saturday`와 `sunday`는 null이다. 공휴일 시간이 빈 3대도 null로 둔다. `hoursNote`에 기재된 보건소의 휴일 미운영과 마트별 정기휴무를 함께 확인한다. 공휴일 시간을 주말이나 모든 휴일에 일괄 적용하지 않는다.
- `documents.registry`는 등기사항증명서 발급 구분을 옮겼다. 발급 12대, 미발급 9대다. 원본의 ‘가족관계삭제발급구분’은 의미를 확인할 근거가 부족해 가족관계증명서 가능 여부로 변환하지 않았다. `accessibility`에는 기기별 장비가 제공·부착·가능으로 등록된 항목만 담았다. 21대 모두 휠체어 사용자 조작 등 7가지 기능이 등록됐다.
- [경기도 설치 현황](https://web1.gg.go.kr/contents/contents.do?ciIdx=615&menuId=2328)의 오산 기기 20대 중 19대가 같은 도로명·건물번호와 대수로 대조됐다. 초평동 주소와 대원2동 세부 위치는 최신 행안부 배포본을 따랐다. 부산동 생활문화센터는 행안부 파일에 포함된 추가 기기다.

## 좌표와 대피 범위

발급기 원본에는 위경도가 없다. `coordinateBasis`별로 표시 의미를 달리한다.

| 값 | 건수 | 근거 |
|---|---:|---|
| address | 18 | [주소색인](../src/lib/home-addresses.json)에서 도로명과 건물번호 전체가 일치하는 단일 대표점. [상가정보](https://www.data.go.kr/data/15083033/fileData.do) 2026-09-30 및 [승강기 설치 건물](https://www.data.go.kr/data/15156424/fileData.do) 2025-12-12 기반 |
| facility | 1 | 차량등록사업소의 시설명과 청학로 98이 모두 일치하는 [행안부 무료 와이파이](https://www.data.go.kr/data/15075537/fileData.do) 민원실 등록점. 기준일 2025-06-25. 기관 기준 위치로 표시하며 옥외부스 좌표는 제공되지 않는다. |
| building | 2 | 두 청사의 공식 명칭과 전체 도로명주소를 아래 단건 확인 자료에 대조했다. 건물 대표점을 쓰고 부스나 출입구로 설명하지 않는다. |
| registered | 71 | 대피시설 원본의 경도·위도 EPSG:4326을 그대로 보존했다. 출입구 좌표로 해석하지 않는다. |

[행정동 경계](../src/lib/map/district-boundaries.json) 안에 점이 있는지 확인했다. 같은 주소가 있는 대피시설 54곳의 등록 좌표와 주소 대표점은 모두 약 300m 이내이며 단지 규모에 따라 차이가 있다. 대피시설의 좌표를 주소 대표점이나 인근 건물로 대체하지 않는다.

21대는 같은 건물을 합치면 18곳이다. 2027-01-02에 다음 두 건의 주소와 시설명을 수동으로 대조했다. 건물 좌표의 측량 시점은 공개되지 않았다. 두 지점은 스크립트의 `BUILDINGS`에서 명칭과 전체 주소가 모두 맞을 때만 채택한다. 배포본 명칭·주소나 [행정복지센터 위치](../src/lib/map/civic-places.ts)가 바뀌면 다시 확인한다. 웹 페이지 자동 수집과 지도 이미지 복제는 하지 않는다.

- 청학로 80은 [오산시의회 이전 자료](https://www.osancouncil.go.kr/council/viewer/minutes/2745.do), [남촌동 복합청사](https://findby.co.kr/details/18119-413703198045-st-69af9b53129ffcf5de6c193b), 기존 남촌동 행정복지센터의 위치가 일치한다. 별동 청학도서관 좌표로 대체하지 않는다.
- 부산중앙로 49는 [경기도의회 개관 안내](https://www.ggc.go.kr/site/regional/communicate/view/17410)의 오산이음라운지다. [건립 자료](https://www.g2b.go.kr/pn/pnp/pnpe/UntyAtchFile/downloadFile.do?bidPbancNo=R25BK00880100&bidPbancOrd=000&fileSeq=4&fileType=)의 부산동 792, [부산동생활문화센터 주소와 건물점](https://findby.co.kr/details/18148-413703351514-st-69af9b5e129ffcf5de6c6134)을 함께 대조했다. [공공시설 개방 자료](https://www.data.go.kr/data/15013117/standard.do)의 같은 주소 좌표는 부산중앙로에서 1km 이상 떨어져 제외했다.

대피시설은 등록 상태가 사용중이고 해제일이 없는 민방위용 시설이다. 시설명에 명시된 범위를 `detail`로 분리했다. 한 명칭의 지하주차장 뒤 숫자는 층 표기가 잘려 있어 생략했다. `capacity`는 등록 최대수용인원이고 실제 여유나 현재 개방 상태는 알 수 없다. 지진 대피 장소와 구분하고 [국민안전24 안전지도](https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=235)에서 민방위 대피소 항목을 확인한다.

## 재현 및 갱신

[가져오기 스크립트](../scripts/import-civic-services.py)는 Python 3.9 이상 표준 라이브러리만 사용한다. 저장소 루트에서 다음 중 하나를 실행하면 기존 JSON과 바이트 단위로 비교한다.

```sh
rtk proxy python3 -B scripts/import-civic-services.py --fetch
rtk proxy python3 -B scripts/import-civic-services.py --raw-dir /tmp/osan-civic
```

`--fetch`는 세 지역 공개 CSV만 메모리에서 처리한다. 수동 재현 시 위 두 자료 및 [무료 와이파이 배포](https://file.localdata.go.kr/file/free_wifi_info/info)에서 경기오산시를 선택해 원본 파일명과 CP949 인코딩을 그대로 둔다. 원본은 저장소 밖에 보관한다. 발급기·대피시설·와이파이 CSV의 SHA-256은 스크립트와 스냅샷에 기록한다. 실시간 요청, HTML 파싱, 인증키는 사용하지 않는다.

새 배포본에서 해시가 달라지면 생성을 중단한다. 공식 원본과 표 구조, 기관코드, 관리번호, 수정일, 이용 조건, 주소 대조 수, 철회·해제 여부, 등록점과 경계 간 관계를 점검한다. 검토가 끝나면 스크립트의 검증값과 확인일, 문서의 집계를 갱신한 뒤 위 명령에 `--write`를 추가해 저장한다. 원본을 다시 대조할 때는 `--write`를 뺀다. 네트워크 오류나 검증 실패 시 기존 공개 파일을 유지한다.
