# 오산 트윈 교통·기상·환경 데이터 운영

[운영 중계기](../relay/README.md)는 서버 간 인증이 필요하다. Vercel 미리보기에서는 운영 중계와 직접 키를 모두 차단한다. 브라우저는 앱의 공개 API를 사용한다. 버스 위치는 TAGO 묶음의 일부 실패와 재시도 시각을 노선별로 적용해 정상 GBIS 노선을 함께 중단하지 않는다. ITS 소통·돌발·카메라의 HTTP 429·503 대기 시각은 재시작과 한국 시간 월 변경 시에도 유효하다. [호출 제한과 복구](traffic-budget.md)를 참고한다.

2027-01-02 저장소 기준. 시각과 휴일은 한국 시간으로 읽는다. 여기 적은 호출 간격과 한도는 코드에 둔 값이다. 실제 운영 중계의 버전과 공급자 계정의 승인 범위는 [배포 기록](production.md)과 별도로 대조한다.

## 먼저 볼 곳

| 화면에서 보이는 현상 | 첫 확인 지점 | 표시 기준 |
|---|---|---|
| 도로 색선이 사라짐 | `/api/traffic`, `/api/its?only=events` | 각각 가장 오래된 유효 구간 관측 또는 마지막 정상 돌발 조회로부터 10분 미만 |
| 영상이 목록에 없거나 다른 곳이 나옴 | `/api/cameras`와 `traffic-cameras.json`의 지점명·방향 | 공개 플레이어 지점과 ITS 응답 건수는 다를 수 있음 |
| 눈·비 효과가 없거나 수위가 사라짐 | `/api/live`, `/api/feeds?only=water` | 현재 실황·모델과 예보를 구분하고 수위는 관측 시각 검사 |
| 버스가 오지 않거나 시간이 다름 | `/api/arrivals`와 `/api/buses` | 정류장 번호·운행 방향·위치와 도착 예측을 따로 확인 |
| 오산역 출발편이 다름 | `/api/station-times`와 원본 시간표의 시행일 | 날짜별 예정 시간과 실제 운행을 구분 |

- 앱의 [서버 캐시](../src/lib/live/cache.ts)는 프로세스별로 같은 키의 동시 요청을 합친다. 예외는 10초간 재시도를 막고 마지막 성공값을 따로 둔다. `peekCache`는 만료를 검사하지 않으므로 호출부에서 반드시 자료 시각을 다시 검사한다. [브라우저 캐시](../src/lib/live/client-cache.ts)는 URL별로 공유하며 `pollJson`은 숨긴 탭의 폴링을 멈춘다.
- [중계기](../relay/README.md)는 앱과 별도 배포한다. `DATA_PROXY_BASE`를 지정하면 해당 주소를 쓴다. 미설정 시 일부 경로는 `VERCEL_ENV=production`이고 호스트가 `osan-twin.vercel.app`일 때만 운영 중계를 기본값으로 쓴다. 빈 문자열은 이 기본값을 끈다. 직접 API·공개 모델·정적 자료는 별도 분기이므로 오프라인 테스트는 요청을 모의 처리한다.
- 원본에 접근할 때는 승인된 API를 사용한다. 문서와 정적 항목의 링크는 사람이 대조하기 위한 근거다. HTML 수집, 토큰이 들어간 URL·로그·영상 저장, 운영 한도 소진 시험은 피한다. 각 API의 식별자와 자료 시각, 상태만 검증 기록에 남긴다.

## 도로 소통과 돌발

