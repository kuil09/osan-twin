# 오산 시민 생활 정보 운영 안내

2027년 1월 1일 기준으로 저장소의 입력 파일, 변환 함수, 공개 응답, 화면을 대조했다. 아래 날짜는 각 자료의 기준일과 별개다. 외부 기관이 지금 발급하거나 접수하는 상태는 각 원문에서 다시 확인한다.

## 어디서 시작할까

| 확인할 화면 | 첫 진입점 | 가공과 표시 |
| --- | --- | --- |
| 일정·공지, 기간별 일정, 기관 소식 | `/#calendar`, `/#calendar/periods`, `/#calendar/notices` | `local-data.ts`, `event-calendar.ts`, `HomeApp.tsx` |
| 오산시청 공지와 문서 | 시청 시설 상세 | `osan-notices.ts`, `CityNotices.tsx`, `CityHallGuide.tsx` |
| 시장·국회의원·시의회, 개인별 SNS | `/#civic` | `civic-feed.ts`, `CivicFeed.tsx` |
| 장소에 연결된 글과 영상 | 해당 장소, `/#videos` | `live/map-posts.ts`, `live/place-videos.ts`, `LocalPosts.tsx` |
| 신청·복지, 지역 사업과 시정 변화 | 일자리·지원, `/welfare`, 공사·개발 | `life-timing.ts`, `BusinessSupport.tsx`, `WelfareView.tsx` |
| 배출 안내, 동네 시설과 가게 | 생활편의, 동네 시설 상세, `/market/osaek` | `waste.ts`, `OsanCatalog.tsx`, `nearby.ts`, `nearby-shops.ts` |
| 물품 대여와 공간 대관 | `/#rentals`, 해당 시설 상세 | `osan-rentals.ts`, `RentalDirectory.tsx`, `OsanRentals.tsx` |
| 채용 공고 | `/#jobs` | `jobs.ts`, `live/jobaba.ts`, `Jobs.tsx` |

파일명만 쓴 곳에서 자료 가공은 `src/lib/`, UI는 `src/components/` 기준이다. `/api/이름`은 `src/app/api/이름/route.ts`에서 읽는다. 출처를 변경할 때 [공식 연관 사이트 목록](osan-portal-inventory.md)과 [라이선스 점검](license-audit.md)도 대조한다.

### 갱신을 해석하는 법

