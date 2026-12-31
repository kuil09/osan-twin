# 동네 공지 갱신

유효한 `/api/nearby`, `/api/calendar`, `/api/life` 요청이 끝나면 Next의 `after`에서 수집을 시도한다. 첫 응답에는 저장소에 포함된 자료와 현재 프로세스가 이미 읽은 공지만 들어간다. 새 수집 결과는 다음 요청부터 반영되며 방문이 없으면 갱신되지 않는다. 별도 예약 작업이나 API 키를 추가하지 않는다.

## 범위와 비용

- 한 회차에 목록 3회와 상세 최대 1회다. 자동 재시도와 리디렉션, 첨부파일 수집은 하지 않는다. 응답당 최대 1MB, 요청당 4초로 제한한다.
- 한 자리는 오산시도서관 통합 목록 → 운암초 가정통신문 → 통합 목록 → 운암중 가정통신문 순으로 돈다. 두 자리는 육아종합지원센터, 문화재단, 8개 동에서 중복 없이 두 곳씩 읽는다. 공유 DB에서 매 6시간마다 요청이 이어질 때 도서관은 12시간, 각 학교는 24시간, 각 기관은 30시간마다 차례가 돌아온다. 실제 방문 간격, 접속 실패와 캐시 상태에 따라 더 오래 걸릴 수 있다. 시청과 뉴스는 기존 시정 피드를 이용하며 동일한 API를 다시 호출하지 않는다.
- 6시간 간격으로 같은 프로세스에서 동시 실행을 합친다. Postgres를 쓰면 기존 `local_refresh` 테이블에 6시간 단위로 실행권을 한 번만 기록한다. DB가 없으면 Next Data Cache에서 6시간 재검증을 사용한다. 캐시 만료·배포·지역별 동시 실행 환경에서 이 방식은 계정 전체의 고정 상한을 보장하지 않는다. 별도 중계 상한과 실제 계정 잔량을 확인하기 전에 키를 쓰는 NEIS·K-apt 등 추가 API를 연결하지 않는다.
- `/api/life` 응답의 `refresh.sources`에서 목록별 마지막 성공·실패 시각과 채택한 제목 수를 확인한다. 새 프로세스 첫 요청에서는 이 값이 비어 있을 수 있다. 최근 14일 게시물을 대상으로 하며, 확인한 종료일이나 접수 마감이 지나면 해당 기준에 따라 숨긴다. 개별 일정이 없는 소식은 게시일을 행사일로 바꾸지 않는다.

## 장기 일정과 실제 방문일

방학 안내의 시작일과 종료일은 공지 전체의 범위다. 날짜를 고르면 그날에 해당하는 명시적 휴관·부분 개방과 제한 구간을 먼저 표시한다. 별도 공지가 없는 날에만 수동으로 대조한 `visit_hours`의 운영 요일·공휴일·이용 시간을 적용한다. 안내에 운영 근거가 없으면 문을 연다고 추정하지 않는다. 월별 목록에서는 특정 날짜의 방문 가능 여부를 단정하지 않는다.