국가교통정보센터 `https://openapi.its.go.kr:9443`의 [소통](https://www.data.go.kr/data/15040463/openapi.do) `/newTrafficInfo`와 [돌발](https://www.data.go.kr/data/15040465/openapi.do) `/eventInfo`는 `type=all`, `getType=json`으로 요청한다. [중계 코드](../relay/src/its.ts)의 `OSAN`은 오산 경계의 사각 범위다. 돌발은 `eventType=all`과 약 1.5km 넓힌 `OSAN_WIDE`를 쓴다. [앱 수신부](../src/lib/live/its.ts)와 [시각 검증](../src/lib/live/traffic-time.ts)을 함께 본다.

1. `/its/traffic`과 `/its/events`는 서비스별 Durable Object로 분리한다. 요청이 있을 때 5분 이상 간격으로 시도하고 실패하면 5분부터 최대 60분까지 간격을 늘린다. 한국 월별 서비스당 기본 900회로 시작하고 첫 30회 이후 월말까지 호출을 분산한다. [공유 한도](../relay/README.md)는 두 서비스가 각각 승인된 한도 안에서만 설정한다. 9443과 443 시도는 각각 차감한다. 서비스별로 최근 정상 관측을 받은 포트를 우선한다. 두 연결이 모두 끊긴 경우 다음 대기부터 포트 하나씩 교대로 확인한다. 리디렉션을 따라가지 않으며 4xx에는 다른 포트를 재시도하지 않는다.
2. 운영의 소통·돌발 조회는 중계만 사용한다. 운영 밖에서 소통 조회에 공유 DB와 직접 ITS 키가 모두 있으면 [예약 테이블](../migrations/003_its_traffic.sql)을 이용한다. 시도 전에 5분 간격과 월별 허용량을 검사하고 예약한다. 실패도 한 건이며 소통 중계로 재시도하지 않는다. 돌발은 중계 전용이다. 앱 서버는 정상 결과를 60초 보관하며 유효 시간을 다시 확인한다. 자료가 없으면 중계기는 다음 호출 예산·5분 간격·실패 대기 중 가장 늦은 시점으로 `Retry-After`를 설정한다. 앱은 429·503의 지시를 해당 서비스에만 1분~24시간 적용한다. 대기 중에도 기존 자료를 10분 이상 유지하지 않는다. 두 경로가 같은 계정의 한도를 별도로 소비할 수 있으므로 동시에 운영하는 소비자를 확인한다.
3. 구간 `createdDate`는 KST 14자리다. 날짜 오류·수집 시점보다 미래·10분 이상 경과·무효 도로명·0 이하 또는 200km/h 초과 속도를 제외한다. 중계 `fetchedAt`은 조회 시각, `observedAt`은 가장 오래된 구간 관측이다. [앱 소통 응답](../src/app/api/traffic/route.ts)의 `fetchedAt`은 유효 구간의 가장 이른 관측이다. 유효 구간이 사라지면 `roads=[]`, `unavailable=true`다.
   - [피드 상태](../src/app/api/feeds/route.ts)에서 GBIS는 정류장 선택 시 요청하는 `on_demand`다. 상태 확인을 위해 임의의 정류장을 호출하지 않는다. ITS는 소통과 돌발이 모두 유효해야 `active`다. 갱신에 실패했지만 유효한 관측이 남았거나 한 종류만 있으면 `partial`, 둘 다 없으면 `error`다. 정상 조회된 빈 돌발 목록은 0건이다. 양수인 총계와 모순되는 빈 목록이나 합계 없이 누락된 항목은 기존 통제 해제 근거로 쓰지 않는다.
4. [지도 색선](../src/lib/map/traffic-lines.ts)은 도로명으로 양방향 표본을 합쳐 산술평균을 반올림하고 같은 이름의 도로에 그린다. [경기도 소통 기준](https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=6)을 적용하며 임계값 미만은 빨강, 두 값 사이는 노랑, 상한 이상은 초록이다. 고속도로는 40·80, 경기대로는 30·40, 나머지는 15·25km/h다. 측정값 없는 도로는 칠하지 않고 만료 시 타이머로 지운다. `/api/its?dong=…`의 `slow`는 해당 동의 도로명 중 25km/h 미만 최대 6개를 고르는 별도 요약이다.
5. [돌발 응답](../src/app/api/its/route.ts)의 만료 기준은 마지막 정상 조회 시각이다. 정상 빈 `items`는 이전 돌발을 지운다. 장애 시 `events=null`이면 직전 유효 자료만 만료까지 유지한다. [지금 주변](../src/components/Traffic.tsx)은 기기에서 거리를 계산해 2km 이내의 가까운 6건까지 표시한다. 도로와 돌발은 기본 3분, 누락 시 1분 뒤 재조회하며 만료 30초 전도 고려한다. 공개 소통·돌발 단독 응답 CDN은 최대 60초로 남은 수명보다 짧게 잡고 빈 결과는 30초, 동별 응답은 `no-store`다.

### 경기도 소통정보 신청과 사전 검증

2027년 1월 2일 경기도교통정보센터(GITS)에 오산 트윈 공개 서비스용 무료 이용을 신청했다. 접수만 확인했다. [공공데이터포털](https://www.data.go.kr/data/15059345/openapi.do)의 무료·이용허락 표기와 [운영기관 약관 제12조](https://openapigits.gg.go.kr/api/jsp/apiKey_requestInfo.jsp)를 함께 확인한다. 승인 통지에서 가공한 도로 색선과 수집 시각 공개, 임시 저장, 출처 표기, 광고 허용 범위와 계정 한도를 대조한다. 신청자 정보와 키는 저장소에 두지 않는다. 현재 앱과 중계기에는 이 소통 API의 인증키와 호출 경로가 없다.

1. 승인 후 [주요 도로](https://openapigits.gg.go.kr/api/jsp/manual_getRoadInfoList.jsp)에서 오산 통과 후보를 고른다. [구간 목록](https://openapigits.gg.go.kr/api/jsp/manual_getRoadLinkInfoList.jsp)과 [도로별 소통](https://openapigits.gg.go.kr/api/jsp/manual_getRoadLinkTrafficInfoList.jsp)은 같은 `routeId`로 조회한다. [전체 소통](https://openapigits.gg.go.kr/api/jsp/manual_getRoadTrafficInfoList.jsp)의 도로 인자는 선택이며 응답량 경고가 있다. 브라우저에서 광역 원본을 요청하지 않는다.
2. 승인된 시료만 저장소 밖에 잠깐 두고 아래 명령으로 대조한다. 키·요청 주소는 전달하지 않는다. 도로별 소통 [예시](https://openapigits.gg.go.kr/api/commons/images/result/manual_result_4.jpg)에는 명세의 방향과 순번이 빠져 있다. 구간 번호와 양 끝 노드가 순서대로 맞아야 하며 방향과 순번이 함께 오면 이 값도 비교한다. 등급 0과 잘못된 시각, 미래 또는 10분 지난 관측은 사용하지 않는다.
3. 결과의 `candidates`는 해당 도로에서 형식과 시각이 맞는 후보 수다. 오산 관내 여부는 별도로 검증한다. 현재 `data/roads.geojson`에는 GITS 구간 번호가 없다. [국가 표준노드링크 자료실](https://www.its.go.kr/nodelink/nodelinkRef)에서 정식 배포판의 기준일·좌표계·이용 범위를 확인하고 시·종점 위치와 선형을 대조한다. [양주시 대응표](https://www.data.go.kr/data/15149152/fileData.do)는 타 시 자료이므로 오산에는 적용할 수 없다. 이름이나 가까운 도로로 추정해 칠하지 않는다.
4. [호출 상한과 선행 조건](traffic-budget.md#gits)은 ITS와 분리한다. 오산 관내에서 검증된 구간의 공백만 메우고 정상 ITS 관측을 덮지 않는다. 혼잡 등급으로 평균 속도를 만들지 않는다. 돌발·공사·수위·CCTV의 성공으로 집계하지 않는다.

```sh
python3 -B scripts/check-gits.test.py
python3 -B scripts/check-gits.py "$ROUTE_ID" "$LINK_XML" "$TRAFFIC_XML"
```

[검사 도구](../scripts/check-gits.py)는 통신 없이 건수와 고정된 오류 분류만 출력한다. 종료값 0은 후보 있음, 1은 유효 후보 없음, 2는 개수·형식 오류 또는 제공처 상태 코드다. 미수신·정상 무자료·자격 증명 오류·한도 초과를 구분한다. 날짜 형식은 공식 예시의 한국 현지 시각을 가정했다. 승인 후 실제 시간대·단위와 두 XML의 구조부터 다시 맞춘다.

## 공사 안내와 사고다발지역

- [공사 원장](../src/lib/map/works.ts)은 [시의회 회의록](https://www.osancouncil.go.kr/council/viewer/minutes/4111.do), [학교 시설 공지](https://uncheon-e.goehs.kr/uncheon-e/na/ntt/selectNttInfo.do?mi=6685&bbsId=3360&nttSn=1335940), 오산도시공사, 시공사, 보도 등을 대조한 수기 자료다. 개별 `url`·`extraSource`에 출처를 둔다. 도로·건축은 대표 지점에 `roadwork`·`construction` 모형을 올리고 시설은 기존 장소명에 연결한다. 대표점에서 실제 통제 구간을 추정하지 않는다.
- 갱신 시 `when`·`impact`와 근거일 `asOf`, 재검토일 `reviewBy`, 실제 기간 `starts`·`ends`, 예정 여부 `planned`·부분 개통 `progress`를 함께 고친다. `workAt`은 근거일 전, 종료일 또는 검토일이 지난 뒤 숨긴다. 기간의 마지막 날은 포함한다. 검토일이 지나도 `replaces`는 유지해 예전 사업 기사가 다시 노출되지 않게 한다. [상세와 목록](../src/components/WorkGuide.tsx)에서 예정·공사 중·일부 개통과 이용 제한을 각각 확인한다.
- [사고다발지역](../data/city_stats.json)의 `traffic_accidents.hotspots.rows`는 한국도로교통공단 2012~2024년 다발 지점 61행이다. [지도](../src/components/CityMap.tsx)의 선택 레이어에서 숫자 좌표가 있는 행만 지연 로드한다. 실시간 돌발 및 전체 사고 건수와 구분한다. 파일에는 최초 추출 요청이 없어 [공단 유형별 공개 자료 예시](https://www.data.go.kr/data/15056681/openapi.do)는 갱신 대조용이다. 자료를 바꿀 때 대상 사고 유형·집계 연도·위치·건수를 함께 검증하고 기존 자료와 단순 합산하지 않는다.

## 교통 CCTV

등록 전·후 지도와 출근길 안내는 [도로 상황·CCTV](https://osan-twin.vercel.app/#traffic) 한 곳으로 연결한다. [화면](../src/components/TrafficControls.tsx)은 지점 원장의 도로 단위로만 묶는다. 경기대로는 국도 1호선, 수도권제2순환고속도로는 원장의 수도권제2순환선과 연결한다. 시내 교차로에는 근처 도로 평균을 임의로 붙이지 않는다. 지점 선택 전에는 영상이나 원격 영상 목록을 요청하지 않는다. 선택 후에는 기존 `#cctv/<slug>` 주소만 공개한다. 지점 전환은 해당 기록을 교체하고 뒤로 가면 펼친 도로와 스크롤까지 복원한다. 닫기는 전체 상세를 닫는다. `scripts/check-traffic-ui.mjs <포트>`는 최신·만료·공개 주소·복귀를, `scripts/check-camera-dialog.mjs <포트>`는 재생, 탭 이탈, 해제를 검증한다.

[지점 원장](../src/lib/map/traffic-cameras.json)은 [경기도 교통지도](https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3)와 각 제공처를 대조한 19곳이다. `#cctv`는 오산IC, `#cctv/stadium`은 오산운동장사거리로 연결된다. 시내 교차로 2곳은 [공개 플레이어](https://mylink.kr/cctv/region.php?sido=경기도&sigungu=오산시)를 사용하고 나머지 17곳은 ITS 영상부터 시도한다.

- [공식 CCTV 화상자료](https://www.data.go.kr/data/15040466/openapi.do)는 소통 승인과 별도다. [중계](../relay/src/traffic-cameras.ts) `/its/cameras`는 `https://openapi.its.go.kr:9443/cctvInfo`를 `ex`, `its` 순서로 호출한다. XML 요청에 JSON 오류도 판독한다. `cctvType=4` HTTPS HLS를 먼저 쓰며 특정 공급자 장애 뒤 다음 회차에 5번 HTTPS 클립을 시도한다. 2시간 목록, 달력 일수 비례 월 최대 900회, 1회 갱신에 2건 차감이다. 양쪽 모두 일시 장애면 15분, 양쪽 모두 승인 차단이면 24시간 뒤 재검사한다. 승인 변경 처리는 [중계 운영 안내](../relay/README.md)를 따른다.
- [서버 수신부](../src/lib/live/cameras.ts)는 중계가 있으면 목록을 60초 보관한다. 중계가 없는 경우에만 직접 키로 두 유형의 JSON을 순차 요청하며 2시간 캐시한다. 허용한 HTTPS 호스트·형식, 오산 경계, 중복을 검사한다. [목록](../src/app/api/cameras/route.ts) `/api/cameras`는 공개 지점 정보만 60초 보관한다. `?point=<slug>` 또는 `?id=<id>`는 선택 영상 한 개만 `private, no-store`로 돌려준다. [매칭](../src/lib/map/camera-points.ts)은 방향·번호를 포함한 정규화 명칭이 같고 거리 60m 이내인 후보가 하나일 때만 성공한다.
- [패널](../src/components/CameraPanel.tsx)과 [재생기](../src/components/CameraPlayer.tsx)는 선택 즉시 같은 자리에서 연결한다. 원장의 19곳에만 [모두의 CCTV](https://mylink.kr/cctv/) 공개 iframe 경로가 있다. 시내 2곳은 처음부터, 나머지 17곳은 미매칭·실패 시 사용한다. 원장 밖 새 지점에는 별도 iframe 경로가 없다. 미디어는 브라우저가 제공처에 직접 요청한다. 지점 교체·패널 종료·탭 숨김 시 기존 재생이 중지되는지 검사한다. 지점 변경 시 `slug`·`viewerId`·`itsName`·방향·좌표와 검증일을 함께 대조한다. iframe 로드 성공만으로 영상 재생을 판정하지 않는다.

## 날씨와 대기질

[`/api/live`](../src/app/api/live/route.ts)는 [날씨 조합부](../src/lib/live/openmeteo.ts)에서 기상청 실황을 먼저 시도하고 대기 모델을 병렬로 읽는다. CDN은 일반 결과 최대 300초, `weather.source=snapshot`이면 최대 60초다. 공개 응답 `validUntil`과 CDN은 기상청 실황의 다음 발표 경계(매시 40분)를 넘지 않는다. `source_mode`는 날씨와 대기 연결 상태의 조합이므로 개별 값의 출처와 시각을 따로 본다.

| 원자료와 형식 | 중계와 가공 | 저장 시간 |
|---|---|---|
| [기상청 API허브](https://apihub.kma.go.kr/) `https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstInfoService_2.0/` 아래 `getUltraSrtNcst`·`getUltraSrtFcst`·`getVilageFcst`, JSON | [중계 기준시각](../relay/src/kma.ts)과 [앱](../src/lib/live/kma.ts) 모두 시청 격자 62,118 기본. `/kma/ncst` 정시 실황은 40분부터, `/kma/ultrafcst` 30분 예보는 45분부터, `/kma/vilage` 02~23시 3시간 간격 예보는 발표 10분 뒤부터 선택 | 중계와 앱 각각 10분·10분·30분 |
| [Open-Meteo 날씨](https://api.open-meteo.com/v1/forecast) JSON | 37.1498, 127.0772에서 `Asia/Seoul` 기준 현재·시간별·이틀 일별 예보. 기상청 실황이 실패하면 추정으로 표시 | 서버 15분 |
| [Open-Meteo 대기](https://air-quality-api.open-meteo.com/v1/air-quality) JSON · [CAMS](https://atmosphere.copernicus.eu/) | 같은 대표점의 `pm2_5`·`pm10` 추정치. 둘 중 유효값이 있어야 하며 화면에서 3시간 이상 지난 값은 제외 | 서버 1시간 |
| [에어코리아](https://www.data.go.kr/data/15073861/openapi.do) `getMsrstnAcctoRltmMesureDnsty`, JSON | [별도 피드](../src/lib/live/keyed.ts) `/api/feeds`의 `airkorea`. 명시한 중계 `/airkorea?stationName=오산동`은 5행, 직접 연결은 24행을 요청하고 [같은 판독기](../src/lib/live/air-hour.ts)로 PM10·PM2.5 중 하나가 유효한 가장 최근 측정과 `dataTime`을 보존한다. 다음 날 자정을 뜻하는 24시를 허용한다. 잘못된 날짜, 미래, 다른 측정소, 음수·결측을 제외하고 측정부터 3시간이 지나면 공개하지 않는다 | 중계·서버 10분. 캐시 시각과 측정 시각을 구분 |

- 전체 `/api/feeds`는 기관별로 독립 요청을 병렬로 시작하고 원래 순서를 유지한다. 같은 요청은 공유하며 전송 직전에 교통·대기·기상·수위의 시간을 다시 확인한다. `?only=water`는 수위만 요청한다. 기상청 실황·초단기예보·단기예보는 각 캐시가 남아도 매시 40분, 매시 45분, 02시 10분부터 세 시간 간격에 새 발표를 확인한다. 전체 피드가 조합본의 유효 시간을 늘리지 않는다.
- 기상청은 명시한 중계, 직접 키, 운영 기본 중계 순으로 경로를 정한다. 예보 실패만으로 유효한 실황을 버리지 않는다. `T1H` 누락, 잘못된 시각, 미래·2시간 이상인 실황은 거른다. 날씨 공급처가 모두 실패하면 `data/live.json`의 저장본을 구분하며 대기 실패 시 `/api/live`의 `air_current`는 비운다. 지도·집 화면의 모델값을 에어코리아 실측으로 바꾸어 표시하지 않는다.
- [지도 조회](../src/lib/live/use-map-weather.ts)는 기본 15분, 오류 시 5분이다. [표시 규칙](../src/lib/weather-status.ts)에서 현재 기상청 `PTY` 1·4·5는 비, 2·6은 진눈깨비, 3·7은 눈이다. Open-Meteo는 WMO 코드를 별도로 해석한다. 강수확률·누적량·저장본만으로 비나 눈을 만들지 않는다. 효과의 유효 시간은 기상청 2시간 이내이면서 다음 날 00시 40분 전까지, 모델 45분 이내이면서 자정 전까지다. 오늘·내일 요약은 당일 3시간 미만만 사용한다. [기상특보](https://www.weather.go.kr/w/wnuri-fct/weather/warning.do)는 별도 공식 링크다.

## 오산천 수위와 침수 참고

1. [한강홍수통제소 API](https://www.hrfco.go.kr/web/openapiPage/openApi.do) JSON은 인증값이 URL 경로에 들어간다. 요청 URL을 기록하지 않는다. [중계](../relay/src/hrfco.ts) `/hrfco/waterlevel`은 오산시 탑동대교 `1101645`로 고정한다. `waterlevel/list/10M/1101645/{시작}/{종료}.json`에서 최근 24시간을 읽고 관측 시각별 중복 제거 후 정렬한다. [공식 요청 형식](https://www.hrfco.go.kr/web/openapiPage/reference.do)에 따라 기간 조회 시간 초과·연결 실패·형식 오류·최근값 부재 시 **다음 10분 회차에만** 같은 지점의 단건 형식 `waterlevel/list/10M/1101645.json`을 시도한다. 두 형식 모두 관측소·시각·역행을 검증하고 한 회차에는 둘 중 하나만 요청한다. 단건 다음에는 기간 형식으로 돌아간다. HTTP 거절이나 장기 대기 지시를 다른 형식으로 우회하지 않는다. 자료 시도 간격은 10분, `waterlevel/info.json` 관측소 설명은 24시간이다.
2. [앱 수신부](../src/lib/live/water.ts)는 명시한 중계, 직접 API, 키가 없을 때 운영 기본 중계를 구분한다. 직접 연결은 `waterlevel/list/10M.json`과 관측소 목록을 읽어 같은 관측소를 선택한다. `ymdhm`은 관측 시각, `wl`은 수위(m), `fw`는 유량(m³/s), `seawl`은 표고(EL.m)다. 중계의 임계값 비교 결과를 홍수특보로 노출하지 않는다.
3. [피드](../src/app/api/feeds/route.ts) `?only=water`는 `hrfco_water`만 요청한다. 서버 캐시 10분, HTTP `no-store`다. [화면](../src/components/WaterLevelPanel.tsx)은 10분마다 공유 조회한다. 중계기 응답을 기다리는 동안 결과가 늦게 들어오면 1분 뒤 다시 확인한다. 실패가 확정되면 서버는 초 단위 대기 지시를 최대 24시간 보존하고 화면은 1~10분 간격으로 확인한다. 원기관 재조회 간격은 최소 10분이다. [관측 유효성](../src/lib/live/water-reading.ts)에 따라 직전 수위는 갱신 실패 또는 관측 20분부터 `stale`로 표시하고 60분부터 숨긴다. 미래·관측소 불일치·연결 비활성도 제외한다. [관측표](https://www.hrfco.go.kr/sumun/waterlevelList.do)와 [홍수특보](https://www.hrfco.go.kr/flood/fldfctCurrentList.do)를 분리해 확인한다.
4. [침수 참고](../data/scenario_flood.json)는 2026-12-30 생성한 정적 지형 분석이다. Copernicus GLO-30을 60m 격자로 변환하고 OSM 수계와 거리·상대고도(HAND)·경사를 결합했다. 정확한 분류 기준은 `method`에 있다. `cells_lat_lon_lvl_elev_hand`는 위도·경도·등급(1 또는 2)·해발·HAND 순서다. [지도](../src/components/CityMap.tsx)는 선택 시 `is_official_flood_map=false`, 기준·시각·동별 집계·셀 구조를 검증한다. 현재 침수, 수위 기반 예측, 공식 홍수위험지도에 해당하지 않는다. 제방·관거·펌프장·침수흔적은 반영되지 않았다.

### 재난문자 차단과 연결 조건

[행정안전부 DSSP-IF-00247](https://www.safetydata.go.kr/disaster-data/view?dataSn=228)은 기본 차단한다. [중계](../relay/src/safekorea.ts)에서 전용 바인딩·인증·무료 확인·승인 일량과 자체 상한(승인량과 288회 중 작은 값 이하)·활성 플래그를 모두 검사한다. [앱](../src/lib/live/safety-relay.ts)은 `OSAN_SAFETY_RELAY_ENABLED=true`와 명시한 HTTPS 중계 원점이 있어야 `/safekorea/sms`에 연결한다. 세부 조건은 [중계 설명](../relay/README.md)에 있다.

허용된 경우에만 어제부터 오산시를 지정해 JSON 첫 100행을 확인한다. 최근 24시간 중 수신 지역이 오산시인 문자를 원문 그대로 표시한다. 중계는 5분, `/api/safety` 서버는 오류 포함 45초 캐시한다. 피드가 6분 이상 경과하면 숨긴다. `partial=true`이므로 빈 결과가 안전을 보증하지 않는다. [국민안전24](https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y) 공식 조회를 유지한다.

## 시내·마을버스

### 노선과 정류장 원장

| 자료 | 연결 기준 |
|---|---|
| [국토교통부 전국 버스정류장 위치정보](https://www.data.go.kr/data/15067528/fileData.do) 2026-11-09 공개본 | `data/facilities.geojson` 중 `datago_molit_bus_stops`, 위치 보조 자료 [`bus_stop_lookup.json`](../data/bus_stop_lookup.json). 전자는 경도·위도, 후자는 위도·경도·이름 순서다. `reference_date`는 [정류장별 정보수집일 대조](map-data.md#facility-validation) 결과이며 정류장 정보 공개일과 도착 예측 시각은 별도로 관리한다 |
| [경기버스정보](https://www.gbis.go.kr/gbis2014/schBus.action) 노선·경유지 | [`bus_routes.json`](../data/bus_routes.json)과 `data/bus_shapes/GGB*.json`의 노선 ID·운행 순번·정류장 ID. 2026-12-31 기준 137개 노선 중 TAGO 식별자가 있는 60개와 마을버스 59개를 포함 |
| [시내](https://www.gbis.go.kr/service/busInfo/metroBus.action?cmd=metroBusList&centerId=4137000000)·[마을](https://www.gbis.go.kr/service/busInfo/townBus.action?cmd=townBus&centerId=4137000000) 운행표 | 노선별 `first_last`·`headway_min` 및 [공휴일 대조표](../src/lib/live/bus-holidays.json) 119개. 공휴일은 노선 ID·번호·양 끝 지점을 대조한 항목만 쓴다 |

[정류장 필터](../src/lib/osan-stops.ts)는 `data/osan_relay_stops.json` 469행에 [종점 인덱스](../src/lib/live/bus-terminals.json)를 적용한다. 미정차 표기와 하차 전용 노선을 제외한 승차 지점은 430곳이다. [정류장 인덱스](../src/lib/live/boarding-index.json)의 `other_stops` 22곳은 종점·등록 지점으로 위치 안내만 한다. 중계 허용 목록 472개와 표시 지점 수는 목적이 다르다.

- [`/api/bus-stops`](../src/app/api/bus-stops/route.ts)는 배포 단위 정적 응답이다. `collected_at`이 맞을 때만 `other_stops`를 합친다. [`/api/bus-route?id=GGB…`](../src/app/api/bus-route/route.ts)는 개별 노선 파일을 응답한다. 두 경로 모두 1시간 공개 캐시다.
- [승강장 인덱스 빌드](../scripts/build-bus-stop-index.mjs)는 GBIS 식별자, 명칭, 5m 이내 좌표, 자료 버전, 고유한 5자리 모바일 번호를 대조한다. 정류장의 모바일 번호를 내부 ID 끝자리에서 추측하지 않는다. 예를 들어 대우푸르지오 `223000267`(24379)과 `223000268`(24380)은 서로 다른 방향이다.
- 자료를 갱신할 때 노선과 순서·종점·인허가 도시·공휴일표를 같이 확인한다. `source_release`가 바뀌면 빌드의 대조일과 시험 자료도 갱신한다. 루트에서 `node --experimental-strip-types scripts/build-bus-stop-index.mjs`를 실행하면 `boarding-index.json`만 다시 쓴다. [중계 허용 목록](../relay/src/allowlist.ts)은 생성기가 별도 입력 `package/bus_routes.json`을 요구하며 저장소에 그 원본이 없다. 앱의 요약 파일로 그대로 대체하지 않는다. 노선 원장과 공휴일표의 전체 수집을 재현하는 스크립트는 확인되지 않았다.

### 도착 예측과 시간표

1. [도착 API](../src/app/api/arrivals/route.ts) `/api/arrivals?stationId=…`는 숫자 6~12자리와 승차 가능한 정류장 여부를 먼저 확인한다. [경기도 도착정보](https://www.data.go.kr/data/15080346/openapi.do) `https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2`를 `/gbis/arrival` 중계로만 조회한다. `format=json`, `response.msgBody.busArrivalList`를 사용한다. `localhost`나 `127.0.0.1` 등 `localHost`가 분류한 호스트에서만 기본적으로 꺼진다. 이 경우 도착은 `OSAN_LIVE_BUSES=1`과 중계를 사용해야 조회한다. 개발 모드만으로 외부 호출을 막지는 않는다. GBIS 위치에는 직접 키 경로도 있다. `OSAN_DISABLE_LIVE_BUSES=1` 또는 `OSAN_LIVE_BUSES=0`이면 도착·위치의 외부 갱신을 중지한다.
2. [서버](../src/lib/live/arrivals.ts)는 `X-Fetched-At`·`X-Age`를 대조하고 `X-Stale`·중계 만료·120초 경과 시 예측을 숨긴다. `4/04`는 정상 빈 결과다. 다른 정류장·`STOP`·`WAIT`·종착 전용 노선을 제외하고 경과 분을 뺀 첫 유효 예측을 선택한다. 1번이 지나갔으면 2번의 잔여 정류장 수와 차량 특성까지 함께 쓴다. 번호·ID가 일치한 노선만 방향에 연결하고 도착순 최대 8건을 반환한다.
3. [화면](../src/lib/live/use-arrivals.ts)은 정류장 상세에서 30초, 집 앞 요약에서는 예측의 다음 분 경계까지 기다린다. 제공처 만료나 2분 표시 제한이 더 빠르면 먼저 갱신한다. 숨긴 탭에서는 멈춘다. `stale`·`limited`면 `refresh_at`에 맞춰 각각 최대 90초·10분 대기한다. 일량을 모두 쓴 경우 서버는 자정까지 외부 요청을 막는다. 실시간 응답은 `no-store`다. 1.5초 이상 기다리거나 실패하면 해당 정류장의 `only=timetable`을 별도로 읽는다. 이 경로는 외부 호출 없이 경유 순서·배차·내일 변경분을 주고 브라우저 최대 5분, CDN 최대 1시간, 모두 자정 전에 만료한다. `day`는 클라이언트 캐시 구분용이며 응답 기준일은 서버의 한국 날짜다.
4. [운행표](../src/lib/live/bus-schedule.ts)는 공휴일을 먼저 확인하고 일요일·토요일·평일을 구분한다. 공휴일 자료가 없으면 첫차·막차를 비워 둔다. 배차 간격은 양쪽 값이 모두 유효해야 한다. 회차점과 승강장 방문 순서가 모호하면 방향을 추정하지 않는다. 첫차·막차는 출발지 또는 회차지의 **출발 시각**이다. 정류장 도착으로 환산하지 않는다.

### 차량 위치와 비용

- [위치 API](../src/app/api/buses/route.ts) `/api/buses`는 `routeId` 단일 노선, `routes` 쉼표 구분 최대 3개, `village=1` 기본 마을 노선 2개, 일반 기본 노선 5개 중 갱신 범위를 정한다. `snapshot=1`은 새 원격 요청을 건너뛴다. 서버에 살아 있는 표본은 남을 수 있다. 응답은 `no-store`다.
- [차량 조합부](../src/lib/live/buses.ts)에서 TAGO 연결 노선은 `/tago/location` 또는 `/tago/locations`를 쓴다. 국토교통부 `https://apis.data.go.kr/1613000`의 [TAGO 위치](https://www.data.go.kr/data/15098533/openapi.do) `/BusLcInfo/GetRouteAcctoBusLcList`는 [노선 인허가 도시 코드](../relay/src/tago-routes.ts), [TAGO 노선 목록](https://www.data.go.kr/data/15098529/openapi.do) `/BusRouteInfo/GetRouteNoList`는 오산 `31140`으로 요청한다. `_type=json`의 `gpslati`·`gpslong`을 정류장에 맞춘다. 40m 이내 후보와 이전 순번을 우선하고 후보가 없으면 가장 가까운 정류장을 쓴다. 모형은 위치 참고용이다.
- 나머지 노선의 [경기도 위치정보](https://www.data.go.kr/data/15080648/openapi.do) `https://apis.data.go.kr/6410000/buslocationservice/v2/getBusLocationListv2`는 `/gbis/location` 또는 단독 서버의 직접 경로로 JSON을 받는다. `stationSeq`와 `stationId`, 동일 정류장, 보조 위치표 순으로 맞춘다. TAGO 실패 시 다른 공급자로 같은 노선을 재조회하지 않는다. GBIS 직접 경로의 일 850회 제한은 프로세스 단위다.
- [GBIS 중계](../relay/src/gbis.ts)는 위치·도착 각각 한국 날짜당 최대 850회다. 위치는 최근 30분, 도착은 최근 2분의 활성 대상 수로 간격을 조정한다. 도착의 현재 허용 여유가 45회보다 크면 90초다. [TAGO 중계](../relay/src/tago.ts)는 위치 일 8,500회·최소 30초, 노선 목록 일 40회·12시간이다. 한도·오류 대기와 헤더 해석은 [중계 설명](../relay/README.md)을 따른다.
- 앱은 같은 노선의 동시 요청을 합친다. 갱신 하한은 TAGO 단일 선택 30초·그 외 60초, GBIS 120초·23~05시대 360초다. 중계가 더 긴 간격을 요구하면 그 값을 따른다. 지도는 선택 TAGO 30초, 나머지 60초마다 확인한다. 집 지도 위에 버스·차량 외의 상세창을 열면 자동 위치 조회를 멈춘다. [표시 필터](../src/lib/live/bus-positions.ts)는 노선·차량 시각을 각각 검사하고 오래됨·10분 경과·30초 초과 미래 값을 제거한다. 위치가 없는 노선을 운행 종료로 단정하지 않는다.

## 오산역 전철·일반열차·환승

[운행일](../src/lib/service-day.ts)은 기기 시간대와 무관하게 KST로 계산한다. [공휴일표](../src/lib/korean-holidays.json)는 2026~2027년 정적 자료다. [우주항공청 월력요항](https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?plcyBrfNo=431)과 임시공휴일 공고를 대조하고 다음 연도에 앞서 연장한다. 누락일은 요일 규칙만 적용된다.

| [오산역 화면](../src/components/StationTimes.tsx) | 저장본과 대조처 | 처리 |
|---|---|---|
| 전철 1호선 | [전철 JSON](../src/lib/map/osan-metro.json) 2026-09-01 기준 494행. [버스트레인](https://bustrain.kr/subway/74) 등 대조본. 갱신 시 [코레일 수도권 시간표](https://info.korail.com/info/contents.do?key=2950) 확인 | 상·하행 각각 평일 87편, 토요일 80편, 일·공휴일 80편 |
| 일반열차 | [열차 JSON](../src/lib/map/osan-rail.json) 2026-11-01 기준 [한국철도도감](https://k-raildex.com/stations/stn-osan/?tt=train#timetable) 대조본. [코레일 여객 시간표](https://info.korail.com/info/contents.do?key=857)·[예매](https://www.korail.com/) 확인 | 매일 상행 5·하행 6편. 종착역 선택은 중간 정차역 검색을 지원하지 않음 |
| 시외·공항버스 | [환승 자료](../src/lib/station-transfer.ts)에서 동서울 8135, [김포공항 8848](https://www.buspia.co.kr/subpage/bus/air_info.php?route=24), [인천공항 8834·8834-1](https://www.buspia.co.kr/subpage/bus/air_info.php?route=18)을 구분. [버스타고](https://www.bustago.or.kr/newweb/kr/ticket/ticket.do)와 [경기버스](https://www.gbis.go.kr/service/busInfo/outBus.action?cmd=outBusList2) 대조 | 날짜 선택은 조회일 안내용. 노선별 참고표에는 요일 구분이 없다. 김포공항 첫차 이견으로 제외, 동서울 막차 재확인, 인천공항은 오산 경유 시각 |

- [정렬](../src/lib/station-times.ts)은 00시대를 운행일 마지막에 둔다. 자동 모드에서 자정 직후 한 시간은 전날 운행분의 남은 출발을 오늘 편수와 분리한다. 수동 선택은 날짜가 바뀌면 해제한다. 첫차·막차, 목적지와 열차 번호를 대조한 후 `source`·`url`·`asOf`·`rows`를 함께 수정한다.
- [`/api/station-times`](../src/app/api/station-times/route.ts)는 같은 함수를 쓴다. `line=metro` 또는 `train`, `direction=up` 또는 `down`, `day=today` 또는 `tomorrow`를 받는다. 잘못된 선택은 400이다. `serviceDate`는 운행일, `date`는 실제 달력상 예정일이고 `realtime=false`다. CDN은 최대 60초, 자정 이전까지만 사용한다. `validUntil`은 한국 시각 다음 자정이다. WebMCP는 전송 도중 날짜가 달라진 오산역 응답을 같은 12초 예산 내에서 한 번 더 확인한다. 동시 조회를 묶고 제공자가 지정한 대기 시간을 지킨다. 실시간 지연·잔여 좌석은 제공하지 않는다.

## 변경 후 재검증

저장소 루트에서 의존성 설치 후 Node 22.17.1로 확인한 모의·정적 검사다. 실제 공급자 사용량이나 영상 재생 성공은 별도로 점검한다.

```sh
node --experimental-strip-types --test scripts/check-its.test.mjs scripts/check-traffic-lines.test.mjs scripts/check-works.test.mjs \
  scripts/check-camera*.test.mjs relay/check-its.test.mjs relay/check-traffic-cameras.test.mjs
node --experimental-strip-types --test scripts/check-weather.test.mjs scripts/check-map-weather.test.mjs scripts/check-water.test.mjs \
  scripts/check-safekorea.test.mjs scripts/check-safety-client.test.mjs scripts/check-live-cache.test.mjs relay/check-hrfco.test.mjs
node --experimental-strip-types --test scripts/check-bus-*.test.mjs scripts/check-village-bus.test.mjs scripts/check-station-*.test.mjs
```

1. 먼저 코드와 원장의 기준일·행 수·검토일, [출처 화면](../src/app/sources/page.tsx)과 [이용 조건](license-audit.md)을 대조한다. 갱신 후 정류장 인덱스 재생성 차이와 중계 허용 목록 밖의 새 ID를 검토한다.
2. 로컬 화면 검사가 허용된 경우 [운영 문서](production.md)의 모의 CCTV·날씨 검사를 따르고 `scripts/check-bus-dates.mjs`, `scripts/check-rail-journey.mjs`에서 날짜 전환과 승강장·방향 선택을 점검한다. 화면 스크립트는 위 Node 시험과 달리 브라우저와 로컬 서버가 필요하다.
3. 앱과 중계 배포본의 버전을 각각 확인한다. 장애 시 요청 수를 늘리기 전에 날짜·승인 상태·중계의 `Retry-After`·캐시와 자료의 시각을 구분한다. 빈 결과로 이전 돌발이 지워지는지, 오래된 예측·색선·기상 효과·수위가 만료되는지, 정적 경로와 예매·공식 확인 링크가 계속 작동하는지 점검한다.

### 도로 갱신 상태와 호출 절약

운영 보고서는 인증된 `/its/status`에서 기존 두 Durable Object의 상태만 읽는다. 현재 월 누적 배정량, 사용량, 최근 시도·성공, 관측 시각, 다음 허용 시각과 분류한 오류만 반환한다. 이 조회가 소통·돌발 원본을 호출하거나 캐시 내용을 바꾸지 않는다. 월 한도와 실제 5분 간격 및 10분 표시 기한은 각각 독립적이다. 두 포트에 연결할 수 있으면 각각 최대 6초를 기다린다. 남은 배정이 1회이거나 장애 후 한 포트씩 확인할 때는 최대 11초를 기다린다. 두 경우 모두 호출을 시작하기 전에 차감하고, 다음 배정이나 월 경계를 넘겼다는 이유로 단일 시도를 늘리지 않는다.

`/ops/status`는 [운영자 보고서](usage-privacy.md#report)를 위한 별도 읽기 경로다. 관측 지점이 고정된 기상·대기와 탑동대교 수위는 수신 시각과 원본 시각을 구분한다. 수위 시간 초과 시 기간·단건과 응답 대기·본문 전송만 구분해 기록한다. 병의원·약국은 첫 쪽만 진단한다. 수신 행 수, 총건수, 기관 코드와 좌표를 대조하며 0건과 불완전한 자료는 점검 대상으로 표시한다. 일일 예산은 네 쪽을 합산한다. 버스는 서비스별 소진량과 재시도 시각만 집계한다. CCTV는 최근 2시간 이내 후보 수와 마지막 조회 시각을 제공한다. 버스와 CCTV는 내부의 일별·시간대별 배정 대기와 외부 제공처의 차단을 구분한다. 보고서 화면을 열어도 영상 재생이나 정류장 조회가 시작되지 않는다.

사용할 관측이 전혀 없고 중계기가 유효한 429·503 재시도 시각을 알려주면 공개 응답에 해당 시각만 넣는다. [화면](../src/components/Traffic.tsx)은 [유효성 검사](../src/lib/live/traffic-time.ts)를 거친 뒤 재시도 시각에 맞춘다. 새 관측으로 위장하거나 관측이 사라진 도로를 원활로 표시하지 않는다. 원본이 응답할 때까지 색선을 비워 둔다.
