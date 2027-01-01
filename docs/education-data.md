# 오산 교육 정보

[전체 구조](architecture.md) · [소스와 검증 경로](data-sources.md#school) · [동네 공지 갱신](local-notices.md)

## 학교와 위치를 먼저 맞춘다

[나이스 학교기본정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17020190531110010104913&infSeq=2)의 `schoolInfo`에서 `ATPT_OFCDC_SC_CODE=J10`을 고정하고 `ORG_RDNMA`의 시군과 학교명을 함께 대조한다. 2027-01-01 기준 오산시 주소와 [학교별 코드 목록](../src/lib/school-meals.ts)을 대조한 대상은 48개교다. 교육지원청 관할에는 화성시도 포함된다. 오산이라는 문자열이나 소속 교육청만으로 선별하면 다른 시군이 들어온다.

- 나이스는 시도교육청과 `SD_SCHUL_CODE`로 식별한다. 이름이 바뀌면 코드, 도로명주소, 학교 공식 도메인과 관할을 다시 확인한다. 도로명주소가 없는 개교예정 학교는 일반 운영 학교로 등록하지 않는다.
- [지도 대표점](../src/lib/map/civic-places.ts)과 [학교 홈페이지](../src/lib/map/civic-links.json)를 따로 확인한다. 오산고등학교와 오산중학교는 청학로 43의 한 모형에 학교 선택 2개가 연결된다. `schoolsAt`이 ` · `로 분리해 각각의 식단과 일정을 찾는다. 이름 하나로 합치면 두 학교 정보가 섞인다.
- [지도 문서](map-data.md)에 나오는 49개 학교 지점에는 오산대학교와 한신대학교도 포함된다. 대학은 대학별 공식 홈페이지·학사일정 경로를 쓴다. 초중등 나이스 자료의 미응답으로 세지 않는다.
- 학교의 주간식단 링크는 학교 홈페이지의 메뉴 번호까지 수동 확인한 이동 경로다. 학교 웹페이지를 자동으로 수집하지 않는다. 공식 URL을 갱신할 때는 링크가 홈이나 오류 안내로 이동하지 않는지 직접 연다.

## 요청과 표시

### 급식

[학교 패널](../src/components/SchoolMeals.tsx)에서 [급식 API](../src/app/api/school-meals/route.ts)에 `school`과 선택한 `date`를 전달한다. [나이스 급식식단정보](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2)의 `mealServiceDietInfo`를 사용한다.

1. 서울 날짜 기준 오늘부터 13일 뒤까지 선택한다. 서버는 학교별로 오늘부터 26일 뒤까지 한 번에 받아 30분간 공유한다. 선택한 날과 그로부터 13일 이내의 다음 공개일 식단을 반환한다. CDN은 최장 10분이고 서울 자정을 넘기지 않는다.
2. 응답 코드, 행 수, 교육청·학교 코드와 이름, 날짜를 대조한다. 조식·중식·석식을 구분하고 `DDISH_NM`의 알레르기 번호는 보존한다. 등록된 음식 정보만으로 개인의 섭취 가능 여부를 판단하지 않는다.
3. `INFO-200`은 해당 기간의 공개 자료가 비었다는 뜻이다. 휴업이나 급식 미실시로 추정하지 않는다. 키가 없거나 샘플이면 학교 링크를 안내한다. 잘못된 요청은 400, 호출 장애나 부분 응답은 캐시하지 않는 503이다.

### 동네 일정과 학교 소식

[나이스 학사일정](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2)의 `SchoolSchedule`을 [갱신 모듈](../src/lib/live/local-refresh.ts)이 이용한다. 사용자 요청에 이어 2시간 간격으로 4개교씩 오늘부터 30일 뒤까지 조회하는 구조다. 요청이 없으면 정시에 갱신되지 않는다. DB 실행권, 키 거절과 마지막 정상 자료의 48시간 제한은 [동네 공지 문서](local-notices.md)를 따른다.

[일정 변환](../src/lib/live/notice-feed.ts)은 `AA_YMD`를 행사 날짜로 사용하고 `EVENT_NM`과 학년 표시를 확인한다. 동일 날짜의 행사와 반복 학년을 합치며, 일상적인 휴일·방학, 취소·연기, 이미 편집한 일정을 제외한다. 등록일이나 실제 참석 여부를 유추하지 않는다. API 연계일은 행사일과 다르다. 출처 식별에 쓰는 API URL을 사용자의 이동 경로로 노출하지 않는다.

## 변경할 때

- `NEIS_API_KEY`는 서버의 환경 설정에서만 읽는다. 샘플, 인증키가 포함된 요청 URL, 원응답·학생 정보, 개인 연락처는 커밋하거나 실행 로그에 남기지 않는다. 조회에 집 주소나 학교 이용자의 식별자를 붙이지 않는다.
- 개교·통합·이전·폐교가 있으면 학교 코드, 좌표, 링크, 공지 수집 범위와 테스트의 학교 수를 함께 수정한다. `J10` 첫 페이지에서 멈추지 말고 총행수와 마지막 페이지를 확인한다.
- `node --experimental-strip-types --test scripts/check-school-meals.test.mjs scripts/check-notice-feed.test.mjs scripts/check-live-refresh.test.mjs`를 실행한다. [화면 검사](../scripts/check-school-meals.mjs)로 공동 부지 학교 전환, 다음 공개일, 빈 식단과 장애를 확인한다. 실키가 있는 서버에서는 키를 출력하지 않고 학교별 유효 응답·정상 무자료·실패 수를 따로 센다.
- 학교 패널과 고정 장소 양쪽에서 같은 학교 정보가 나오는지, 상세를 닫을 때 이전 목록으로 돌아가는지 확인한다. 링크·자료 구조가 바뀌면 [등록부](source-catalog.json)와 [출처 화면](../src/app/sources/page.tsx)을 함께 검토한다.