- [마루고 도서관](https://maru-h.goehs.kr/maru-h/na/ntt/selectNttInfo.do?mi=23768&bbsId=13317&nttSn=1354460)은 월·수·목요일 08:50–16:50에 개방하며 2027년 1월 27·28일은 휴관이다.
- [운암초 도서관](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn=1352493), [운암초 돌봄교실](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn=1353113), [세담초 도서관](https://sedam-e.goehs.kr/sedam-e/na/ntt/selectNttInfo.do?mi=19777&bbsId=10892&nttSn=1336933)은 각 공지의 운영 기간과 평일 이용 시간을 따로 관리한다.

## 원문 대조

- `local_events.json`의 `url`과 `notice_url`, 수동 검증 공지, 해당일의 시설 일정을 원문 식별자로 대조한다. 중복은 별도 상세 조회 없이 제외한다. 목록에서 다시 본 시각은 내부 `seen`에 기록하고 기존 `checked_at`은 유지한다. 자동 항목도 같은 제목과 게시일을 다시 읽는 것만으로는 검토일을 바꾸지 않는다.
- 도서관·학교 상세에서 연도가 명시된 날짜와 표제가 있는 항목만 읽는다. 유효하지 않은 날짜, 요일이 다른 날짜, 종료 시각이 앞선 구간은 쓰지 않는다. 선착순 시작만 있으면 마감을 추정하지 않는다. 접수 마감일만 명시하면 시작일을 비워 두고, 신청 기간과 별도 마감 표기가 겹치면 수동 검토 대상으로 남긴다. 종료한 자동 항목은 목록 조회 기간 안에서 식별자와 게시일만 남겨 제목으로 되살아나지 않게 한다.

- [오산시육아종합지원센터 공지사항](https://www.osanchild.or.kr/board/list.asp?BoardID=0001)은 게시판 번호 0001과 글 번호를 함께 확인한다. 0008은 보육·교육 뉴스다. 이전 뉴스 항목과 갱신 기록은 센터 공지로 이어받지 않는다. [2027년 어린이안전교육 안내](https://www.osanchild.or.kr/board/view.asp?BoardID=0001&sn=12005)의 2026년 12월 21일은 게시일이다. 교육 날짜는 확인 전까지 비워 둔다.
- [나이스 학사일정 API 명세](https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17220190722175038389180&infSeq=2)는 실사용 시 인증키를 요구한다. 무인증 샘플 5건으로 학교별 전체 일정을 대체하지 않는다.

## 수동 점검

매주 월요일과 모집 시작·기간 변경 공지를 발견한 날에는 다음 원문을 확인한다. 이미지·PDF에만 적힌 날짜, 장소가 불분명한 게시물, 접속 실패 게시판은 담당자가 확인한 값만 `src/lib/live/verified-notices.json`에 기록한다. 원문 주소가 같은 기존 자료가 있으면 해당 행을 수정한다. 게시일과 확인일, 신청 시작·마감, 행사 시작·종료일을 따로 적고 선착순 접수에 임의의 마감일을 만들지 않는다.

- [오산시 교육포털 오늘e](https://www.osanedu.go.kr/app/app0101/selectBsnsView.do)와 [도서관 공지](https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostList.do)에서 강좌별 장소, 연령, 수강료, 접수 시각을 교차 확인한다.
- [운암초](https://unam-e.goehs.kr/unam-e/na/ntt/selectNttList.do?mi=6381&bbsId=3178)와 [운암중](https://woonam-m.goehs.kr/woonam-m/na/ntt/selectNttList.do?mi=13877&bbsId=7515)의 공개 공지에서 학교명과 실제 운영 장소를 구분한다. 지도는 `civic-places.ts`의 학교 대표점과 `data/events.json`의 지점별 도서관 대표점만 쓴다. 신청자 명단, 작성자 이름, 개인정보, 학부모·입주민 전용 자료를 재게시하지 않는다.
- [오산시 고시 제2026-295호](https://eminwon.osan.go.kr/emwp/gov/mogaha/ntis/web/ofr/action/OfrAction.do?context=NTIS&homepage_pbs_yn=Y&jndinm=OfrNotAncmtEJB&method=selectOfrNotAncmt&methodnm=selectOfrNotAncmtRegst&not_ancmt_mgt_no=53491&subCheck=Y)의 윙즈 추가 모집은 2026년 12월 9일부터 2027년 1월 15일까지다. 접수 시각과 활동 장소는 추정하지 않는다.
- 배포 전 `node --experimental-strip-types --test scripts/check-notice-feed.test.mjs scripts/check-dong-notices.test.mjs`로 불완전한 날짜·중복·만료·수집 실패·첫 응답을 검증한다.
