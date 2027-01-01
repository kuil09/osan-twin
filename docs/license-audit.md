# 오산 트윈 자료 이용 조건 점검

2026년 12월 31일 기준으로 공개 화면, 자료 응답, 서비스 이용 조건을 대조했다. 이 기록은 권리자가 부여한 허락의 범위와 남은 확인 사항을 추적하기 위한 것이다. 개별 계약, 모든 이미지의 권리관계, 전체 데이터베이스의 법적 성격에 대한 판단은 남아 있다.

2027년 1월 1일에는 [오산시·도시공사 32종의 배포 정보](data-sources.md#osan-files)를 다시 확인했다. 31종은 포털의 이용허락범위에 제한 없음으로 표시됐다. [경기도 오산시 기업체 현황](https://www.data.go.kr/data/15033599/fileData.do)은 [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)이므로 제공기관, 원본, 가공 내용, 이용 조건을 [출처 화면](https://osan-twin.vercel.app/sources#facility-districts)과 시설 다운로드에 표시한다. 명부의 조건을 경기도의 별도 좌표 자료나 OSM에 일괄 적용하지 않는다. 배포 전 [조건과 공개 응답을 대조](architecture.md#verify-external)한다.

2027년 1월 2일 [목록 검토](public-data-audit.md) 중 [검색서비스](https://www.data.go.kr/data/15160586/openapi.do)의 이용허락 표기가 [11월 공개 목록](https://www.data.go.kr/data/15062804/fileData.do) 및 개별 원문과 다른 경우를 발견했다. 검색에서 제한 없음으로 반환된 [심평원 명부](https://www.data.go.kr/data/15051059/fileData.do), [오산시 공장 명부](https://www.data.go.kr/data/15033599/fileData.do), [국토교통부 CCTV](https://www.data.go.kr/data/15040466/openapi.do)는 개별 페이지에서 모두 공공누리 제1유형이다. 새 자료를 적용할 때는 개별 공식 원문과 실제 내려받을 배포판의 고지, 제3자 권리 및 신청 목적을 다시 대조한다.

[시설 위치와 동별 집계](https://osan-twin.vercel.app/sources#facility-districts)와 시설 GeoJSON의 `_license`에 건강보험심사평가원, 「전국 병의원 및 약국 현황」, 기준일 2026-09-30, 원문과 [출처 표시 조건](https://www.kogl.or.kr/info/licenseType1.do)을 기재했다. `source_id=15051059`인 병·의원 267곳과 약국 103곳을 추려 유형과 행정동을 붙였다. 일반·지도용 파일과 두 압축본에 모두 적용한다. 영업시간을 제공하는 국립중앙의료원의 별도 API와 구별한다.

일반 시설 보관본에는 [전국전기차충전소표준데이터](https://www.data.go.kr/data/15013115/standard.do)의 2020-09-22 기록 24곳이 남아 있다. 2026-07-21에 수정된 현행 원문은 한국환경공단, 공공누리 제1유형과 제3자 저작권 표시를 안내한다. 과거판의 추가 조건은 따로 대조해야 한다. 보관본에는 과거 기준일과 현행 조건을 구분해 표시한다. 지도용 파일은 이 기록 24곳과 보관본 전용 고지를 모두 제외한다.

## 현재 적용한 조치

| 대상 | 확인한 조건과 적용 |
| --- | --- |
| 지도와 다운로드 | [OSM 표시 지침](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)과 [ODbL 4.2~4.6](https://opendatacommons.org/licenses/odbl/1-0/)에 따라 홈과 지도 상단에 저작자·조건 링크를 둔다. [지도 자료](https://osan-twin.vercel.app/sources#map-data)에서 기계가 읽을 수 있는 데이터를 제공하며 [파일별 고지](../src/lib/licenses.ts)를 일반·압축 응답에 붙인다. 시설 원본에는 OSM 지점 25개와 OSM 대조 좌표 1개가 있다. 고지에서 해당 항목을 구분한다. |
| 건물·교통 | [Overture 귀속 안내](https://docs.overturemaps.org/attribution/)에 따라 OpenStreetMap 기여자와 Overture Maps Foundation, 교통 자료의 TomTom을 표시한다. [서쪽 도로 보완](sema-map.md)에 OSM 자료를 사용했다. 지점 자료와 건축물대장 등 결합한 자료에는 원 제공처별 조건이 있다. |
| 행정동 경계 | [admdongkor 고지](../public/licenses/admdongkor.txt)에 명시된 통계청 SGIS, 가공자, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)과 오산 범위 추출 및 통계 결합 사실을 표시한다. |
| 표고·침수 | [Copernicus WorldDEM-30 제6조](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf#page=2)의 가공물 출처와 면책을 표시한다. 지형 격자·건물 고도와 별개로 침수 자료에는 OSM 수계와 [Open-Meteo](https://open-meteo.com/en/terms)의 강수량 선별 내역도 있다. 침수 추정 자료는 공식 위험구역 판정에 사용할 수 없다. |
| 도로와 CCTV | 국토교통부 [교통소통정보](https://www.data.go.kr/data/15040463/openapi.do)와 [CCTV 화상자료](https://www.data.go.kr/data/15040466/openapi.do)는 이용 조건이 다르다. 후자는 [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)이며 직접 재생할 때도 제공자를 표시한다. 2027년 1월 1일 비상업용 민간 항목으로 CCTV 서비스 추가 승인을 받았다. 오산 경계 안의 국도·고속도로 17곳은 제공기관 HTTPS 플레이어용 경로를 직접 사용한다. 상업화 전 신청 분류를 재검토한다. [경기도교통정보센터](https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3) 지점과 [모두의 CCTV 오산시](https://mylink.kr/cctv/region.php?sido=경기도&sigungu=오산시)의 공개 페이지를 대조했다. 시내 교차로 두 곳 및 ITS 재생 실패 시 같은 화면으로 대조된 지점에 한해 선택한 공개 페이지 하나를 원래 플레이어와 제공처 링크로 표시한다. [게시된 이용약관](https://mylink.kr/cctv/terms.php)은 영상 주소의 대량 수집과 제한 우회를 금지하며 2차 이용은 각 기관 정책을 따른다. 제3자 페이지 삽입의 명시적 이용 허락은 확인되지 않았다. 외부 페이지에서 미디어 주소를 추출하거나 영상·음성을 저장·재송출하지 않는다. 배포·광고 범위 확대 전 [#150](https://github.com/kuil09/osan-twin/issues/150)에서 기관별 조건과 직접 제공 경로를 재확인한다. |
| 생활 정보 | [약국](https://www.data.go.kr/data/15000576/openapi.do)과 [병·의원](https://www.data.go.kr/data/15000736/openapi.do)에 각각 조회 서비스 링크를 제공한다. [생활쓰레기 배출시간 표준자료](https://www.data.go.kr/data/15025450/standard.do)와 [시청의 배출 안내](waste-guide.md)를 구분한다. [에어코리아](https://www.data.go.kr/data/15073861/openapi.do)는 제3자 권리와 변경 금지 조건이 있다. 관측값·시각·제공처를 유지하고 가공이 필요한 경우 허용 범위를 다시 검토한다. |
| 행사·강좌·뉴스 | [동별 근거](dong-coverage.md)를 따라 교육포털의 강좌 코드와 날짜·시간·비용 같은 사실을 대조한다. 회차 표는 날짜만 사용한다. 공지의 개별 사진·첨부와 뉴스 기사 전문을 전재할 권리가 서비스 전체에 주어졌다고 간주하지 않는다. |
| 코드·글꼴·아이콘 | [three](../public/licenses/three.txt), [claymation](../public/licenses/claymation.txt), [Pretendard](../public/licenses/pretendard.txt) 고지를 함께 제공한다. [이슈 3](https://github.com/kuil09/osan-twin/issues/3)에 제공된 이미지의 원저작자와 상업 이용·재배포 조건은 별도로 확인해야 한다. [Google의 지리 콘텐츠 지침](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)을 고려해 스트리트 뷰에서 윤곽을 따거나 데이터를 추출하지 않는다. |

## 광고 전환 전 확인할 내용

- [Vercel 이용 약관](https://vercel.com/legal/terms-of-service)은 Hobby 사용 범위를 개인 또는 비상업 용도로 한정한다. [Open-Meteo](https://open-meteo.com/en/terms)는 광고가 붙는 서비스의 무료 API 사용을 상업 이용으로 분류한다. 기상 데이터 표기 의무와 API 사용 조건은 별도로 검토해야 한다. 현재 광고를 노출하지 않는다.
- 호스팅, 기상·대기 대체 경로, 공급자별 호출 한도와 상업 이용 허락, 이미지의 사용 근거부터 확인한다. [Google 게시자 정책](https://support.google.com/adsense/answer/10502938?hl=ko), [지역별 동의 관리 조건](https://support.google.com/adsense/answer/13554020?hl=ko)과 [이용 통계·개인정보 처리](usage-privacy.md)를 점검한다. 이용 통계 선택을 광고 동의로 사용하지 않는다.
- 공급 경로를 바꿀 때 원자료의 버전과 출처를 재확인하고, 제3자 자료에 자체 라이선스를 일괄 부여하지 않는다. 개별 원문이 사라졌거나 이용 범위가 달라지면 해당 항목의 유지 또는 대체 가능성을 검토한다.

## 재검사

- [파일 고지](../scripts/check-licenses.test.mjs)와 [화면 출처](../scripts/check-source-dates.test.mjs) 검사에서 원자료 필드, 적용 조건, 공공데이터포털 식별자를 확인한다.
- [브라우저 검사](../scripts/check-resident-privacy.mjs)에서 원본과 지도용 시설 자료의 일반·gzip 응답, 출처 탭, 지도 상단, 통계 동의·철회, 집 삭제를 확인한다. 운영 화면 검사는 통계 전송을 가로채므로 실제 집계에 시험 기록을 넣지 않는다.
- [교통 화면 검사](../scripts/check-traffic-ui.mjs)는 시험 영상으로 직접 재생의 제공자 표시와 종료 동작을 확인한다. 이 검사는 실시간 영상의 가용성이나 재배포 허락을 증명하지 않는다.
