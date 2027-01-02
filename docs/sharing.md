# 장소 공유와 미리보기

[공유 버튼](../src/components/SharePlace.tsx)은 장소의 종류·공개 식별자·이름·주소와 카드에 필요한 공개 정보만 받는다. [공개 주소](../src/lib/share.ts)의 호스트는 운영 도메인으로 고정한다. 예를 들어 [오산역](https://osan-twin.vercel.app/?place=site-0mo0flt0ui7zr5)을 공유해도 집, 거리, 검색어, 지도 중심, 기기 시각이나 열어 둔 탭은 주소에 포함되지 않는다. 운영 도메인이 바뀌면 기존 인쇄물과 QR이 계속 열리도록 예전 호스트에 경로와 쿼리를 유지하는 리디렉션을 둔다.

## 주소 처리

- `/?place=종류-공개코드`와 `/market/osaek?place=종류-공개코드`를 [서버](../src/lib/shared-page.ts)에서 해석한다. 같은 요청의 메타데이터와 본문이 결과를 공유한다. 코드 생성은 정규화한 식별자를 짧게 표기하기 위한 것으로 보안 기능이 없다. 해당 경로의 등록 항목과 일대일로 일치해야 한다. 임의의 경로, 외부 URL이나 파일명으로 해석하지 않는다. 누락·만료·중복은 없는 장소로 처리한다.
- [시설 색인](../src/lib/share-directory.ts)은 기존 지도 시설, 학교·행정복지센터, 정류장, 병의원·약국, 도서관, 주변 가게, 대관 시설, 오색시장 점포와 편의시설을 다룬다. [생활시설](local-services.md)은 분류별 자료에서 하나를 찾는다. 결빙 이력은 선택한 기점과 종점을 서로 다른 공개 주소로 연결한다. 공사와 영업 상태는 다시 열 때의 날짜로 판단한다. 서버에서 받는 사람의 집을 조회하지 않는다.
- 병의원과 약국은 중계 목록을 갱신할 때 배포 원본과 ID·명칭·주소가 다른 항목의 공유를 보류한다. 주변 추천이나 운영시간 조회에 실패해도 받은 장소의 지도 모형과 이름은 배포 자료에서 표시한다. 음식점은 지도 표시 대상에서 제외한다. 별도 지도에서도 등록된 의료기관·도서관·학교·행정복지센터·가게는 같은 상세로 공유한다.
- 오색전과 학원은 [등록부 대조](../src/lib/share-eligibility.ts)에서 현재 목록과 배포 자료의 식별자·이름·주소가 일치하고 사용 기간과 공개 범위를 만족할 때만 제공한다. 주소는 도로명과 건물번호까지만 쓴다. 제공기관 정보가 바뀔 수 있으므로 공개 자료를 교체할 때 기존 코드의 유지 여부를 확인한다.
- 수신자는 집을 등록하지 않아도 해당 상세를 볼 수 있다. [홈](../src/components/HomeApp.tsx)과 [오색시장](../src/app/market/osaek/useMarketView.ts)에서 공유 주소를 기존 화면과 연결한다. 공유창에서 뒤로 가기, 닫기, Esc를 모두 점검한다.

## 이미지와 라이선스

[안내 이미지](../src/lib/share-card.ts)는 공유창에서만 생성한다. 글꼴과 로고를 준비한 뒤 시설에 맞는 클레이 그림과 이름·주소·QR을 1080×1080 PNG로 그린다. 안내 이미지 하단에 있는 작은 QR과 별도의 이름 QR은 같은 공개 주소를 담는다. 프로젝트에 설치한 [node-qrcode](https://github.com/soldair/node-qrcode)의 [MIT 고지](../public/licenses/qrcode.txt)를 유지한다. QR 생성용 외부 API나 이미지 업로드는 사용하지 않는다. [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)에서 파일을 지원하면 시스템 공유 메뉴를 사용한다. 파일 저장과 링크 복사는 별도로 제공하고 클립보드 권한이 없으면 선택 가능한 주소를 표시한다.

오픈 그래프와 X 미리보기의 제목·설명·기준 주소에는 서버에서 찾은 공개 정보를 사용한다. Next 15에서는 `metadataBase`를 사용해 루트 주소를 변환하면 검색 매개변수가 잘린다. 최종 절대 URL 문자열을 직접 넣고 응답의 `og:url`과 `canonical`에 코드가 남는지 검사한다. 미리보기 그림은 1200×630 공용 PNG다. 시설별 이미지 생성 요청을 서버에 보내지 않는다. 재생성은 [지도 에셋](map-data.md)을 참고한다.

### 방문용 안내 이미지

- 공유창은 **안내 이미지**를 먼저 열고 **이름 QR**만 다른 형식으로 제공한다. 선택할 때만 렌더러를 읽고, 창을 열 때 전달받은 공개 필드로 파일을 만든다. 배경의 시간표가 갱신돼도 이미 표시된 파일은 유지한다. 스크린 리더도 같은 정보를 읽을 수 있다. 기기 공유를 지원하지 않으면 저장·링크 복사로 이용한다.
- [카드 입력](../src/lib/share.ts)에는 시설 종류·공개 ID·명칭·공개 주소 외에 분류와 이용 정보 최대 3행, 자료 기준일 또는 확인일만 담는다. 연락처는 시설의 유선·인터넷·대표 번호로 제한한다. 공공 신고·상담 단축번호는 시설 안내에 명시된 값만 사용한다. 시설별 표기는 자료에 근거하며 집·직선거리·검색어, 개인의 학급 선택, 당장 변하는 도착 예측과 영업 상태는 넣지 않는다. QR과 링크는 선택한 날짜를 전달하지 않는다. 사진을 받은 사람이 QR을 열면 다시 열람하는 날의 정보를 본다.
- [방문일 계산](../src/lib/visit-day.ts)은 [날짜 선택](../src/components/OpeningHours.tsx)과 [운영시간·연락처](../src/lib/share-visit.ts)에 공통으로 적용한다. 의료·약국·마트·도서관은 서울 날짜를 적고 휴식·휴무·공휴일 예외를 반영한다. 빈 시간표는 휴무로 해석하지 않는다. 공공기관은 일반 운영시간과 별도 접수 마감, 대표 전화와 직통을 구별한다. 공사 내용은 자료 기준일을 병기한다.
- [정류장](../src/lib/bus-share.ts)은 단축번호·노선별 다음 정류장·경유 노선을 담는다. 오산역은 공개 시간표에서 열차 종류와 공항버스 노선만 읽으며 유실물 번호를 예매 문의처로 쓰지 않는다. 학교는 공개 학교 명부와 일치하는 항목의 대표번호 등을 사용한다. [생활시설](../src/lib/local-services/share-facts.ts)은 기기별 시간과 이용 조건·신청 절차를 구분하며 제설함·옐로카펫·지역아동센터는 카드에도 오산시 출처를 쓴다.
- [오색시장](../src/app/market/osaek/MarketGuide.tsx)은 골목·품목, 편의시설과 공영주차장 정보를 기존 공개 자료로 연결한다. 오색전·학원은 등록부 공개 제한을 유지하고 [대관](../src/components/OsanRentals.tsx)은 승인·반납 조건을 넣는다. 공유를 위해 외부 API를 호출하지 않는다.
- 새 종류는 해당 상세에서 `category`, `facts`, `asOf`(자료 기준일) 또는 `checkedAt`(확인일)을 지정하고 긴 이름과 연락처·휴무 조건이 잘리지 않는지 점검한다. 시설마다 [하단 안내](../src/lib/share-card.ts)의 목적지와 공개 링크에서 실제로 할 수 있는 일을 맞춘다.

### 이름 QR

- 공유창의 **이름 QR**은 그림 중앙에 시설의 원래 이름을 손글씨로 적는다. 두 형식은 같은 `shareHref`를 열며, 이름을 URL에 덧붙이지 않는다. 중간 리디렉션이나 추적 코드는 없다.
- [DrawOnQR](https://www.noel-friedrich.de/hqr/drawonqr/)의 그리기 방식과 [QArt](https://research.swtch.com/qart)를 검토하고 프로젝트의 [브라우저 렌더러](../src/lib/name-qr.ts)로 구현했다. 그림을 위해 주소나 패딩을 바꾸지 않는다. [DENSO WAVE의 여백 안내](https://www.qrcode.com/en/howto/code.html)와 [오류 정정 설명](https://www.qrcode.com/en/about/error_correction.html)을 참고했다. 복구 비율을 그대로 가려도 되는 면적으로 해석하지 않는다.
- 기존 경로의 바이트 열을 버전 6으로 인코딩한다. 58바이트 이하에서는 H 등급과 최대 17×13칸, 시장 등 59~74바이트에서는 Q 등급과 최대 15×13칸을 쓴다. 이 버전의 두 등급은 오류 정정 블록이 각각 4개이고 길이가 같다. 직사각형을 모두 바꿔도 영향을 받는 코드워드는 블록당 각각 최대 9개와 8개다. 정정 한도는 각각 14개와 12개다. 외곽에는 4칸 이상 여백을 둔다. 다른 버전의 중앙 정렬 표식을 덮지 않는다.
- 18자를 넘기거나 1080px 출력에서 48px 미만으로 줄여야 하는 이름, 더 긴 주소나 보호된 무늬가 있는 경우에는 전체 이름을 코드 아래에 적는다. 기기 글꼴에 따라 줄 너비가 달라진다.
- [Gaegu Bold 1.00](https://fonts.google.com/specimen/Gaegu) · Copyright 2018 The Gaegu Project Authors · [SIL OFL 1.1](../public/licenses/gaegu.txt). 힌팅을 제외하고 WOFF2로 압축한 224,700바이트 글꼴은 이름 QR을 선택할 때만 같은 출처에서 읽는다. 파일 해시를 주소에 넣고 캐시한다. 1.5초 내에 받지 못하거나 글자가 빠졌으면 기기 글꼴을 사용한다. [공식 원본](https://github.com/google/fonts/tree/main/ofl/gaegu)의 `Gaegu-Bold.ttf`와 `OFL.txt`를 저장소 밖에 두고 [재생성 도구](https://github.com/kuil09/osan-twin/blob/main/tools/qr/build-font.py)의 명령으로 재생성한다. 글꼴을 갱신할 때에는 파일명과 출처 등록부, 사용하지 않는 이전 파일까지 확인한다.

## 변경 시 검증

- `node --experimental-strip-types --test scripts/check-name-qr.test.mjs`에서 정정 블록별 영향 범위와 보호 칸, 이름 줄바꿈, 글꼴 지문을 검사한다. `SHOT_DIR=/tmp/osan-qr node --experimental-strip-types scripts/check-name-qr.mjs http://localhost:3000`으로 브라우저에서 생성한 안내 이미지의 QR과 이름 QR, 글꼴 실패 시 결과를 원래 주소와 비교한다. 다른 빈 폴더와 `--webkit`을 사용해 한 번 더 확인한다. 안내 이미지의 QR은 전체 카드 1080·540·360px에서, 이름 QR은 1080·270px와 180px JPEG에서 판독한다. 저장한 파일과 공개 링크를 검사하며 외부 전송은 하지 않는다.
- Mac에서는 해당 폴더의 이름 QR 명세를 `node tools/qr/assess.mjs /tmp/osan-qr/manifest.json`에 넘긴다. [검사 도구](https://github.com/kuil09/osan-twin/tree/main/tools/qr)는 jsQR·Apple Vision·Core Image로 PNG 원본과 축소·압축·기울임·원근·메신저 카드 모사 등 9조건을 검사한다. 실제 조명·초점·인쇄물과 휴대폰 기종에 따른 판독 성공을 보장하는 시험은 아니다.


- `rtk proxy node --experimental-strip-types --test scripts/check-share.test.mjs scripts/check-share-directory.test.mjs`로 아이콘 해상도·파일 용량·공개 식별자·유효기간·제외 조건을 대조한다.
- 모바일과 데스크톱에서 주소가 긴 시설, 오색시장 매장, 정류장과 생활시설을 각각 열어 저장한 PNG와 QR을 직접 판독한다. `rtk proxy node scripts/check-share.mjs http://localhost:3000`과 `rtk proxy node scripts/check-share-directory.mjs http://localhost:3000`에 필요할 때 `--webkit`을 붙인다. 새 브라우저에서 열어 이름과 주소가 같은지 확인한다. 공유 취소와 복사 실패에서 원래 상세로 복귀할 수 있어야 한다.
- 운영과 로컬의 루트, 시설 주소, 오색시장 응답에서 OG 태그·파비콘과 미리보기 파일을 점검한다. 링크 캐시 갱신과 전송 여부는 각 공유 서비스가 결정한다.

## 길찾기

- `a[data-directions]`에 시설 자체의 `destinationHref`와 공개 주소를 지정한다. 별도 링크를 만들어야 하는 경우 `VisitLink`를 우선 쓴다. 사용자가 입력한 주소, 집, 거리, 조회 조건, 보행 위험 지점과 지도 표현을 위해 옮긴 좌표는 전달하지 않는다. 단지나 건물 위치에는 `precision`을 넣는다.
- AppShell에서 일반 클릭과 Enter만 처리한다. 새 탭 열기와 자바스크립트 초기화 전에는 [카카오맵 바로가기](https://apis.map.kakao.com/web/guide/)로 연결한다. 대화상자는 미디어와 같은 뒤로 가기·초점 복원 규칙을 쓴다. 주소가 없을 때는 좌표를 복사한다.
- [네이버 지도 앱](https://guide.ncloud-docs.com/docs/application-maps-url-scheme-vpc)은 iOS nmap, Android intent로 목적지와 고정된 운영 도메인만 전달한다. 앱 미설치·실행 제한 시 선택창의 웹 검색을 이용한다. [Google 지도](https://developers.google.com/maps/documentation/urls/get-started)는 목적지만 지정하고 이동 수단은 고정하지 않는다. [Apple 지도](https://developer.apple.com/library/archive/featuredarticles/iPhoneURLScheme_Reference/MapLinks/MapLinks.html)는 위치만 표시한다. 경로 제공 범위는 지도별로 다르다.
- [카카오내비](https://developers.kakao.com/docs/ko/kakaonavi/js)는 모바일에서 누른 뒤에만 [공식 SDK](https://developers.kakao.com/docs/ko/tutorial/js-share)를 불러온다. [운영정책](https://developers.kakao.com/terms/latest/site-policies)과 JavaScript 키의 허용 도메인을 점검한다. 버전을 바꿀 때 `src/lib/kakao-navi.ts`의 URL과 SHA-384 무결성 값을 함께 갱신한다. WGS84의 x는 경도, y는 위도다. 앱 실행은 기기·브라우저·설치 여부에 달려 있다.
- `node scripts/check-directions.mjs http://localhost:3000`, `--webkit`과 `--no-navi` 옵션으로 확인한다. 실제 지도 앱 실행과 클립보드 쓰기는 모의 처리한다. 운영 비밀과 공개 앱 키 값은 저장소와 검사 기록에 넣지 않는다.
