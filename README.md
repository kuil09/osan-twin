# 오산 트윈

오산시 공개 데이터로 만든 독립 디지털 트윈입니다. 오산시청 공식 서비스가 아닙니다.

3D 지도는 공개 자료의 실제 건물 윤곽과 높이를 점토 모형처럼 보여 줍니다. 점토 재질은 [claymation](https://github.com/fournarin/claymation) (MIT, Copyright (c) 2026 Narinthon Yangngam)을 사용합니다. 약 9,100동 건물은 키트로 하나씩 빚지 않고, 실제 발자국을 압출한 뒤 같은 점토 재질을 입힙니다.

## 실행

```bash
npm install
npm run dev
```

날씨는 기상청 초단기실황, 초단기예보, 단기예보를 서버에서 갱신합니다. 소식은 공개 게시판·뉴스 피드를 갱신합니다. 실패하면 Open-Meteo와 `data/`의 저장된 자료를 보여 줍니다.

외부 자료는 `DATA_PROXY_BASE`에 적은 중계 서버에서 받습니다. 앱은 사용자에게 API 키를 요청하지 않습니다.

- 버스 위치·도착: `/gbis/location`, `/gbis/arrival`
- 교통: `/its/traffic`, `/its/events`
- 날씨·대기·수위·약국: 기존 중계 경로
- 재난문자: 중계 경로가 열리면 붙입니다.

`DATA_PROXY_BASE`가 비어 있으면 중계를 끕니다. 중계가 켜져 있으면 `GBIS_API_KEY`, `ITS_API_KEY` 같은 키가 있어도 중계만 호출합니다. 중계 쪽 호출 한도를 지키기 위해서입니다.

커뮤니티 기능(글, 댓글, 계정)은 `src/features/community`에 이후 추가할 자리만 두었습니다.

## 로컬에서 실행

Node.js 20 이상이 필요합니다.

```bash
cp .env.example .env.local
npm install
npm run dev
```

브라우저에서 `http://localhost:3000`을 엽니다. `DATABASE_URL`이 없으면 내장 PGlite(`.pglite/`)를 씁니다.

실시간 버스·날씨·대기·수위·교통을 쓰려면 `.env.local`에 중계 주소 `DATA_PROXY_BASE`를 넣습니다. 로컬(`localhost`)에서는 실시간 버스가 기본으로 꺼져 있으니, 확인할 때만 `OSAN_LIVE_BUSES=1`을 넣습니다. 끄려면 `OSAN_DISABLE_LIVE_BUSES=1`입니다.

중계 없이 공공 API를 직접 부를 때만 아래 키를 넣습니다. 중계가 있으면 키는 사용하지 않습니다.

- `DATA_GO_KR_KEY`, `GBIS_API_KEY`, `AIRKOREA_API_KEY`
- `KMA_APIHUB_KEY`, `KMA_AUTHKEY`
- `ITS_API_KEY`, `HRFCO_API_KEY`, `SAFEKOREA_API_KEY`

키 값은 저장소에 올리지 말고, GitHub Actions에서는 같은 이름의 시크릿으로 등록합니다.

프로덕션 빌드:

```bash
npm run build
npm start
```

## 데이터와 지도 성능 검증

아파트 자료를 갱신한 뒤 `npm run check:apartments`로 여러 단지에 같은 실거래 집계가 연결됐는지 확인합니다. 중복 후보는 원자료에서 단지와 주소를 재확인합니다. 근거가 부족하면 실거래 필드를 비워 둡니다.

시설 자료 갱신 후 `npm run check:facilities`로 출처 ID, 기준일, 좌표 범위, 행정동별 어린이집 집계와 파일 무결성을 검사합니다.

- 공공데이터포털 전국표준데이터의 시설명 또는 관리번호와 기존 좌표를 소수점 다섯째 자리 반올림 오차 안에서 대조했습니다. 일치한 394곳에 원본 좌표와 `REFERENCE_DATE`를 반영했습니다. `source_id`는 공공데이터포털의 데이터셋 번호입니다. 개별 시설의 현재 운영 상태는 별도 확인이 필요합니다.
- [어린이집 기본정보](https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&svcseq=84&total=42&limit=10)에서 정기 조회, 2026년 11월, 경기도 오산시를 선택한 뒤 엑셀로 내려받았습니다. 시트 기준일은 11월 30일입니다. 186곳 중 184곳은 공시 좌표가 행정동 경계 안에 있었습니다. 나머지 2곳은 `apt_profiles.json`의 도로명과 건물번호가 일치하는 단지 대표점으로 표시하며 `prec=complex_center`로 구분합니다.

Chrome이 설치된 환경에서 프로덕션 서버를 켜고 다른 터미널에서 `npm run bench:map -- 3000 4`를 실행합니다. 인수는 포트와 반복 횟수입니다. 390×844 화면에서 매회 새 브라우저 컨텍스트로 홈과 지도를 엽니다. 캔버스가 나타나고 로딩 문구가 사라진 뒤 지도 라벨이 만들어진 시점까지 측정합니다. 전송량은 `/api/data/` 응답 본문만 포함합니다. 숨겨진 시설·사고·침수 자료가 초기에 로드되면 검사에 실패합니다. 실제 모바일 기기의 GPU 성능과 통신 지연은 별도로 측정해야 합니다.
