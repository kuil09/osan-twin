# 동네 공지와 학교 일정

`/api/nearby`, `/api/calendar`, `/api/life`는 검증한 공지와 시설 일정에 교육부 나이스의 학사일정을 더한다. 도서관·학교·행정복지센터·육아종합지원센터·문화재단 게시판은 직접 방문할 수 있는 공식 링크로 안내한다. 서버는 웹페이지와 첨부파일을 수집하지 않는다. 과거 게시판 자동 수집본과 기존 DB의 `sources` 행은 읽지 않는다.

[학교 상세와 교육 자료](education-data.md)의 일정 탭은 학교를 연 시점에 60일 뒤까지 조회한다. 이 문서에서는 동네 소식용 30일 범위의 순환 갱신을 설명한다.

## 인증키 등록과 공개 범위

[나이스 교육정보 개방 포털](https://open.neis.go.kr/portal/guide/actKeyPage.do)에 로그인해 인증키를 신청한다. 발급된 값을 배포 프로젝트의 서버 환경변수 `NEIS_API_KEY`에 등록한 뒤 배포한다. 공개 환경변수, 코드, 오류 응답, 로그에는 키를 넣지 않는다. 키가 없거나 샘플 값이면 나이스 호출 없이 수동 검증 자료와 학교 공식 링크만 제공한다.

- [학사일정 API](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2)에서 경기도교육청 `J10`과 학교 코드를 함께 지정한다. 오산 48개교의 학교명·코드·지도 대표점을 대조하며, 오산중과 오산고는 같은 부지에서도 코드를 구별한다.
- [급식식단정보 API](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2)는 별도로 학교를 열 때 호출한다. 오늘부터 14일 중 선택일과 다음 공개 식단을 표시한다. 학교별 요청은 서버에서 30분 동안 공유한다. 식단이 비어 있어도 방학이나 급식 중단으로 해석하지 않는다.
- 두 API 모두 키 없는 샘플은 최대 5건이다. 운영 중에는 샘플을 호출하지 않는다. `/api/life`의 `refresh.sources`에서 학교 코드별 최근 회차 상태와 확인 시각, 반영 건수를 점검한다. `denied`이면 키의 발급 상태와 사용 권한을 점검한다.

## 갱신과 비용

[달력 갱신](../src/lib/live/local-refresh.ts)은 오늘부터 30일 뒤까지의 학사일정을 대상으로 한다. 한국 날짜마다 48개교를 네 곳씩 12개 묶음으로 나눈다. 매일 시작할 학교를 바꾼다. 방문 후 Next의 `after`는 두 시간에 한 번, [오전 5시대 점검](production.md#daily-refresh)은 남은 묶음을 순서대로 조회한다. 세 곳의 사용자 경로와 정기 점검은 서울에서 실행한다. 학교당 예산 예약과 전송을 합해 최대 9초이며 리디렉션과 자동 재시도는 허용하지 않는다. 이 경로에서 나이스 API를 호출하는 횟수는 방문 여부에 관계없이 하루 최대 48회다.

- 원본 조회 전에 한국 날짜와 순번을 예약한다. 묶음 결과와 실행권 종료를 하나의 SQL 문으로 저장하고, 이후 날짜나 순번으로 넘어간 작업은 쓰지 못한다. 실행 중단으로 잃은 순번을 다시 청구하지 않는다. 학교 코드를 정렬한 뒤 명단의 지문을 대조해 같은 날 대상이 달라지면 중단한다. 묶음별 신규 발송은 예약 시작 후 25초 이내, 요청별 제한은 9초다. 방문 중 끊긴 실행권은 40초 후 정기 점검이 다음 순번부터 이어받는다. 학사일정만 일시 중단되면 남은 대기가 30초 이내이고 120초 점검 기한에 한 묶음의 여유가 있을 때만 기다린다. 기관 공통 인증 거절과 호출 한도, 날짜 변경에는 다음 묶음을 시작하지 않는다.
- [운영 보고서](usage-privacy.md#report)는 원본에 발송한 학교와 정상 응답을 받은 학교를 각각 중복 없이 집계한다. 네 곳의 예산을 한 번에 예약한다. 사전 예산 차단은 발송으로 세지 않고, 발송한 뒤 대기 시간을 넘긴 학교 수는 따로 표시한다. 일정이 없어도 정상 응답으로 포함한다. 48곳 중 한 곳이라도 실패하거나 누락되면 점검을 완료로 표시하지 않는다. `/api/life`에는 계속 직전 묶음의 출처만 노출한다.

- Postgres에서는 `local_refresh`의 `neis-calendar-lease-v1`으로 실행권을 공유하고 `neis-school-calendar-v1`에 결과를 저장한다. 첫 응답은 이미 저장된 자료를 최대 250ms 기다린다. DB가 없으면 Next Data Cache를 사용하므로 다른 리전의 동시 실행이나 캐시 초기화에 따라 요청 수가 늘 수 있다.
- 날짜·학교 식별자가 틀리거나 응답 행이 부족하면 이전 일정을 확인 시점부터 최대 48시간까지 유지한다. 정상 무자료 응답은 그 학교의 이전 일정을 내린다. 인증이 거절되면 자동 일정을 표시하지 않는다.
- 같은 학교·날짜의 행사를 합치고 검증한 기존 행사와 반복되는 휴일·방학일을 제외한다. 학년별 대상은 API의 명시적인 학년 표시만 따른다. 행사 본문과 연락처는 저장하거나 표시하지 않는다. API 연계일, 조회 시각, 행사일을 구별하며 게시일을 추정하지 않는다.

## 장기 일정과 실제 방문일

방학 안내의 시작일과 종료일은 공지 전체의 범위다. 날짜를 고르면 그날에 해당하는 명시적 휴관·부분 개방과 제한 구간을 먼저 표시한다. 별도 공지가 없는 날에만 수동으로 대조한 `visit_hours`의 운영 요일·공휴일·이용 시간을 적용한다. 안내에 운영 근거가 없으면 문을 연다고 추정하지 않는다. 월별 목록에서는 특정 날짜의 방문 가능 여부를 단정하지 않는다.

- [마루고 도서관](https://maru-h.goehs.kr/maru-h/na/ntt/selectNttInfo.do?mi=23768&bbsId=13317&nttSn=1354460)은 월·수·목요일 08:50–16:50에 개방하며 2027년 1월 27·28일은 휴관이다.
- [운암초 도서관](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn=1352493), [운암초 돌봄교실](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn=1353113), [세담초 도서관](https://sedam-e.goehs.kr/sedam-e/na/ntt/selectNttInfo.do?mi=19777&bbsId=10892&nttSn=1336933)은 각 공지의 운영 기간과 평일 이용 시간을 따로 관리한다.

## 복사한 일정 주소가 유효한 시점

목록에서 날짜를 눌러 연 상세와 달력 바로 아래의 다음 일정에서 연 상세는 날짜가 다를 수 있다. 주소를 만들 때 실제로 누른 항목의 날짜를 쓴다. 받는 사람에게는 날짜·분류·공개 항목 ID만 전달한다.

- 한국 자정이 지난 뒤 같은 장기 일정이 계속되면 오늘이 운영 기간에 포함되는지 검사한다. 포함되면 오늘의 휴관·수업 정보를 보여 주고, 운영 구간 사이의 빈 날이면 이번 달 일정으로 돌아간다. 종료한 일정과 하루짜리 회차에는 다른 날짜를 배정하지 않는다.
- 신청과 대기 신청은 공지 ID가 같아도 마감 시각과 주소가 다르다. 복사 시점에 원래 목록에서 해당 신청을 다시 열 수 있어야 한다. 마감 뒤에는 확인된 다음 동작을 직접 선택할 수 있다. 수업이 시작되면 잔여 자리 문의의 이전 링크도 갱신한다.
- `node scripts/check-calendar-rollover.mjs http://localhost:3000`으로 2026년 12월 31일 공개 일정 자료가 있는 빌드에서 2027년 1월~4월의 날짜 전환, 복사 제한, 열어 둔 탭과 받은 링크를 비교한다. 한 번 받은 공개 자료를 재사용하고 이용자의 실제 클립보드를 건드리지 않는다.

### 연말 일정 재현

개발자용 키와 `.env` 파일이 없는 로컬 빌드에서만 다음 명령을 사용한다. 브라우저만 과거로 맞추면 서버가 지난 행사와 휴관일을 이미 걸러 내기 때문이다. 시스템 시계와 운영 서버에는 영향이 없다.

```sh
env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 node --import ./scripts/check-calendar-clock.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3502
```

다른 터미널에서 `node scripts/check-calendar-public.mjs http://127.0.0.1:3502`를 실행한다. 같은 서버에서 `check-calendar-ui.mjs`, `check-calendar-access.mjs`, `check-calendar-rollover.mjs`도 실행한 뒤 서버를 종료한다. 현재 운영일 검증에는 이 시계를 사용하지 않는다.

## 수동 점검

학교나 기관의 공지 내용이 바뀌면 담당자가 직접 대조한 값만 `src/lib/live/verified-notices.json`에 기록한다. 원문 주소가 같은 기존 자료가 있으면 해당 행을 수정한다. 게시일과 확인일, 신청 시작·마감, 행사 시작·종료일을 따로 적고 선착순 접수에 임의의 마감일을 만들지 않는다.

- [오산시 교육포털 오늘e](https://www.osanedu.go.kr/app/app0101/selectBsnsView.do)와 [도서관 공지](https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostList.do)에서 강좌별 장소, 연령, 수강료, 접수 시각을 교차 확인한다.
- [운암초](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttList.do?mi=6381&bbsId=3178)와 [운암중](https://woonam-m.goehs.kr/woonam-m/na/ntt/selectNttList.do?mi=13877&bbsId=7515)의 공개 공지에서 학교명과 실제 운영 장소를 구분한다. 지도는 `civic-places.ts`의 학교 대표점과 `data/events.json`의 지점별 도서관 대표점만 쓴다. 신청자 명단, 작성자 이름, 개인정보, 학부모·입주민 전용 자료를 재게시하지 않는다.
- [오산시 고시 제2026-295호](https://eminwon.osan.go.kr/emwp/gov/mogaha/ntis/web/ofr/action/OfrAction.do?context=NTIS&homepage_pbs_yn=Y&jndinm=OfrNotAncmtEJB&method=selectOfrNotAncmt&methodnm=selectOfrNotAncmtRegst&not_ancmt_mgt_no=53491&subCheck=Y)의 윙즈 추가 모집은 2026년 12월 9일부터 2027년 1월 15일까지다. 접수 시각과 활동 장소는 추정하지 않는다.
- 원문 식별자는 `noticeKey`로 비교한다. 도서관 같은 게시물의 지점별 링크는 한 번만 반영한다. 같은 글 번호라도 학교나 게시판이 다르면 구별한다.

## 회귀 검사

```sh
node --experimental-strip-types --test scripts/check-school-meals.test.mjs scripts/check-notice-feed.test.mjs scripts/check-notice-closures.test.mjs scripts/check-dong-notices.test.mjs
node --experimental-strip-types scripts/check-dong-coverage.mjs
```
