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