- 공식 API와 RSS·Atom은 요청 때 유효한 저장본부터 확인한다. 일부 자료와 공개 채널은 [매일 아침](production.md#daily-refresh)에도 점검한다. 공식 CSV·ZIP은 별도 변환 작업으로 교체한다. 기관 게시판, PDF, 신청 화면은 담당자가 직접 대조해 필요한 사실과 원문 링크만 편집한다. HTML과 첨부파일을 자동 수집하지 않는다.
- 게시일, 접수 시작·마감, 실제 방문일, 기관 자료 기준일, 편집 확인일, 서버 응답 시각을 구별한다. 한국 날짜를 기준으로 비교한다. 캐시 만료나 재배포로 게시일과 확인일을 갱신하지 않는다.
- `live/cache.ts`의 `cached`는 실행 인스턴스 안에서 같은 요청을 합친다. 실패하면 10초간 같은 요청의 반복을 막는다. `live/client-cache.ts`의 `cachedJson`은 한 브라우저에서 새 요청을 넣을 때 완료된 항목부터 32개 이하로 줄이고 실패 항목을 제거한다. 진행 중인 요청은 보존하므로 일시적으로 초과할 수 있다. `pollJson`은 탭이 숨으면 대기하고 다시 보일 때 남은 시간부터 계산한다. 아래 간격은 각각 다른 계층에 적용된다.
- `incoming.ts`의 `publicHref`는 API 질의·파일 내려받기 주소를 신청 링크에서 거른다. 원자료가 필요한 이용자는 출처 화면에서 `sourceHref`로 연결한 공공데이터포털 자료 설명을 볼 수 있다.

## 1. 지역 소식과 기관 공지

**일반 소식.** `data/events.json`은 [시청 공지](https://www.osan.go.kr/portal/bbs/view.do?bIdx=278812&ptIdx=111&mId=0301010000), [고시·공고](https://www.osan.go.kr/portal/saeol/gosi/list.do?mId=0302010000), [시의회 언론보도](https://www.osancouncil.go.kr/council/kr/pressBBSview.do?uid=085AEABB42BF6D7C6D4CE9058F511255), [오산도시공사 소식알림](https://www.osuc.or.kr/brd/board/385/L/menu/269) 등의 보관 자료다. 새 게시물을 대조할 때 `source_type`, `sources[].publisher`와 실제 상세 URL, `published_at_kst`, `dongs`, `generated_at_kst`를 함께 확인한다. `data/sources.json`에는 자료별 확인 방법과 기준을 둔다.

| 경로 | 포함하는 자료와 누락 시 동작 |
| --- | --- |
| `/api/events` | `live/events.ts`의 `getSnapshotEvents`가 JSON을 24시간 캐시한다. 저장 시각이 잘못되면 처리를 중단한다. 저장 시각까지의 `official_board` 항목 중 오산시·시의회·도시공사 HTTPS 주소만 허용한다. `getCitizenEvents`는 최근 30일 자료에 시 공식 블로그 및 아래 세 기관의 유튜브 발행분을 더한다. 추가 RSS·Atom은 URL 또는 공백 제거 제목이 앞선 항목과 같으면 제외한다. 저장한 `official_board` 안의 중복은 편집 과정에서 대조해야 한다. 발행처별 실패는 `board_fetch_status`의 `unavailable`로 남기며 읽힌 자료를 유지한다. 추가 글 유무에 따라 `source_mode`는 `mixed` 또는 `snapshot`이다. |
| `/api/calendar`와 `/api/nearby`의 `events` | 두 경로는 `events.json`을 직접 읽어 `regionalNews`에 전달한다. 현재 파일의 기관 저장본과 위의 실시간 합성 응답은 서로 다른 입력이다. 발행기관·주소·게시 시각의 근거를 검증하며 최대 30일 이내, 최대 8건이다. 주변 조회는 해당 동 또는 전체를 대상으로 한다. 오래된 민간 기사, 공시송달, 선거운동, 후원계좌, 미래·불명확한 시각을 제외한다. `/api/calendar`는 일반 소식 파일을 못 읽어도 행사 일정을 반환한다. |
| `/api/osan-notices` | `osan-notices.ts`에서 시청 `ptIdx=111` 공지의 검토한 `bIdx`만 선별한다. 30일이 지나면 사라진다. 새 공지를 추가하려면 저장본과 허용 번호를 모두 수정한다. `fetchedAt`은 보관 시각이며 읽기 실패 시 `items: []`와 `fetchedAt: null`이다. 브라우저 60초, 공유 캐시와 화면 재조회 30분이다. |
| `/api/municipal-documents?kind=minutes` 또는 `?kind=manual` | [시청 위원회 심의](https://www.osan.go.kr/portal/bbs/view.do?bIdx=279417&ptIdx=169&mId=0201060000), [업무편람](https://www.osan.go.kr/portal/bbs/view.do?bIdx=279274&ptIdx=341&mId=0112010000)을 `municipal-minutes.ts`에 직접 정리한다. `live/portal-board.ts`는 게시일로부터 각각 365일·550일 미만, 게시일 ≤ 확인일 ≤ 오늘인 검토본만 허용한다. `stale: true`, `fetchedAt: null`이며 확인일은 `reviewedAt`을 본다. 결과가 있으면 브라우저 5분·공유 30분, 없으면 30초·60초다. [주민참여예산 회의록](https://pb.lofin365.go.kr/osan/committee/committeeOperList)의 PDF 쪽수와 집계는 [시정 문서 안내](municipal-manual.md)를 따른다. |

**시간과 출처 검증.** `scripts/check-events.test.mjs`, `check-source-dates.test.mjs`, `check-portal-board.test.mjs`를 실행한다. 기관 소식 추가 후 원문 제목, 저장 시각과 발행 시각의 선후, 동일 식별자의 중복, 만료 후 빈 목록을 확인한다.

## 2. 일정·공지와 모집 일정

1. [오산시 교육포털 오늘e](https://www.osanedu.go.kr/app/app0101/selectBsnsView.do), [도서관 공지](https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostList.do), [육아종합지원센터](https://www.osanchild.or.kr/board/list.asp?BoardID=0001), [아이드림센터](https://www.osanidream.or.kr/book/book_info.asp) 등의 프로그램 상세와 운영 공지를 직접 대조한다. 방문할 장소·대상·비용·신청 URL·정정 여부를 살핀다. 공지와 실제 수업 장소가 다르면 수업 장소를 적는다.
2. 기본 일정은 `data/local_events.json`, 추가로 검증한 공지는 `live/verified-notices.json`, 주민자치 강좌·개별 회차는 `community-courses.json`과 `community-lessons.json`을 대조한다. `municipal-calendar.ts`의 이용 제한·특별 휴관·예매 개시일은 `map/municipal-{culture,libraries,welfare}.json`의 시설명 및 원문과 연결한다. 다음 달 휴관을 이전 달에서 추정하지 않는다.
3. `loadNeighborhood`가 `noticeKey`로 중복 원문을 정리하고 검증한 공지와 기관 일정을 합친다. `live/local-refresh.ts`가 추가하는 나이스 일정의 권한·저장·누락 대응은 [동네 공지와 학교 일정](local-notices.md)을 따른다. 교육 API가 중단돼도 수동 확인분을 보존한다.
4. `event-calendar.ts`는 시작과 끝의 차이가 2일 이상인 행사와 월별 강좌를 기간 목록으로 분리한다. `life-timing.ts`에서 접수·대기·행사 회차·휴관·후속 일정을 구분한다. `current-articles.ts`는 마감 뒤 열린 화면도 다시 판정한다. 선착순 공지에 임의의 마감 시각을 넣지 않는다. 공유 링크는 `calendar-link.ts`가 날짜·분류·공개 ID만 사용한다.

집 등록 전에는 일정·지원·세부 공지 화면을 열었을 때 공개 일정 `/api/calendar`를 5분마다 조회한다. 응답 캐시는 브라우저 30초·공유 60초이며 오류 시 직전 공개 일정이 있으면 유지한다. 등록 후 `live/poll-nearby.ts`가 집 좌표를 `/api/nearby`의 POST 본문으로 전송한다. 개인별 응답은 `no-store`이며 평소 10분마다 새로 읽고, 한국 날짜가 바뀌면 일찍 다시 읽는다. 제한 시간은 20초이며 실패 시 10초→30초→60초 간격으로 재시도한다. 이전 자료의 수신 시각과 재시도 동작을 확인한다. 전체 생활 자료와 일정 갱신 상태는 `/api/life`의 `events`와 `refresh`에서 점검한다. 같은 배포 인스턴스에서 `readShipped`는 고정된 공개 입력만 한 번 읽고 동결한다. 실패한 파일은 다음 요청에서 다시 읽는다. `readIncoming`으로 읽는 개별 파일이 없거나 파싱에 실패하면 관련 목록이 비어 보일 수 있다.

검증은 `check-notice-feed`, `check-notice-closures`, `check-dong-notices`, `check-event-calendar`, `check-calendar-applications`, `check-municipal-calendar` 테스트를 사용한다. 실제 화면에서는 같은 행사의 신청일·방문일·휴관일을 각각 열어 비교한다. [행정동별 대조 방법](dong-coverage.md)도 참고한다.

## 3. 시정 활동·개인 SNS·장소 영상

### 인물과 기관 구분

- [열린시장실](https://www.osan.go.kr/mayor/main.do), [국회도서관 의원 정보](https://ampos.nanet.go.kr/activityCongressDetail.do?congress_no=G1900002), [시의회 현역 의원](https://www.osancouncil.go.kr/council/kr/member/name.do) 기준으로 `live/civic-leaders.json`, `live/civic-council.json`의 프로필과 채널을 대조한다. 인물이 바뀌면 `civic-feed.ts`의 `terms`, `live/civic-posts.ts`의 발행자, 아래 채널 ID도 함께 검토한다. 게시일과 조회일이 모두 임기 안이어야 한다.
- `civic.json`은 [시의회 회의록](https://www.osancouncil.go.kr/council/viewer/minutes/4120.do)·언론보도·의원 영상 등 편집한 기본 목록이다. `/api/civic-feed`는 이 목록에 `events.json`의 시의회 보도, 시장 블로그와 국회의원 영상을 합친다. 중복 URL은 편집본을 우선하며 회의와 보도자료가 연결된 경우 한 카드에 원문을 함께 둔다. `civic-publication.ts`에서 실제 게시자와 채널을 확인한다. 회의 참석이나 타인의 언급만으로 개인 SNS 글로 분류하지 않는다.
- 네이버 공개 RSS는 [오산시청](https://rss.blog.naver.com/osan_si.xml)·[시장](https://rss.blog.naver.com/yooa0618.xml) 30일, [국회의원](https://rss.blog.naver.com/chajiho5301.xml) 180일 범위를 사용한다. `live/civic-posts.ts`가 계정과 URL·발행 시각·제목을 확인해 사생활·후원·선거·연락처를 거른다. `live/civic-reading.ts`의 수동 요약은 게시물 주소와 날짜가 일치할 때, 승인한 짧은 인용은 현재 발행 내용에 문구가 있을 때만 쓴다. 국회의원 블로그는 `mpBlog` 최대 6건으로 별도 전달한다. 의원별 페이스북·인스타그램 등은 검증한 공개 링크를 제공한다.
- [국회의원 유튜브 Atom](https://www.youtube.com/feeds/videos.xml?channel_id=UC4MYU9cTj7bbmw78J29VtuA)은 채널 ID·이름과 게시 시각을 검증하고 지역·의정 관련 제목을 선별한다. 영상 설명과 외부 홍보 링크는 옮기지 않는다.
- 발행 채널은 각각 30분 캐시한다. `/api/civic-feed`와 화면은 가장 먼저 만료되는 원본에 맞추고 일부 발행처 실패 시 1분 뒤 다시 시도한다. 블로그나 의원 영상 조회가 실패하면 직전 합성 목록에서 해당 글·영상을 되살리지 않는다. 전체 요청 실패 시 `CivicFeed.tsx`가 편집본으로 돌아간다. 선택한 인물·지역·주제는 화면에서만 거른다.

### 인물별 페이스북 글과 사진

[시의회 명단](https://www.osancouncil.go.kr/council/kr/member/name.do)과 [의원별 계정](../src/lib/live/civic-council.json), [시장·국회의원 계정](../src/lib/live/civic-leaders.json)을 구분한다. `checkedAt`은 출처를 점검한 날짜이고 채널의 `timelineCheckedAt`은 [Meta 페이지 플러그인](https://developers.facebook.com/docs/plugins/page-plugin/)에서 글이 실제로 보였는지 점검한 날짜다. 계정 주소 형식이나 팔로워 수로 가용성을 결정하지 않는다.

|2027년 1월 2일 비로그인 화면|계정|서비스 동작|
|---|---|---|
|게시물 표시|조미선, 김상미, 조용호, 차지호|`timeline: true`일 때 사용자가 누르면 내부 보기를 열고 하단 원문 링크를 유지|
|프로필 카드만 표시|권혁만, 김민희|페이스북에서 열기|
|빈 화면|김종욱, 정윤영, 유종대, 박창선|페이스북에서 열기|

[인물 선택](../src/components/CivicPeople.tsx) 시에는 Meta에 요청하지 않는다. [페이스북 창](../src/components/CivicFacebook.tsx)에는 페이스북 원문 주소와 표시 설정만 넣는다. 프로필 카드나 빈 화면으로 계정의 공개 설정 또는 게시물 유무를 판단하지 않는다. 외부 게시물과 사진은 수집하거나 저장하지 않는다. 의회 홈페이지에서 제공하는 활동사진과 의정 기록은 개인 페이스북 게시물과 별도로 안내한다.

계정·플러그인이 바뀌면 비로그인 브라우저에서 전체 명단을 대상에 넣어 검토한다. 공식 플러그인의 `href`에는 확인한 계정 URL만 사용하고 `tabs=timeline`과 `locale=ko_KR`로 모바일·큰 화면을 비교한다. 이번에 324×466으로 모든 계정을 확인하고 글이 없는 6곳은 500×680에 표지 표시 설정을 바꿔 재확인했다. HTTP 200과 iframe 로드 이벤트만으로 글이 나온다고 판단하지 않는다. 확인한 상태와 날짜, 위 표, [회귀 검사](../scripts/check-civic-feed.test.mjs)를 함께 갱신한다. [브라우저 검사](../scripts/check-civic-people.mjs)는 기본으로 외부 연결을 모의한다. `--live`는 현재 활성화한 계정의 연결 확인용이며 게시물을 읽지 않는다.

### 장소별 글과 영상

**장소 글.** `/api/local-posts`는 시청과 시장 RSS에서 언급한 공공시설을 `live/map-posts.ts`의 시설명과 대표점에 연결한다. 동 이름이나 개인 주소로 추정하지 않는다. 장소별 한 건을 게시일 포함 최대 14일까지 표시하고 제목에 명시된 행사일에 따라 더 일찍 내린다. 취소·정정 공지를 확인한다. 두 RSS 중 하나가 실패하면 모집·행사 홍보 노출을 줄이고 정정 안내를 우선한다. 정상 시 브라우저 60초·공유 30분, 일부 실패 시 15초·60초다.

**장소 영상.** `live/youtube.ts`가 [오산시](https://www.youtube.com/feeds/videos.xml?channel_id=UCkRgpCI9xcjIiZ4q1i9VuVA), [오산문화재단](https://www.youtube.com/feeds/videos.xml?channel_id=UCj8y1VyEfAvnhHJ9_q_cWtQ), [시립미술관](https://www.youtube.com/feeds/videos.xml?channel_id=UCZ6xtb4UTIIdbWm0y3MPU3g) Atom XML을 30분씩 공유한다. `live/place-videos.ts`의 편집 목록에서 피드 밖으로 밀려난 영상은 [YouTube oEmbed](https://www.youtube.com/oembed) JSON으로 제목과 채널을 최대 하루 캐시해 대조한다. 공개 상태를 확인할 수 없는 제목은 내린다.

- `/api/place-videos`는 장소명이 확인되는 새 발행분과 검증한 영상을 모은다. 일반 소식은 게시일 포함 30일, 행사에 연결한 영상은 일정 종료일을 적용한다. 자료 영상은 목록에서 볼 수 있고 지도 위 최신 소식에서 제외한다. 서버 합성 목록은 5분, 공유 응답은 정상 30분·부분 실패 5분이다.
- `LocalPosts.tsx`는 두 목록을 평소 30분마다 조회한다. 부분 실패 시 글은 1분, 영상은 5분 뒤 다시 요청한다. 화면 이동이나 확대에 따라 재조회하지 않는다. 한국 자정과 탭 복귀 때 노출 기간을 다시 계산한다.
- 재생을 선택할 때만 `/api/place-videos/players`에서 [YouTube Data API videos](https://www.googleapis.com/youtube/v3/videos) JSON을 확인한다. 서버가 도시 공통 목록 최대 50개를 묶어 공개·채널·삽입 허용·처리 완료·아동용 여부·국내 지역 제한·연령 제한·생방송 상태를 확인한다. 상태 조회는 30분, 허용 ID 응답은 브라우저 60초·공유 5분이다. 서버 권한이 없으면 빈 목록, 외부 오류면 503과 빈 목록을 반환하며 원본 시청 링크를 유지한다.

[발행처 점검](../src/lib/live/publisher-check.ts)은 매일 오전 5시대에 위 세 블로그와 네 영상 채널을 같은 검증기로 확인한다. 해당 임기가 끝난 계정은 건너뛴다. 검증된 후보 수는 장소 연결·중복 제거 전 수량이며 화면에 보이는 글 수와 다르다. [XML 읽기](../src/lib/live/feed-xml.ts)는 2MiB를 넘기거나 문서 끝과 반복 항목이 잘린 응답을 실패로 처리한다. 응답이 정상이고 선별한 글이 없는 경우는 0건이다. 점검은 화면 요청과 별개이며 하루 한 번의 정상 결과가 현재 정상임을 보장하지 않는다.

`/api/events`, `/api/local-posts`, `/api/civic-feed`, `/api/place-videos`는 기여한 발행처의 만료 시각과 한국 자정 중 이른 쪽까지 유효하다. `validUntil`은 유닉스 밀리초다. 일부 실패 시 재조회 간격은 최대 1분, 장소 영상은 최대 5분이다. 발행처가 정상일 때도 서버와 CDN, 브라우저의 캐시 시간을 더해 쓰지 않는다. 조회에 인자를 붙이면 원본을 호출하지 않고 거절한다.

검증은 `check-publishers`, `check-civic-feed`, `check-civic-posts`, `check-map-post`, `check-place-videos`를 실행한다. 계정명만 같은 게시물, 취소 후 남은 홍보 글, 삭제된 영상, 임기 밖의 기사를 확인한다.

## 4. 복지·사업 지원과 공사·개발

| 영역 | 원자료와 가공 | 갱신 및 확인 |
| --- | --- | --- |
| 지역 지원 | [시청 분야별 안내](https://www.osan.go.kr/depart/contents.do?mId=0406090100), [아이사랑 공지](https://www.childcare.go.kr/web/board/BD_board.view.do?bbsCd=9091&seq=20260306174550520), [경기도 일자리 지원](https://job.gg.go.kr/jobSprt/detail.do?seq=2423) 원문을 `data/osan_life.json`의 `support_programs`에 정리한다. | `loadNeighborhood`가 대상·금액·지급 연차·신청 방법·연락처를 구성한다. `valid_until`이 지났거나 별도 시설·충전 서비스로 연결되는 `site_id`·`service_link` 항목은 지원 목록에서 뺀다. |
| 전국 복지 | `data/welfare.json`은 한국사회보장정보원 중앙부처 복지서비스 자료(공공데이터포털 15083323, 기준 2026-08-19)에서 가져온 461개 프로그램이다. 각 행의 [복지로 원문 예시](https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId=WLF00003206&wlfareInfoReldBztpCd=01)와 담당 부처를 대조한다. | `/welfare`는 오산 지원과 전국 공통을 분리하고 전국 사업을 부처별로 거른다. 저장소에서 이 자료의 자동 갱신기를 확인하지 못했다. 교체 시 기준일·항목 수·원문 ID·담당 부처를 확인한다. |
| 생활 혜택 | `benefits.ts`의 [정부24 서비스별 상세 예시](https://www.gov.kr/portal/rcvfvrSvc/dtlEx/400000000107)와 담당 부서 안내를 대조한다. `Benefits.tsx`에 지역별 목록·신청 조건·전화·직접 링크가 있다. | [정부24 공공서비스](https://www.data.go.kr/data/15113968/openapi.do) 상세 `serviceDetail`에서 고정한 9개 ID를 한 건씩 최대 3건 동시 조회한다. `GET /api/benefits`는 추가 인자를 받지 않는다. `ODCLOUD_SERVICE_KEY`는 서버 인증 헤더에만 쓴다. 운영 서버는 정제한 9종을 한 묶음으로 저장한다. 완전한 응답은 최대 12시간 유효하다. 화면을 열어둔 경우에도 `validUntil`이 지난 추가 정보는 다시 조회하며 갱신 대기 중인 예비 응답은 최대 1분만 사용한다. 불완전하면 외부 조회는 4시간 대기하고, CDN에 부분 응답을 최대 5분 둔다. 오전 5시대 [점검](production.md#daily-refresh)과 화면 진입은 같은 예약을 사용한다. 브라우저는 최대 5분간 재사용하며 CDN과 브라우저 모두 한국 자정과 조회 후 12시간 중 이른 기한을 넘기지 않는다. 열어 둔 화면은 유효기간이 끝나면 추가 안내를 지우고, 화면이 보일 때만 다시 확인한다. 실패한 건도 검토한 원문 링크와 신청 조건을 유지한다. ‘상시’로 경기민원24의 출생연도 제한을 덮지 않는다. `check-benefits.test.mjs`와 `check-benefits.mjs`에서 검증한다. |
| 기업·협동조합 | [중소벤처기업부 수정 공고](https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=310&bcIdx=1073564)와 [기업마당](https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128526)의 원문·첨부에서 신청 기간과 절차를 대조한다. | `BusinessSupport.tsx`에서 한국 시간에 따라 표시한다. 예산 소진은 자동 확인하지 않는다. 정정·종료 시 [사업별 기록](business-support.md)과 화면을 함께 수정한다. |
| 공사·개발 | [시의회 본회의](https://www.osancouncil.go.kr/council/viewer/minutes/4111.do), [감사 회의록](https://www.osancouncil.go.kr/council/viewer/minutes/4108.do), [시청 고시](https://www.osan.go.kr/portal/saeol/gosi/list.do?mId=0302010000)와 관련 자료를 `data/changes.json` 및 `data/osan_life.json`의 `constructions_and_closures`에 편집한다. | `visible_until`은 화면에 남기는 마지막 날이다. `bid_closes_at`은 업체 입찰 마감이다. 시민 의견 제출은 `public_comment_deadline`과 `how_to_comment`가 근거다. 공사 계획과 실제 이용 제한을 구분한다. [사업별 쪽수와 종료일](neighborhood-changes.md)을 대조한다. |

편집 자료 변경은 파일을 교체하고 다시 배포한 뒤 반영된다. 확인할 테스트는 `check-business-support`, `check-life-content`, `check-neighborhood-changes`다.

## 5. 쓰레기·생활정보 목록

**배출 시간과 수거 연락처.** [전국 표준데이터](https://www.data.go.kr/data/15025450/standard.do)의 [경기오산시 파일](https://file.localdata.go.kr/file/household_waste_info/info) CSV, [시청 배출 안내](https://www.osan.go.kr/depart/contents.do?mId=0602010000), [수거업체별 법정동](https://www.osan.go.kr/depart/contents.do?mId=0601050000)을 대조한다. `data/osan_life.json`의 `waste_rules`와 화면용 `waste.ts`의 기준일·요일·전화·가격을 함께 갱신한다.

- 일~금 밤 20시부터 다음 날 05시 직전까지 문전 배출을 안내한다. 한국 시간 00·05·20시와 탭 복귀 때 재계산한다. 명절 미수거 안내, 단지별 RFID, 대형폐기물과 [폐가전 수거 예약](https://www.15990903.or.kr/portal/reserve/reserve.do)은 분리한다.
- `wasteContacts`가 주소의 법정동을 명확히 판별할 때만 담당 업체를 먼저 둔다. 행정동만 있거나 주소가 모호하면 전체 업체를 보여 준다. [배출·연락처 대조 기록](waste-guide.md)과 `check-waste`를 참고한다.

**생활정보.** `catalog-sections.ts`가 시민 화면의 아홉 항목을 정한다. `OsanCatalog.tsx`는 펼친 항목 하나만 `/api/osan-catalog/{category}`에서 받아 브라우저와 응답에 1시간씩 캐시한다. 오류가 나면 해당 분류를 다시 요청할 수 있다. 전체 `/api/osan-catalog`는 과거 자료·집계도 포함한다. 시 파일의 `updated`는 포털 수정일이다. 판매소·주차포털 목록은 수집일을 사용한다.

1. 일곱 자료는 공공데이터포털의 [대형폐기물 요금](https://www.data.go.kr/data/15097803/fileData.do), [의류수거함](https://www.data.go.kr/data/15127124/fileData.do), [착한가격업소](https://www.data.go.kr/data/3082153/fileData.do), [배변봉투함](https://www.data.go.kr/data/15142404/fileData.do), [복지시설](https://www.data.go.kr/data/3072088/fileData.do), [실내 놀이터](https://www.data.go.kr/data/15128240/fileData.do), [체육시설](https://www.data.go.kr/data/15033610/fileData.do)이다. `osan-catalog.json`에 각 CSV 설명 페이지와 ODcloud API 주소가 있다.
2. 공식 API 방식은 `python3 scripts/osan_catalog.py --api --request-budget 20`이다. 숫자는 전체 호출 상한 예시다. `HEADERS`와 등록된 API 주소가 모두 있는 표만 조회하고 나머지는 보존한다. 로컬 파일 방식은 `python3 scripts/osan_catalog.py --cache /경로/공식파일폴더`이며 해당 폴더에 `catalog.json`과 전체 대상 `{id}.csv`가 필요하다. UTF-8 BOM·CP949를 지원한다. 원본 열·행 수·휴대전화 포함 여부와 크기 검사를 통과한 가공본만 저장한다. `--api`는 기존 `api` 주소와 `updated`를 재사용하고 `asOf`만 실행일로 바꾼다. `--cache`는 입력 `catalog.json`의 두 날짜를 유지한다. 매번 포털의 데이터셋 버전과 기준일을 대조한 뒤 해당 주소와 날짜를 함께 고친다.
3. 나머지 두 항목은 [오산도시공사 종량제봉투 판매소](https://www.osuc.or.kr/brd/board/340/L/menu/214) 검토본 `bag-stores.json`과 [주차포털](https://parking.osuc.or.kr/park/introduction) 자료 `map/parking.json`이다. 판매소 좌표는 `python3 scripts/link-bag-stores.py osan.csv --output /경로/review.json`으로 상가정보와 대조한다. 현재 462건 중 상호·주소가 맞는 171건에만 위치를 연결했다. 결과를 검토한 뒤 반영한다.

[오산시 봉투·마대 가격](https://www.data.go.kr/data/15025538/standard.do)은 2026-08-25 기준 오산시 제공 4행의 0원 초과 규격 18개를 2027-01-02에 대조했다. 소량폐기물 마대는 20L당 1,500원, 50L당 2,000원이다. `data/osan_life.json`의 `bag_price_standard`와 `src/lib/waste.ts`의 가격표를 함께 고치고 `scripts/check-waste.test.mjs`로 열 위치를 검증한다. 일반 봉투, 마대, 대형폐기물 스티커는 각각 분리한다. 문전 배출 시간의 기준일과 스티커 권종은 이 파일의 적용 대상에서 제외한다. 판매소 표준 15114144의 좌표는 도로명 건물 대표점과 대조 가능한 510행 중 481행에서 150m 넘게 빗나가 기존 검증 위치를 유지한다.

<a id="verify-files"></a>

### 오산시 배포 파일 교차 검증

[자료 32종](data-sources.md#osan-files) 중 17종은 표시용으로 변환한 행이 있다. 2027-01-01에 포털에서 공식 CSV 17개를 받아 합계 2,480행을 검증했다. [배포 기록](osan-releases.json)의 `published`는 최초 게시일, `modified`는 포털 수정일이다. `edition`은 포털에 실린 배포본명 원문이다. 제목의 날짜, 각 행의 마지막 날짜, `osan-catalog.json`의 `asOf`, [CSV 검증 기록](osan-file-audit.json)의 `checkedOn`은 서로 다른 값이다. 이 검증으로 예전 자료를 최신 자료로 간주하지 않는다. 나머지 15종은 이 절차에서 메타데이터를 비교한다. 일부 자료는 [지도 시설 검증](map-data.md#facility-validation)에서도 원본을 대조한다.

1. `npm run check:sources:portal`을 실행한다. 포털의 공식 파일자료 탭에서 각 CSV 원본을 받아 저장소 밖의 전용 폴더에 `{자료 ID}.csv`로 저장한다. 대상은 [검증 기록](osan-file-audit.json)의 `items` 키 또는 [변환기](../scripts/osan_catalog.py)의 `HEADERS` 키다. 스프레드시트에서 다시 저장하면 인코딩, 선행 0, 줄바꿈이 변할 수 있다. 개인 연락처가 포함될 수 있는 원본은 커밋하거나 작업 로그에 출력하지 않는다.
2. `python3 scripts/osan_catalog.py --verify-files /공식원본폴더`를 실행한다. 원본의 인코딩과 SHA-256, 바이트 수, 헤더 순서, 공백 정리·가격 표기·호칭 선택을 거친 표시 행 수와 내용·순서, 자료 수정일을 검증한다. 오산역 일별 유동인구만 최신 일자를 먼저 보여 주도록 역순으로 보관한다. `--verify-files`는 원장을 덮어쓰지 않는다.
3. 발행기관이 새 파일을 올리면 먼저 변경 내용을 검토한다. 앞 절의 승인된 `--api` 또는 검토한 공식 배포본을 사용하는 `--cache`로 자료를 갱신한다. `--cache`는 32종 전체와 카탈로그가 필요하다. API에 필요한 열이 있고 발급 계정에 사용 권한이 있는지 확인한다. 2027-01-01에 대형폐기물 수수료 변환 API는 현재 설정으로 401을 반환했다. 정부24 조회 성공만으로 개별 변환 API 사용 권한을 판단할 수 없다. 서비스는 검증된 저장본을 읽는다.
4. `python3 scripts/osan_catalog.py --verify-files /공식원본폴더 --evidence-candidate /외부경로/검토본.json`은 17종이 저장본과 일치할 때만 새 파일에 검토용 지문을 만든다. 이전 기록과 대조한 후 검증 기록에 반영한다. `--verify-files`를 다시 실행하고 [저장소와 운영 검사](architecture.md#verify-external)를 마친다. API 버전만 달라져도 입력 열과 소비 화면을 먼저 확인한다.

**검토된 보완 한 건**. [대형폐기물 원자료](https://www.data.go.kr/data/15097803/fileData.do)의 2026-08-25 배포본은 헤더를 제외한 174번째 행에 품목과 분류가 없다. 2027-01-01 [오산도시공사 가격표의 카페트 두 규격](https://www.osuc.or.kr/brd/board/339/L/menu/211?thisPage=1&brdType=&bbIdx=&searchField=title&searchText=%EC%B9%B4%ED%8E%98%ED%8A%B8)을 대조했다. 1㎡ 미만은 2,000원, 1㎡ 이상은 4,000원이다. 두 규격의 분류는 공사가 제공한 ‘생활용품’으로 통일했다. 시 파일의 큰 규격은 ‘기타’였다. `match_carpet_fee`는 날짜·가격·규격·유일성이 모두 맞을 때만 보완한다. 모호한 빈칸은 작업을 중단한다. [요금 표시](../src/lib/catalog-sections.ts)는 두 행을 한 품목 아래 표시하고 날짜가 다른 경우 규격별 날짜를 남긴다.

**자료별 쓰임**. 오산시 병·의원 파일과 공영주차장 파일은 카탈로그 변환 대상이다. 진료시간과 실제 의료시설 배치에는 [의료기관 별도 명부](map-data.md)를 쓴다. 생활정보 주차 탭은 앞서 설명한 주차포털 자료를 쓴다. 2020년 수영장 강습표와 2021년 도로 굴착허가는 보관 자료다. 현재 모집이나 실시간 도로 공사의 근거로 쓰지 않는다.

거리가 필요한 주변 시설은 `/api/neighborhood`의 POST 응답에서 분류별 가까운 다섯 곳을 보여 준다. 공통 시설 원자료만 메모리에 재사용하며 거리 응답은 `private, no-store`다. 분류와 통계는 `check-portal-inventory`, `check-public-stats`, `check-nearby-shops`로 대조한다.

## 6. 상점·오색시장·오색전

| 구분 | 입력과 처리 | 표시 및 장애 대응 |
| --- | --- | --- |
| 주변 생활업종 | [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do) ZIP에서 오산 CSV를 준비하고 [공중위생업소](https://www.data.go.kr/data/15033607/fileData.do) CSV와 `python3 scripts/build-nearby-shops.py osan.csv 15033607.csv --output /경로/review.json`으로 대조한다. `data/places.json`과 기존 시설 중복을 검사하고 `nearby-shops.json`에 선별 결과를 둔다. | `nearby-shops.ts`에서 점포명과 도로명주소를 맞춘 연락처·운영 안내를 보강한다. `home-range.ts`의 주변 반경은 900m, 상점 목록은 2km다. 주소·영업시간을 확인하지 못한 경우 주변 상점의 값으로 메우지 않는다. |
| 업종·인허가 | [일반음식점 지역 파일](https://file.localdata.go.kr/file/general_restaurants/info) CSV와 시청 공고의 변동 사실을 `data/osan_life.json`의 `recent_business_changes`에 기록한다. `recentBusiness`는 명시된 기한을 적용하고 기한 없는 날짜 자료는 45일을 초과하면 제외한다. | `public-exposure.ts`의 `isDining`은 독립된 지도 표시를 제어한다. 목록·통계·시장 내부 점포 자료는 유지한다. `live/restaurant-hours.json`에 등록된 경우에만 해당 일정으로 영업 상태를 계산한다. |
| 지점 운영 정보 | [다이소 공식 매장찾기](https://www.daiso.co.kr/cs/shop)에서 오산 소재 지점만 직접 확인한다. `map/daiso.json`과 지점별 `url`·`hoursSource`·`checkedAt`을 대조한다. 마트는 [롯데마트 정기휴점 예시](https://m.culture.lottemart.com/cu/gus/course/courseinfo/courseview.do?cls_cd=20260441011056)처럼 지점별 휴무 근거를 확인한다. | `python3 scripts/check-daiso-directory.py`는 저장된 지점과 필드를 오프라인으로 검사한다. 실행만으로 영업 지속이나 확인일을 갱신하지 않는다. |
| 시장 내부 점포 | [온누리상품권 가맹점](https://www.data.go.kr/data/3060079/fileData.do) CSV와 상가정보 ZIP을 `python3 scripts/build-osaek-directory.py onnuri.csv shops.zip`으로 가공한다. 건물별 도로명과 상호·층·호실 예외는 [골목별 대조 기록](osaek-market.md)에 있다. | `map/osaek-shops.json`은 `/market/osaek` 전용이다. 같은 건물은 묶어 보여 준다. 등록 정보로 당일 영업이나 임시 좌판을 추정하지 않는다. |
| 오색전 | [경기 지역화폐 가맹점](https://www.data.go.kr/data/15058640/openapi.do)의 [공식 JSON API](https://openapi.gg.go.kr/RegionMnyFacltStus)로 `node scripts/build-osaek-pay.mjs`를 실행한다. 공식 파일이 있으면 `--csv 파일.csv --as-of YYYY-MM-DD`를 사용한다. | 시설과 매칭할 후보 파일 `osaek-pay-data.json`을 `osaek-pay.ts`가 읽는다. 상호·도로명·건물번호가 같고, 양쪽에 적힌 층·동·호가 일치해야 연결한다. 중복이면 보류한다. 페이지가 겹치면 기존 점포의 누락 상호를 재조회하고 여전히 부족하면 페이지 크기 877, 711, 967 순으로 각각 최대 한 차례 더 대조한다. 같은 등록번호의 상호나 주소가 바뀌면 중단한다. 조회 실패·표본·필수 업종 누락 또는 중복 제거 후 가맹점 번호 수와 원본 총수가 다르면 기존 목록을 유지한다. 이때 공식 CSV와 기준일을 대조한다. [시 공식 사용처 찾기](https://www.osan.go.kr/money/front/member/search.do)를 안내한다. 온누리 등록과 구분한다. 당일 검토 명부가 있으면 재조회 없이 반환한다. 날짜가 바뀌면 [공유 갱신](../src/lib/live/public-directory.ts) 중 최근 30일 검토본을 먼저 제공한다. 2027-01-01 대조 예시로 첫 조회 중복 428건을 보완해 고유 등록번호 7,073건과 원본 총수를 맞췄고 앱 등록 장소 490곳과 연결했다. |

**이용자 제보.** `community-mode.ts`와 `community-policy.ts`는 입력이 가능한 가게를 제한한다. `src/features/community/ShopFeedback.tsx`가 `/api/reports`와 `/api/posts`에 연결된다. 이는 시민 입력이며 공식 운영시간과 별도로 표시한다. 원격 환경에서 기능이 꺼져 있으면 공개 조회는 빈 목록, 등록은 503이다. 켜져 있어도 응답을 공유 캐시에 넣지 않는다.

- 휴무·공사 제보는 6시간 뒤 만료한다. `hidden` 처리된 제보는 제외한다. 가게 소식은 검토 대기 후 승인된 글만 작성일부터 30일 이내 공개한다. 조회 실패 시 오류 상태와 재시도를 확인한다.

<a id="osaek-pay"></a>

### 오색전 사용처 조회

[생활편의 → 오색전 가맹점](https://osan-twin.vercel.app/#osaek-pay)은 우리집을 저장하기 전에도 이용할 수 있다. [목록과 상세](../src/components/OsaekDirectory.tsx)를 열 때 [오산시 공개본](https://osan-twin.vercel.app/api/osaek-pay)을 한 번 받는다. [검색과 지도 선택](../src/lib/osaek-search.ts)은 브라우저에서 처리한다. 최초 지도에는 전체 명부와 기존 장소 배지 인덱스를 넣지 않는다. 선택한 상호와 입력 주소, 집 좌표를 가맹점 API에 보내지 않는다. 시청 확인은 이용자가 누른 등록 상호를, 카카오맵은 도착지만 전달한다.


- [가맹 명부 경로](../src/app/api/osaek-pay/route.ts)는 오산시 단일 요청만 받는다. [공식 API 조회기](../src/lib/live/osaek-register.ts)는 배지 생성 도구와 공유한다. 고유 가맹번호 수와 원본 총계가 다르면 페이지 크기를 달리해 대조한다. 운영 요청에는 상호 재조회가 없다. 42초를 넘기거나 원본 총계, 같은 번호의 점포 내용이 달라지면 중단한다.
- [공개 필드 선별](../src/lib/live/osaek-directory.ts)은 `SIGUN_NM`, `LEAD_TAX_MAN_STATE_CD`, 상태명, 폐업일을 먼저 확인한다. 오산시 도로명·건물번호가 있어야 하고 `INDUTYPE_NM`은 경기도 업종명이다. 상호와 건물번호가 같으면 한 곳으로 센다. 사업자번호, 가맹번호, 상세 호수, 지번은 내려보내지 않는다. 서비스의 편집 범위로 상품권 단독·단란주점 등은 제외한다. 서로 다른 상호는 실제 한 매장이어도 별도 결과일 수 있다. 조회일은 영업 상태와 결제 단말기의 승인 여부를 뜻하지 않는다.
- `REFINE_WGS84_LOGT`와 `REFINE_WGS84_LAT`를 [행정동 경계](../src/lib/home-candidate.ts)로 검사한다. [주소록](../src/lib/home-addresses.json)과 일치하는 건물의 대표점으로 보완하되 법정동 충돌, 150m 초과 차이 또는 동일 상호·건물의 여러 좌표가 30m를 넘게 벗어나면 매장 좌표를 보류한다. 단, 단일 등록이고 단지 주소가 유일한 정확 일치(`exact_road_match`)이며 법정동과 경계로 구한 행정동까지 일치하면 별도 단지 대표점으로 안내한다. 가맹점 좌표가 유효하면 단지 중심으로 옮기지 않는다. 8개 행정동, 전체 5,000~12,000건, 공개 65% 이상, 위치 80% 이상, 업종 75% 이상이 이번 배포의 이상 감지 기준이다. 범위를 벗어나면 원본 변경을 먼저 확인한다.
- 정식 키는 운영 서버에서만 사용한다. 원본 요청은 저장하지 않는다. 한국 날짜별로 공개본만 공유한다. 운영 공유 명부는 한국 자정까지 유효하다. 서버 인스턴스는 확인한 공유본을 최대 1분, CDN과 브라우저 메모리는 최대 6시간 재사용한다. 유효한 당일 검토본은 원본을 다시 읽지 않는다. API 중단 시 30일 이내의 [검증 저장본](../src/lib/live/osaek-reviewed.json)을 조회일 그대로 쓴다. 화면은 최대 5분 뒤 공유 상태를 읽고, 원본 처리 중에는 1분 이내에 다시 확인한다. 원본 조회 실패 시 외부 재시도는 8시간 뒤 또는 다음 한국 날짜다. 명부가 교체되면 열린 상세와 지도 표시도 같은 상호·주소로 다시 대조한다. `archived`는 저장본 사용, `stale`은 조회일이 오늘보다 앞선다는 의미다. 저장본도 만료되면 503을 반환하며 시청 사용처 링크를 유지한다.
- 시설과 시장 점포 상세에서만 [가맹 후보](../src/lib/osaek-pay.ts)를 찾고, 일치한 경우에만 [표시 여부](https://osan-twin.vercel.app/api/osaek-pay?view=badges)를 받는다. [가맹 표시](../src/lib/osaek-badges.ts)는 전체 명부와 같은 서버 자료·호출 한도를 쓴다. 490곳 기준 응답은 약 600바이트다. 요청에는 상호와 좌표가 없고 응답에도 주소가 없다. `revision`이 후보 파일과 맞아야 한다. 후보 명단은 추가·변경할 때 별도 대조한다.
- 같은 상호·주소가 최신 명부에서 빠지거나 중복되면 표시를 없앤다. 이전 명부만 있으면 조회일과 ‘오색전 가맹 이력’을 표시한다. `validUntil`이 지나면 현재 표시를 지우고 새 응답으로 다시 판단한다. 기한이 지난 명부나 응답 오류로 결제 여부를 추정하지 않는다.
- 2027-01-02 조회분은 7,073개 등록번호에서 6,452개 상호·주소 조합이 남았다. 6,443건에 지도 위치가 있고 그중 141건은 단지 대표점이다. 9건은 주소만 남긴다. 이는 그날의 점검 기록이며 운영 건수는 매일 다를 수 있다. 기존 상세 배지 파일의 490개와 구분한다.
- [저장본 확인](../scripts/import-osaek-directory.mjs)은 `node --experimental-strip-types scripts/import-osaek-directory.mjs`로 실행한다. 운영의 오늘 응답 또는 정식 키가 있는 서버에서 `--direct`로 경기도 원본과 비교한다. 저장본 재응답·오래된 조회일·비정상 변동은 거부한다. 변경 건수와 업종·위치를 검토하고 같은 명령에 `--write`를 붙인다. 조회 날짜만 편집하지 않는다.
- [가맹점 검증](../scripts/check-osaek-stores.test.mjs), [API 검증](../scripts/check-osaek-directory-api.test.mjs), `node scripts/check-osaek-stores.mjs URL`과 `--webkit`으로 저장 여부, 동·업종, 바로가기, 선택과 뒤로가기, 같은 건물·단지·좌표 보류, 장애·재시도를 점검한다. 지역화폐와 온누리의 기존 표시는 `node scripts/check-osaek-pay.mjs URL`로 별도 확인한다.

- `check-community`는 격리된 메모리 DB에서 검사한다. 실사용자 글이나 운영 DB를 시험에 사용하지 않는다. 점포·화폐는 `check-nearby-shops`, `check-osaek-directory`, `check-osaek-pay`를 사용한다.

## 7. 공구·도서관 공간·공공시설 예약

`osan-rentals.ts`의 `rentalPlaces`와 `rentalCheckedAt`이 화면 기준이다. 공구·측정기는 [공유누리 자원 상세](https://www.eshare.go.kr/UserPortal/Upv/UprResrcGds/index.do?rsrc_no=FK12R0923747)의 `rsrc_no`, 도서관은 [시 교육포털 대관](https://www.osanedu.go.kr/spc/spc0101/selectApplyList.do?srchwrd=도서관)의 `lrnSpceSeq`로 구별한다. 같은 시설에서도 담당 부서·수령 방법·이용 인원이 달라질 수 있어 `desks`별로 전화와 항목을 묶는다. `rentalsFor`가 시설명·별칭을 대조해 개별 시설에도 같은 안내를 노출한다.

- **점검용 API.** [공유누리 목록](https://www.eshare.go.kr/OpenApi/Info/detail.do?svcNo=1)과 [상세](https://www.eshare.go.kr/OpenApi/Info/detail.do?svcNo=2)는 서버 검토용 POST JSON이다. 두 서비스의 이용 승인을 받은 환경에서 `node --experimental-strip-types scripts/refresh-osan-rentals.mjs`를 실행한다. URL에 인증 정보가 담기므로 요청 전문은 기록하지 않는다.
- **결과 해석.** `live/osan-rentals-api.ts`가 시도 41·시군구 370과 오산시 주소를 검사한다. 목록은 최대 10쪽, 쪽당 100개다. 기존 물품과 측정기만 상세 대조한다. 신규 번호는 `candidates`, 삭제·미승인·유료·사용 제한·수정일 문제 등은 `review`에 남는다. 검토 대상이 있으면 종료 코드 2, 요청이나 검증 실패는 1이다. 조회 객체가 유지되는 동안 성공 결과를 12시간 재사용한다. 프로세스를 새로 실행하면 이 캐시는 없다. 점검 결과를 수동 반영하기 전까지 화면에는 기존 안내가 남는다.
- **공간과 날짜.** [도서관 운영자 안내](https://www.osanlibrary.go.kr/yangsan/menu/10393/contents/40075/contents.do)와 [소리울도서관 두드림홀 상세](https://www.osanedu.go.kr/spc/spc0101/selectApplyDetail.do?lrnSpceSeq=1278)의 층·인원·신청 기간을 직접 대조한다. [맑음터공원](https://www.osan.go.kr/camping/contents.do?mId=0302000000)은 `map/camping.ts`가 선택 날짜의 기본료를 계산하고 [운영사 예약 화면](https://forest.maketicket.co.kr/ticket/GD82)으로 연결한다. 아이드림센터의 [예매 안내](https://www.osanidream.or.kr/book/book_info.asp)와 개별 예매 시작일은 시설 상세와 `municipal-calendar.ts`를 대조한다. 앱에서 실제 재고·잔여석·당첨 여부를 확정하지 않는다.

검증은 `check-osan-rentals`, `check-osan-rentals-api`, `check-municipal-calendar`를 사용한다. UI에서는 `/#rentals`, `/#site-osan-stadium`에서 같은 점프스타터와 전화번호가 나오는지, 신청은 올바른 기관으로 열리는지 확인한다.

## 8. 오산 일자리

- **편집 목록.** [시청 채용](https://www.osan.go.kr/portal/saeol/gosi/list.do?seCode=05&mId=0302040000), [경기도교육청 공고 예시](https://www.goe.go.kr/recruit/ad/func/pb/hnfpPbancInfoView.do?pbancSn=70564), [경기육아종합지원센터 공고 예시](https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSl.jsp?JOSEQ=2378701&flag=Sl) 등에서 사업장·직무·기간·지원 경로를 직접 확인한다. `verified-jobs.ts`에는 원문과 접수 정보를, `job-locations.ts`에는 근무지가 분명한 공고만 기록한다.
- **지역 자료.** [잡아바 기업 채용](https://www.data.go.kr/data/15119896/openapi.do)과 [공공일자리](https://www.data.go.kr/data/15059343/openapi.do)의 JSON 엔드포인트는 각각 [GGJOBABARECRUSTM](https://openapi.gg.go.kr/GGJOBABARECRUSTM), [JobFndtnPublJob](https://openapi.gg.go.kr/JobFndtnPublJob)이다. `live/jobaba.ts`가 표별 최대 3쪽×1,000행, 총 15초로 제한한다. 기업은 제목에 ‘오산’을 넣어 조회한 뒤 근무지역 코드 `4137`과 `오산시`를 모두 확인한다. 공공은 제목의 `[오산시]`를 확인한다. 타 지역 근무, 취소·결과 발표, 식별자 예외와 기간 오류를 제외한다.
- **파일 보강.** 경기데이터드림 [기업](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=BF99Q5LCFU0G5XMU9B8L31468278&infSeq=1)·[공공](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=VAFPYPI2D6NZ5H6KKAI629495055&infSeq=1) Sheet 내보내기 CSV를 순서대로 `python3 scripts/import-jobaba.py YYYY-MM-DD jobs.csv public.csv`에 전달한다. 날짜는 해당 파일의 실제 기준일이다. `live/jobaba-open.json`은 한국 날짜 기준 14일 미만만 사용한다. 제목 검색에서 놓칠 수 있는 기업 공고는 저장본과 계속 합친다. 공공 자료는 API가 전체를 반환할 때 저장본을 대체한다.
- **제한과 오류.** 개발 환경에서는 인증 전 유효한 저장본만 사용하며 `mode: export`다. 운영에서 경기데이터드림 키나 공유 DB가 없거나 저장된 철회 목록을 읽을 수 없으면 잡아바 보관 공고를 보류하고 자체 검토한 채용만 남긴다. 설정 후 요청 실패·수집 범위 초과 시 `partial`을 확인한다. 운영에서는 양쪽 표를 함께 검증한 결과를 최대 6시간 공유한다. 일부만 확인한 경우 공유 명부와 [정기 점검](production.md#daily-refresh) 모두 2시간 동안 추가 원본 조회를 기다린다. `/api/jobs`는 브라우저 재검증을 요구하며 공유 캐시는 한국 자정·다음 접수 경계·최대 1시간 중 이른 시각까지다. 부분 응답은 최대 5분이다. 전체 실패 뒤 검토본도 다음 시도 가능 시각을 넘겨 캐시하지 않는다. 갱신 중 먼저 반환한 검토본은 최대 1분만 유지한다. `Jobs.tsx`는 30분마다, 실패·부분 응답 시 5분마다 재시도한다. 검토본과 마지막 성공분도 `currentJobs`로 다시 계산해 지난 공고를 숨긴다.
- **보관본 대조.** 첫 페이지의 전체 건수와 각 페이지의 예상 길이를 대조한다. 두 번째 페이지에서 무자료 응답이 오면 앞서 검증한 행만 부분 수신으로 처리한다. 민간 제목 필터에 걸리지 않은 오산 공고는 검토본으로 보완한다. 공고명에 붙은 철회·취소·접수 종료 표시는 제목 편집 전에 판별한다. ‘채용 시 마감’이나 ‘조기 마감 가능’은 종료로 처리하지 않는다. 같은 번호가 원본에서 취소 또는 조기 마감되거나, 한 번의 수신에서 서로 다른 접수 기간이 나오면 해당 보관 공고를 다시 붙이지 않는다. 그 검토본에 있는 공고 번호만 제외 목록에 남겨 다음 수집이 실패해도 옛 기한을 되살리지 않는다. 기준일이 다른 검토본에는 적용하지 않는다. 공공은 마지막 페이지까지 정상이면 전체를 교체한다.
- **갱신 시각.** 두 원본 모두 실패하면 운영 집계는 실패로 기록한다. 검토본과 중복 공고를 빼고 이번에 조회한 오산 공고 수만 집계한다. 공고별 `jobaba.checkedAt`은 API 조회 시각이며 검토본에는 기준일만 있다. 응답의 `validUntil`은 공유본의 만료 시각과 한국 자정, 다음 접수 경계 중 가장 이른 시각이다. CDN과 브라우저, WebMCP는 이 시각을 넘겨 응답을 재사용하지 않는다.
- **표시.** ID가 같으면 편집한 공고가 우선한다. 접수 중은 마감순, 접수 예정은 시작순이다. 날짜만 명시한 공고는 그날이 끝날 때 내린다. 날짜를 마감 시각으로 바꾸어 표시하지 않는다. 제휴사 공고는 잡아바의 오산 지역·사업체 또는 직무 검색 결과로 연결한다. `check-jobs`에서 마감 전후, 중복, 부분 응답, 검색 링크를 검사한다.

## 9. 검증 순서

위의 짧은 테스트 이름은 `scripts/이름.test.mjs`를 뜻한다. 다음은 저장소 루트의 Bash 또는 Zsh에서 실행하는 로컬 검사다. 화면 실행이나 외부 접수 없이 날짜·출처·오류·변환 규칙을 검사한다.

```sh
node --experimental-strip-types --test --test-concurrency=3 \
  scripts/check-{events,source-dates,portal-board,notice-feed,notice-closures,dong-notices}.test.mjs \
  scripts/check-{event-calendar,calendar-applications,municipal-calendar,civic-feed,civic-posts}.test.mjs \
  scripts/check-{place-videos,map-post,life-content,neighborhood-changes,business-support}.test.mjs \
  scripts/check-{waste,public-stats,portal-inventory,nearby-shops,osaek-directory,osaek-pay}.test.mjs \
  scripts/check-{osan-rentals,osan-rentals-api,jobs,community}.test.mjs
```

변경한 영역에 따라 `check-calendar-public.mjs`, `check-civic-people.mjs`, `check-place-videos.mjs`, `check-waste-ui.mjs`, `check-rentals-ui.mjs`, `check-jobs.mjs`의 사용법과 고정 날짜를 먼저 읽고 같은 자료를 가진 로컬 빌드에서 별도로 검사한다. 승인·예매·입사지원은 수행하지 않는다. 스냅숏 교체 시 날짜·원문·필드·누락 사유를 대조한 뒤 테스트의 기대값과 `src/app/sources/page.tsx`를 함께 갱신한다.
