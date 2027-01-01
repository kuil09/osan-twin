# 오산 트윈

오산시 공개 데이터로 만든 독립 디지털 트윈입니다. 오산시청 공식 서비스가 아닙니다.

3D 지도는 공개 자료의 건물 윤곽과 높이 정보를 바탕으로 오산을 점토 모형처럼 보여 줍니다. 점토 재질은 [claymation](https://github.com/fournarin/claymation) (MIT, Copyright (c) 2026 Narinthon Yangngam)을 사용합니다. [건물 높이 자료와 추정 기준](docs/building-heights.md)에서 표현 범위를 확인할 수 있습니다.

## 개발 인수인계

처음 참여하면 [아키텍처와 변경·검증 절차](docs/architecture.md)를 먼저 읽어 주세요. [데이터와 API 찾아보기](docs/data-sources.md)에서 정보별 출처, 제공 범위, 가공 파일, 관련 코드와 테스트를 찾을 수 있습니다.

- [지도·좌표와 시설](docs/map-data.md) · [교통·기상·환경](docs/transport-data.md) · [시민 생활 정보](docs/community-data.md) · [교육 정보](docs/education-data.md)
- [외부 교차 검증](docs/architecture.md#verify-external)은 `npm run check:sources:portal`로 포털의 공개 배포 정보를, `npm run check:sources:site`로 운영 다운로드와 생활정보를 대조합니다. [원본 CSV 검증](docs/community-data.md#verify-files)은 저장소 밖의 공식 배포 파일을 사용합니다.
- [출처 등록부](docs/source-catalog.json)는 코드와 함께 관리합니다. `npm run check:sources`는 등록 누락, 문서 링크, 코드와 자료의 지문, 초기 자료의 명단·시각·용량·해시를 대조하며 `npm run build`에서도 실행됩니다.
- 자료와 처리 방식이 달라졌다면 먼저 근거와 기준일을 확인합니다. 문서를 수정하고 `npm run sources:update`로 목록을 다시 만든 뒤 `npm run test:unit`과 관련 화면 검사를 실행합니다. [기여 가이드](AGENTS.md)

## 바로 보기

[오산 트윈](https://osan-twin.vercel.app/)에서 지도를 움직여 시설을 누르면 운영시간과 공지를 볼 수 있습니다. [일정·공지](https://osan-twin.vercel.app/#calendar)는 집을 등록하지 않아도 열립니다.

- 처음 열거나 **집 위치 변경**을 누르면 **현재 위치**와 **주소·아파트 검색**을 이용할 수 있습니다. 지도를 움직여 집 아이콘 아래의 점을 맞춘 뒤 **집 등록** 또는 **이 위치로 변경**을 누르세요. 주소는 일부 건물만 지원합니다. [위치와 주소 처리](docs/usage-privacy.md)
- **생활편의 → 학교·교육**에서 [오산 학교](https://osan-twin.vercel.app/#schools)와 [학원·교습소](https://osan-twin.vercel.app/#academies)를 엽니다. 학교를 고르면 식단, 학사일정과 주간 시간표를 확인할 수 있습니다. 대학은 학사일정 링크, 학원은 동네·분야·과정과 공개 교습비를 안내합니다. [자료 구성과 갱신](docs/education-data.md)
- **일정 달력**에서 날짜를 골라 신청 시각을 확인합니다. 이틀 이내 행사, 접수 시작과 마감, 휴관·재개관처럼 날짜가 확인된 일정을 표시합니다.
- [**장기 행사**](https://osan-twin.vercel.app/#calendar/periods)에는 사흘 이상 이어지는 행사를 해당 월마다 한 번만 표시합니다. 방학과 강좌를 매일 열리는 행사처럼 세지 않습니다.
- [**공지·소식**](https://osan-twin.vercel.app/#calendar/notices)은 행사 날짜가 없는 자료와 기관별 게시물입니다. [시청 연관 메뉴 조사](docs/osan-portal-inventory.md)에서 앱과 연결된 범위를 확인할 수 있습니다.
- 지도 위 **교통 CCTV**는 오산IC 영상으로 시작합니다. 시내 교차로 2곳과 국도·고속도로 17곳을 지도와 도로별 목록에서 선택할 수 있습니다. [오산운동장사거리](https://osan-twin.vercel.app/#cctv/stadium)처럼 지점 바로가기를 열어도 해당 영상 하나만 재생합니다. 국가교통정보센터에 연결할 수 없을 때는 같은 지점의 공개 플레이어로 전환합니다. 집 좌표를 전송하지 않으며 패널을 닫거나 화면을 떠나면 재생을 중지합니다.

### 메뉴에서 바로 열기

| 메뉴 | 주요 동선 |
|---|---|
| 생활편의 | 집 근처 교통과 의료, 쓰레기 배출, [공구·공간 대여](https://osan-twin.vercel.app/#rentals) |
| 일정·공지 | [달력](https://osan-twin.vercel.app/#calendar), 장기 행사, 날짜가 없는 공지 |
| 일자리·지원 | [채용](https://osan-twin.vercel.app/#jobs), [생활 혜택](https://osan-twin.vercel.app/#benefits), 강좌 접수 |
| 공사·개발 | 공사 구간, 개발 계획과 단지 공고 |
| 시정·의정 | [오산시장·국회의원·시의회 활동](https://osan-twin.vercel.app/#civic) |

## 로컬 실행

검증 환경은 Node.js 22.17과 npm입니다. 저장소 루트에서 실행하고 [로컬 홈](http://127.0.0.1:3000)을 엽니다.

```bash
npm ci
npm run dev -- --hostname 127.0.0.1
```

운영 비밀 없이 시작할 수 있습니다. 개발 모드에서 `DATABASE_URL`이 없으면 PGlite가 `.pglite/`에 저장되고 로컬 검토 기능이 열립니다. 개발 서버를 외부에 공개하지 마세요. 운영 빌드를 DB 없이 실행하면 PGlite 데이터가 프로세스 종료 시 사라집니다.

## 운영과 검증

전송 파일을 만들 때는 [운영 절차](docs/production.md#prepare-release)를 따릅니다. `npm run release:prepare`는 현재 Git 커밋으로 배포 파일을 만들고 복원해 검사합니다. 원격 배포를 실행하지 않습니다.

- 운영 기준은 Vercel Production의 Next.js와 Neon Postgres 17입니다. 운영 앱은 제한된 역할로 풀링된 연결을 쓰고 `OSAN_DB_VERIFY_ONLY=1`에서 마이그레이션 이력을 확인합니다. `npm run build`는 Next.js 빌드 뒤 DB 스크립트도 실행합니다. DB 변경 전 [운영 절차](docs/production.md)를 확인하세요.
- 지도와 공개 정보는 로그인 없이 이용합니다. [가게 제보와 게시](src/features/community/README.md)는 운영에서 닫아 둡니다. [익명 통계와 광고](docs/usage-privacy.md)에서 선택·철회·보관 기준을 설명합니다. 광고는 기본 차단합니다. [자료 이용 조건 점검](docs/license-audit.md)에서 지도·영상·공공데이터의 고지와 상업 이용 전 확인 사항을 정리했습니다.
- [출처 및 이용 조건](src/app/sources/page.tsx)과 [공개 소식 갱신](docs/local-notices.md)을 함께 관리합니다. 날씨는 기상청을 우선하고 Open-Meteo 추정값을 구분합니다. 오래된 저장값은 현재 날씨로 쓰지 않습니다.

## 외부 자료 연결

`DATA_PROXY_BASE`는 [중계기](relay/README.md) 주소입니다. 미설정 시 지정 운영 도메인의 버스와 일부 교통 조회는 기본 중계기를 사용합니다. 명시적인 빈 값은 해당 기본 경로를 끕니다. 직접 키가 있는 API와 공개 예보·게시판 요청은 별도로 동작할 수 있습니다. 오프라인 검증은 모의 응답을 쓰세요.

실시간 버스는 `localhost`, `127.0.0.1` 등 코드에서 로컬로 분류하는 호스트에서 기본으로 꺼집니다. 다른 개발 호스트에서는 `OSAN_DISABLE_LIVE_BUSES=1`로 외부 호출을 끕니다. 승인된 중계 경로에서만 `OSAN_LIVE_BUSES=1`을 사용하고 차단할 때는 `OSAN_DISABLE_LIVE_BUSES=1`을 설정합니다. 재난문자는 승인 전 [국민안전24](https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y)에서 직접 확인합니다.

## 데이터와 지도 성능 검증

아파트 자료를 갱신한 뒤 `npm run check:apartments`로 여러 단지에 같은 실거래 집계가 연결됐는지 확인합니다. 중복 후보는 원자료에서 단지와 주소를 재확인합니다. 근거가 부족하면 실거래 필드를 비워 둡니다.

시설 자료 갱신 후 `npm run check:facilities`로 출처 ID, 기준일, 좌표 범위, 행정동별 어린이집 집계와 파일 무결성을 검사합니다.

- 공공데이터포털 전국표준데이터의 시설명 또는 관리번호와 기존 좌표를 소수점 다섯째 자리 반올림 오차 안에서 대조했습니다. 일치한 394곳에 원본 좌표와 `REFERENCE_DATE`를 반영했습니다. `source_id`는 공공데이터포털의 데이터셋 번호입니다. 개별 시설의 현재 운영 상태는 별도 확인이 필요합니다.
- [어린이집 기본정보](https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&svcseq=84&total=42&limit=10)에서 정기 조회, 2026년 11월, 경기도 오산시를 선택한 뒤 엑셀로 내려받았습니다. 시트 기준일은 11월 30일입니다. 186곳 중 184곳은 공시 좌표가 행정동 경계 안에 있었습니다. 나머지 2곳은 `apt_profiles.json`의 도로명과 건물번호가 일치하는 단지 대표점으로 표시하며 `prec=complex_center`로 구분합니다.

Chrome이 설치된 환경에서 프로덕션 서버를 켜고 다른 터미널에서 `npm run bench:map -- 3000 4`를 실행합니다. 인수는 포트와 반복 횟수입니다. 390×844 화면에서 매회 새 브라우저 컨텍스트로 홈과 지도를 엽니다. 캔버스가 나타나고 로딩 문구가 사라진 뒤 지도 라벨이 만들어진 시점까지 측정합니다. 전송량은 `/api/data/` 응답 본문만 포함합니다. 숨겨진 시설·사고·침수 자료가 초기에 로드되면 검사에 실패합니다. 실제 모바일 기기의 GPU 성능과 통신 지연은 별도로 측정해야 합니다.
