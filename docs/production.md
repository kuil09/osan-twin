# 오산 트윈 운영 절차

[오산 트윈](https://osan-twin.vercel.app/)은 Vercel Production의 Next.js 15와 Neon Postgres 17을 씁니다. 아래 수치는 2026년 12월 31일의 확인 결과입니다. 배포와 요금제 변경 전에 관리 화면의 현재 값과 대조합니다.

## 최신 배포 확인

[구성과 인수인계](architecture.md)와 [출처 등록부](data-sources.md)를 먼저 확인한다. 2027-01-02 기준으로 공공 API는 [vercel.json](../vercel.json)에 지정한 경로만 서울 리전 `icn1`에서 실행한다. 학사일정을 읽는 `/api/calendar`, `/api/nearby`, `/api/life`도 학교 상세와 같은 리전을 사용한다. 그 밖의 함수와 Neon의 기본 배치는 별개다. 교육·채용·혜택 조회에 쓰는 서버 변수는 운영에만 등록했다. 비밀 값은 문서에 보관하지 않는다. [교육 자료의 전수 검사](education-data.md#갱신과-재검증)로 학교별 급식·학사일정·시간표와 학원 목록의 실연결을 구분한다. 아래 표는 그 이전 시점의 확인 이력이다.

운영 반영 전후에 [원본과 배포 결과를 대조](architecture.md#verify-external)한다. `npm run check:sources:site`는 운영 다운로드와 생활정보가 현재 코드에서 만든 공개본과 같은지 검증한다. 정상 배포 표시만으로는 데이터·출처 검증을 마치지 않는다.

<a id="prepare-release"></a>

## 파일 전송 방식으로 웹 배포 준비

일반적인 Git 체크아웃에서는 `npm ci`와 `npm run build`로 빌드한다. Vercel에 소스 파일을 직접 보낼 때는 [배포 준비 도구](../scripts/prepare-web-release.py)로 동일한 커밋을 묶는다. 이 도구는 Git 원격 저장소와 Vercel에 접근하지 않는다. 의존성 설치와 실제 배포는 별도 단계다.

1. 신뢰하는 체크아웃에서 `git status --short --branch`와 `git rev-parse HEAD`로 상태와 커밋을 확인한다. 작업 중인 파일과 스테이징한 파일은 포함되지 않는다. 실제 배포 직전에는 원격 `main`의 SHA도 확인한다. Git, Python 3.9 이상, Node 22.17 이상과 npm을 사용한다.
2. `npm run release:prepare`로 파일 묶음을 만들고 임시 폴더에 복원한다. 복원한 내용으로 출처 등록부를 검사한다. 결과를 보관하지 않으므로 발행 권한 없이도 점검할 수 있다.
3. 전송할 때는 아래와 같이 빈 임시 경로에서 빌드까지 재현한다. `--out`은 저장소 밖에 새 폴더를 만들며 기존 파일을 덮어쓰지 않는다. `--build`는 설치한 의존성을 사용하고 운영 DB·인증키·사용자 환경 파일을 빌드 프로세스에 전달하지 않는다.

```bash
npm ci
npm run check:sources
npm run check:sources:portal
npm run test:unit
out=$(mktemp -d)
npm run release:prepare -- --build --split --out "$out/upload"
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

4. `receipt.json`의 `commit`을 위 두 SHA와 대조하고, `files.json`의 바이트 수와 SHA-256을 전송 직전에 다시 확인한다. `files.json`은 전송용 파일 배열이며 공개 자료로 제공하지 않는다. 영수증에는 커밋, 전송 수, 복원 수, 바이트 수, 지문, 빌드 명령을 기록한다. `--split`을 사용하면 `parts`에 두 전송 파일의 크기와 SHA-256도 기록한다. 해시는 동일한 바이트의 확인에 쓰며 Git·압축 도구 버전이 다르면 압축 결과는 달라질 수 있다.
5. 배포를 승인받은 경우에만 연결된 Vercel의 기존 `osan-twin` 프로젝트와 대상 환경을 확인한다. 아래 절차로 소스 파일 배열을 정한 뒤 프레임워크는 `nextjs`, 해당 배포의 `projectSettings.buildCommand`에는 영수증의 `tar -xzf map-data.tar.gz && npm run build`를 쓴다. `meta.release`에는 커밋을 기록한다. 이 명령을 압축 파일이 없는 일반 Git 빌드에 쓰면 실패한다. 별칭이 `osan-twin.vercel.app`로 연결되어야 하는 운영 배포와 미리보기를 구별한다.
6. 배포가 준비되면 [API와 파일 대조](architecture.md#verify-external), 변경한 화면의 브라우저 검증을 수행한다. 배포 ID, 커밋, 검증 범위를 이슈에 기록한다. 성공 또는 실패 원인 확인을 마치면 작업자가 만든 임시 전송물만 지운다.

### 요청 크기 제한과 파일 참조

2027년 1월 2일 #186 반영 시 Vercel의 단일 요청이 10MB를 넘어 `400 Request body too large`로 거절됐다. `--split`은 같은 커밋을 두 요청으로 나눌 수 있게 준비한다. 도구 자체는 업로드나 배포를 실행하지 않는다.

1. `receipt.json`의 `parts`와 두 파일의 지문을 각각 대조한다. 모두 같은 폴더의 파일을 쓴다. 업로드 자료를 로그에 출력하지 않는다.
2. Vercel 연결의 `upload_file`에 `archive-upload.json`의 값을 전달한다. `requestBody`는 지도 압축 파일의 Base64, `contentLength`와 `xVercelDigest`는 디코딩한 바이트 수와 Vercel 파일 ID다.
3. 업로드가 성공한 경우에만 같은 팀의 `create_deployment`에 `files-ref.json` 배열을 `files`로 넘긴다. 이 배열에는 압축 파일 한 개의 `file`·`sha`·`size`와 나머지 인라인 파일이 있다. `files.json`을 다시 합치면 제한을 초과한다. 요청 크기에 여유가 있는 단일 전송은 원래의 `files.json`만 사용한다.
4. 전송 파일 하나가 9,900,000바이트를 초과하면 도구가 중단한다. 이 값은 프로젝트·대상·빌드 명령을 위한 여유를 둔 로컬 검사값이다. 필요하면 동일한 파일 참조 방식으로 나눌 파일을 늘리고 복원 검사를 갱신한다.

**파일 구성.** `git ls-tree`에서 배포 허용 범위를 고른 뒤 같은 커밋의 `git archive`로 원본과 압축 파일을 만든다. 앱 진입점, 정적 파일, 마이그레이션, 설치·프로젝트 설정은 먼저 전송한다. 데이터, 라이브러리와 컴포넌트, 검증 스크립트, 문서와 출처 검사에 필요한 Worker 소스는 `map-data.tar.gz`에 넣는다. 호스팅 도구가 빌드 전 설정을 바꿔도 검사 시점에는 저장소와 같도록 `package.json`, `next.config.ts`, `vercel.json`, `scripts/migrate.mjs`는 양쪽에 둔다. 두 버전이 다르거나 링크·중복 경로·필수 파일 누락이 생기면 중단한다. 원격 DB의 권한이나 Worker 배포는 검증하지 않는다.

**변경 시.** 새 확장자, 새 최상위 디렉터리나 Worker 의존성은 경로 목록을 검토한다. [복원 테스트](../scripts/check-web-release.test.mjs)도 같이 바꾼다. 파일명 필터는 키 유출 검사가 아니다. 승인된 공개·배포 범위와 실제 Git 차이를 별도로 검토한다. `.env.example`과 로컬 설정 파일은 전송하지 않는다.

## 확인한 운영 범위

| 구분 | 적용 범위와 확인 방법 |
| --- | --- |
| Vercel | Hobby, 함수 지역 iad1. [공개 한도](https://vercel.com/docs/plans/hobby)는 월 CDN 요청 100만 건, 전송 100 GB, 원본 전송 10 GB, 활성 CPU 4시간입니다. 대부분의 한도 초과 시 기능 이용이 최장 30일 제한될 수 있습니다. 상업적 사용은 별도 검토가 필요합니다. |
| Neon | Free, AWS 미국 동부, 앱에 할당한 컴퓨트 상한 0.25 CU. [무료 플랜](https://neon.com/docs/introduction/plans)은 프로젝트별 월 100 CU시간, 공개망 전송 5 GB, 저장 공간 1 GB입니다. 0.25 CU를 쉬지 않고 쓰면 400시간에 도달합니다. 항상 켜진 컴퓨트를 전제하지 않습니다. |
| 복원 | 프로젝트 이력 설정은 21,600초입니다. [플랜의 변경량 한도](https://neon.com/pricing)도 적용되므로 장애 시점의 실제 복원 범위를 콘솔에서 확인합니다. 격리 복구 훈련과 장기 별도 백업은 완료 확인이 필요합니다. |
| 배포 설정 | 운영 전용 비밀로 DB 연결을 저장하고 검증 전용 플래그를 켰습니다. 마이그레이션 이력 4건과 아래 데이터 권한을 확인했습니다. 정적 파일 묶음에 개인 설정이나 환경 파일을 포함하지 않습니다. |
| 기존 제보 | 이번 운영 DB의 제보, 투표, 신고, 가게 소식은 각각 0건입니다. 옛 호스팅의 DB는 별개이며 이관하지 않았습니다. 재개 전 소유자와 아래 절차로 확인합니다. |
| 외부 호출 | 운영 호스트에서 버스·교통·기상·대기·수위·의료 기본 중계를 사용합니다. 앱 배포로 중계 코드나 공급자 한도가 바뀌지 않습니다. 별도 API 키·제보 개방·광고 계정은 배포하지 않았습니다. |

## 권한 경계

| 담당 | 할 일 |
| --- | --- |
| 운영자 | 배포 승인, 환경별 설정 관리, 장애 대응과 지출 확인. DB 소유자 자격을 앱이나 PR에 전달하지 않습니다. |
| DB 소유주 | 별도 관리 환경에서 스키마 적용, 권한 검증, 백업과 복구를 담당합니다. |
| 앱 런타임 | 전용 비소유자 역할의 [풀링 연결](https://neon.com/docs/connect/connection-pooling)을 `DATABASE_URL`로 사용합니다. [연결 풀](../src/lib/db.ts)은 서버 인스턴스당 최대 3개입니다. |
| 게시물 검토자 | 현재 운영에서는 검토 기능이 닫혀 있습니다. 배포 권한과 방문자 쿠키에는 검토 권한이 없습니다. |

Production에는 런타임 연결과 `OSAN_DB_VERIFY_ONLY=1`을 설정합니다. 관리자 연결, `DATABASE_URL_UNPOOLED`, 검토 토큰을 두지 않습니다. Preview와 개발 환경에는 운영 연결을 상속하지 않습니다. 비밀은 서버의 환경별 보관소에서만 관리하고 공개 변수, 명령행 인수, 로그, PR에 기록하지 않습니다.

DB 소유주는 연결 대상·스키마 사용 권한과 아래 최소 권한을 격리 환경에서 대조합니다. 상속 역할과 PUBLIC을 포함해 DDL, 역할 관리, 소유권 및 커뮤니티 테이블 접근이 없는지 확인합니다.

| 대상 | 런타임 작업 | 근거 |
| --- | --- | --- |
| `schema_migrations` | 이력 이름 조회 | [빌드 검사](../scripts/migrate.mjs) |
| `local_refresh` | 조회·삽입·갱신 | [공개 소식 캐시와 갱신 예약](../src/lib/live/local-refresh.ts) |
| `usage_daily`, `usage_metrics_daily` | 조회·삽입·갱신·삭제 | [날짜별 집계와 90일 경과분 삭제](../src/app/api/usage/route.ts) |
| `its_traffic_refresh` | 직접 ITS 속도 조회를 쓸 때만 조회·갱신 | [월별 호출 예약과 스냅샷](../src/lib/live/its.ts) |

2027년 1월 2일 [동의형 이용 통계](usage-privacy.md) 추가분은 `005_usage_metrics.sql`이다. 기존 집계의 제약이나 기존 행을 수정하지 않고 확장 전용 테이블을 추가한다. 기존 기본 집계와 같은 런타임 역할에만 위 권한을 부여하고 `schema_migrations`에서 검증한다. 이전 버전이 운영 중일 때 먼저 적용하고 앱 배포 전후 기존 합계가 보존되는지 확인한다. 롤백 시 기존 앱의 동작을 위해 새 테이블을 삭제할 필요가 없다. 확장 데이터는 다음 운영 집계에서 보관 기한을 다시 확인한다. `OSAN_USAGE_REPORT_SHA256`은 운영 전용 검증값이다. [운영 보고서 생성·키 교체](usage-privacy.md#report)는 코드·데이터 배포와 분리한다.

## PR별 수동 확인

운영 연결·키·프로젝트 설정 파일이 없는 일회용 체크아웃에서 실행합니다. Node.js 22.17 환경을 기준으로 합니다. 각 명령의 성공 여부를 따로 확인합니다. 자동 워크플로를 전제로 하지 않습니다.

```bash
npm ci
npm run lint
node --experimental-strip-types --test scripts/check-*.test.mjs
npm run check:apartments
npm run check:facilities
npm run build
./node_modules/.bin/tsc --noEmit --incremental false
(cd relay && npm ci && ./node_modules/.bin/tsc --noEmit)
```

Chrome과 FFmpeg가 설치된 경우 `npm start -- --hostname 127.0.0.1`을 실행한 뒤 별도 터미널에서 `node scripts/check-camera-dialog.mjs 3000`, `node scripts/check-weather-ui.mjs http://localhost:3000`으로 모의 화면을 확인합니다. CCTV 검사는 로컬에서 만든 무음 HLS와 MP4의 실제 재생, 탭 숨김과 패널 종료를 검사합니다. 실제 외부 API 호출이나 운영 DB 연결은 이 검사의 전제가 아닙니다.

`node scripts/check-camera-link.mjs http://localhost:3000`은 외부 요청을 대체하고 지도 표식·지점 목록·브라우저 기록·느린 연결·화면 회전을 검사합니다. 운영 확인 시 [교통 CCTV](https://osan-twin.vercel.app/#cctv)를 열고 카메라를 한 곳씩 선택합니다. 추가 입력 없이 해당 영상의 시간이 흐르고 재생 조작부까지 보이는지, 지점을 바꾸면 이전 연결이 종료되는지 확인합니다. 개인 좌표와 재생 주소, 영상 화면은 기록하지 않습니다. 공개 플레이어와 국가교통정보센터 전용 목록은 독립적이며 `/api/cameras`의 `items`는 후자에만 해당합니다.

## 스키마 변경과 기존 서비스 이관

1. 운영자와 원 소유주가 기존 저장소에 제보·투표·신고·가게 소식이 있는지, 이전 근거와 보관 필요가 있는지 확인합니다. 원문·작성자 식별자 없이 테이블별 건수, 상태, 기준 시각과 결정만 기록합니다. 자료가 없거나 근거가 부족하면 이관하지 않습니다. 저장소를 옮겨도 기존 로그인이나 데이터는 자동 이전되지 않습니다.
2. DB 소유주는 변경 전 복원 가능 시점과 [별도 백업](https://neon.com/docs/import/migrate-from-postgres)을 확인하고 격리된 DB에서 복구를 연습합니다. 승인된 자료만 이관할 때도 쓰기를 중지한 시각, 중복 ID, 참조 누락, 만료·숨김·심사 상태와 건수를 대조합니다. 기존 계정을 새 쿠키와 임의 연결하거나 미검토 글을 공개하지 않습니다.
3. [마이그레이션](../migrations)은 새 번호의 SQL 파일을 추가합니다. 소유주 전용 환경에서만 `DATABASE_URL`을 설정하고 세션 잠금이 유지되는 직접 연결을 `DATABASE_URL_UNPOOLED`에 지정합니다. 검증 전용 플래그를 해제한 해당 환경에서만 `node scripts/migrate.mjs`를 실행합니다. 이름순으로 파일마다 독립 트랜잭션을 사용하므로 실패 전에 완료된 파일은 남습니다. 이력과 실제 구조를 대조하고 원인을 고친 뒤 재개합니다.
4. 제한된 런타임 연결로 `OSAN_DB_VERIFY_ONLY=1 node scripts/migrate.mjs`를 실행하고 검증 완료 건수를 파일 목록과 비교합니다. 이 검사는 파일명만 대조합니다. DB 주소나 SQL 파일이 없으면 `nothing to do`로 종료하므로 운영 검증 성공으로 처리하지 않습니다. 열·제약·권한·데이터 이관은 별도 점검합니다.

## 공개 전후 확인

[트래픽 예산과 검증 절차](traffic-budget.md)에서 방문·요청·원본 호출을 나눠 계산합니다. 배포 전후에는 같은 기간과 범위의 CDN 요청, 활성 CPU, 원본 전송을 함께 확인합니다.

- Vercel Production에서 지정한 버전의 빌드와 DB 검증 성공을 확인합니다. 지도·출처·가까운 정류장·통계 철회와 [커뮤니티 차단](../src/features/community/README.md)을 확인합니다. `OSAN_ENABLE_COMMUNITY`는 끄고 광고는 연결하지 않습니다.
- [호출 예산과 오차단 점검](traffic-budget.md)을 따른다. 방화벽은 앱 배포와 별개로 적용된다. 같은 주소에서 동시에 접속하는 교실·공공 와이파이에서는 분당 합계에 주의한다.
- `OSAN_RELAY_TOKEN`은 Vercel Production 전용 Secret과 Worker의 같은 이름에만 둔다. 첫 전환 시 앱을 먼저 배포한 다음 Worker를 배포한다. 운영 앱의 유효한 응답과 미인증 Worker의 403, 공개 `/health`의 200을 함께 확인한다. 장애가 생기면 인증을 지원하는 직전 버전으로 복구한다. 구형 공개 Worker로 되돌리면 제공처 호출을 외부에서 직접 유발할 수 있다.
- [중계기](../relay/README.md)의 운영 버전과 앱을 따로 확인합니다. `DATA_PROXY_BASE` 미설정 시 기본 경로는 [버스](../src/lib/live/proxy.ts), [교통](../src/lib/live/its.ts), [기상청](../src/lib/live/kma.ts), [오산천 수위](../src/lib/live/water.ts)에서 지정된 운영 호스트에만 적용됩니다. 환경 변수를 빈 문자열로 명시하면 기본 경로를 끕니다. DB와 직접 ITS 키가 있으면 속도 조회는 DB 예약을 우선합니다. 중계와 직접 경로가 같은 외부 한도를 중복 소비하지 않는지 점검합니다.
- 도로 소통과 돌발은 서비스별로 조회 수요가 있을 때 5분 간격으로 갱신을 시도합니다. 중계는 서비스별 기본 월 900회 안에서 남은 기간을 고려해 호출을 분산합니다. 5분마다 항상 관측값이 들어오지는 않습니다. 소통은 각 도로의 측정 시각, 돌발은 마지막 정상 응답 시각이 10분 이상이면 표시를 중단합니다. 중계의 `refresh`와 앱 `/api/traffic`의 `fetchedAt`, `/api/its?only=events`의 `events`로 확인합니다.
- `/api/live`에서 기상청 초단기실황을 먼저 확인합니다. 실황이 없거나 만료되면 Open-Meteo의 현재 추정값을 사용합니다. 과거 저장본과 예보만으로 비나 눈을 내리지 않습니다. `/api/feeds?only=water`에서 탑동대교 수위의 `observedAt`과 `stale`을 확인합니다. 현재 설정의 통합 테스트는 `node scripts/check-precipitation.mjs http://localhost:3000`으로 실행합니다. 모의 응답을 쓰며 실제 운영 값을 바꾸지 않습니다.
- 저장소의 GBIS 중계는 위치·도착 각각 한국 날짜당 850회, 운영에서는 ITS 직결을 차단합니다. 카메라·기상 등 다른 호출에는 이 숫자를 적용하지 않습니다. 재난문자 중계는 승인량·비용·상한 확인 전 차단합니다. 승인 여부와 실제 잔량은 공급자 계정에서 확인하며 한도를 소진해 시험하지 않습니다.
- 운영 [제공처 호출 제한](../src/lib/live/provider-budget.ts)은 한국 날짜당 나이스 900회, 경기데이터드림 240회, 정부24 54회입니다. 공급자가 발급한 허용량과 별도로 앱이 정한 상한입니다. `local_refresh`의 `origin-budget-v1-` 접두사 3행에서 외부 호출 전에 원자적으로 차감합니다. 일괄 조회는 최대 4회분을 20초까지만 보유하며 오류나 재시작 때 돌려주지 않습니다. DB 장애 시 추가 호출을 멈춥니다. 이미 배정된 묶음과 운영 외 수동 수집은 구분합니다.
- [도시 전체 명부](../src/lib/live/public-directory.ts)는 `local_refresh`에 별도 4행(`public-directory-v1-`)을 사용합니다. 서버가 동시에 시작해도 한 번만 새로 조회합니다. 공개용으로 정제한 목록만 gzip으로 저장합니다. 원문 페이지·인증키·주소 검색어나 사용자 설정을 저장하지 않습니다. 압축은 크기를 줄이기 위한 것이며 접근 권한은 DB 역할로 관리합니다.
- 한국 날짜를 넘기지 않고 오색전 24시간, 일자리 6시간, 학원과 정부24 혜택은 각각 12시간 유효합니다. 실패나 불완전한 조회는 각각 8시간, 2시간, 4시간, 4시간 대기합니다. 저장본을 한 번 읽고, 갱신이 필요할 때만 조건부로 선점합니다. 기본 안내가 있으면 3.5초, 없으면 6.5초 기다린 뒤 응답을 보내고 갱신을 마칩니다. 최근 성공 시각은 보존하고 부분 응답이나 오류의 시각과 구분합니다. 검토본의 기준일과 만료 기준은 그대로 둡니다. DB 장애 시 검토본 또는 이용 불가 안내를 사용합니다.
- Worker `PUBLIC_READINGS_CACHE`의 하루 상한은 기상 7격자 합계 504회, 대기 168회, 약국과 병의원 각각 16회입니다. 중계가 없는 운영 호스트는 직접 키로 우회하지 않습니다. 의료기관의 수집 시각은 중계의 `X-Fetched-At`입니다. 불완전한 페이지로 기존 목록을 덮어쓰지 않습니다. 개폐 상태 캐시는 최대 30초, 다음 분 전까지만 허용합니다.
- [Vercel 지출 관리](https://vercel.com/docs/spend-management), [Neon 지출 제한](https://neon.com/docs/introduction/spending-limits), 중계 호스팅과 API별 요금제를 확인합니다. 실제 적용 가능한 상한, 알림 수신자, 초과 시 중단 방식, 연결·저장·전송·복구 비용을 기록합니다. 알림만 설정된 항목에는 별도 중단 담당자를 정합니다. 앱의 요청 제한은 전체 비용 상한을 보장하지 않습니다.

## 장애 대응과 복구

데이터 손상이 의심되면 해당 쓰기와 외부 호출부터 중지하고 영향 시간과 마지막 정상 배포를 기록합니다. 앱만 잘못됐다면 현재 스키마와 이전 버전의 호환성 및 당시 환경 설정을 확인한 뒤 [Vercel 롤백](https://vercel.com/docs/instant-rollback)을 검토합니다. 이 작업은 DB나 중계 버전을 되돌리지 않습니다.

DB 손상 시 소유주가 [Neon 복원 가능 구간](https://neon.com/docs/postgres/backup-restore/branch-restore) 또는 별도 백업에서 격리 복원합니다. 이력·건수·권한과 손실 가능 구간을 대조하고 운영자 승인을 거쳐 제한된 연결을 전환합니다. 이전 시점의 호출 카운터가 복구되면 공급자 잔량과 맞출 때까지 관련 호출을 막습니다. 통계 보관 기한, 만료 제보, 게시 상태도 재검사합니다. 정상화 후 임시 복사본의 폐기와 접근권 회수를 확인합니다.

<a id="daily-refresh"></a>
## 매일 자료를 점검하고 장애에 대응하기

[배포 일정](../vercel.json)은 UTC 20시대에 [운영 전용 함수](../src/app/api/data-refresh/route.ts)를 호출합니다. 한국 시각으로 다음 날 오전 5시대입니다. [Hobby 실행 범위](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)에 따라 정확한 분은 달라집니다. 서울 리전에서 최대 180초 동안 실행합니다. [인증 설정](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)은 Production 전용 민감 변수 `CRON_SECRET`에 32바이트 난수를 소문자 16진수 64자로 생성해 등록하고 다시 배포합니다. 운영 보고서 열람 키와 공유하지 않습니다.

1. [점검 코드](../src/lib/live/daily-check.ts)가 `local_refresh`의 `daily-data-check-v1` 한 행에서 한국 날짜를 원자적으로 선점합니다. 같은 날의 중복 요청은 추가 호출 없이 종료합니다. 중간에 중단돼도 자동으로 예약을 풀지 않습니다. 날짜가 바뀌면서 도착한 이전 작업은 새 결과를 덮을 수 없습니다.
2. [명부 점검](../src/lib/live/daily-directories.ts)과 [혜택](../src/lib/live/benefits.ts)은 사용자 화면과 같은 저장본, 유효기간, 기관별 예산을 씁니다. 오늘 검토한 오색전 명부는 재조회하지 않습니다. 나이스 학사일정은 [학교별 갱신 기준](local-notices.md)에 따라 앞서 예약한 묶음을 제외한 나머지를 네 곳씩 조회합니다. 48개교 모두 응답이 유효해야 완료입니다. 나이스 한도와 당일 학교별 예약은 초기화하지 않습니다. 점검이 끝나도 미완료 자료의 날짜를 바꾸지 않습니다.
3. [공공데이터포털 대조](../scripts/portal-release-core.mjs)는 공식 Dataset JSON을 최대 2건씩 읽고 각 요청을 5초, 512KiB로 제한합니다. 한 자료당 한 번만 요청하며 통신·응답 오류가 4건 누적되면 새 요청을 중단합니다. 남은 건도 미확인으로 기록합니다. 원본 시각·배포본·항목·이용 조건을 대조합니다. 실제 CSV 내용과 시설 기준일은 [원본 대조 절차](architecture.md#verify-external)에서 따로 확인합니다. 자동으로 자료나 출처 문서를 교체하지 않습니다.
4. [공식 발행 채널](community-data.md)은 기존 공개 RSS 3곳과 Atom 4곳을 최대 한 번씩 대조합니다. 기관별 수신 시각, 성공·실패, 선별 건수만 남깁니다. 화면용 조회와 인스턴스가 다르면 이 검사가 화면 캐시를 미리 채우지 않습니다. 실패한 채널은 당일 운영 결과에 남으며 이용자가 다시 읽을 때는 화면 캐시 만료 후 별도로 확인합니다.
5. 운영자 Mac의 [데이터 갱신 탭](usage-privacy.md#report)에서 확인합니다. 오전 6시 3분 이후 당일 기록이 없거나 시작 후 3분을 넘기면 오류입니다. 배포의 예약 설정과 실행 로그, DB 연결을 순서대로 확인합니다. `daily-data-check` 경고는 목록별 상태와 집계만 남기며 `daily-data-check unavailable`은 점검 자체의 실패입니다. 원본 장애는 다음 허용 시각까지 검토본과 기존 안내로 대응합니다. 날짜 잠금이나 사용량을 임의로 초기화하지 않습니다.
6. 운영 확인은 로그인하지 않은 호출에서 404와 `no-store`, 예약 실행 후 결과 시각·항목별 상태·원본 호출 수로 합니다. 첫 배포 때 운영자가 한 번 직접 확인하면 그날의 예약과 중복 실행되지 않습니다. 이전 배포로 복구하면 당시의 예약과 인증 설정으로 돌아갑니다. 구형 서비스와 장기 병행하면 재시도 예약을 공유할 수 없습니다.
