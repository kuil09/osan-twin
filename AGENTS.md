# 오산 트윈 작업 안내

1. [구성과 변경 절차](docs/architecture.md)에서 담당 경로를 찾는다. [출처별 찾아보기](docs/data-sources.md)는 파일, 화면, 엔드포인트를 서로 연결한다. 실제 동작은 현재 브랜치의 코드와 실행 결과로 확인한다.
2. 시작할 때 `git status --short --branch`, `npm run check:sources`로 인수 이전 변경과 불일치를 구분한다. 코드나 데이터가 바뀌면 [출처 등록부](docs/source-catalog.json)와 해당 주제 문서, 사용자에게 보이는 [출처 화면](src/app/sources/page.tsx)을 함께 대조한다.
3. 데이터 갱신은 제공기관의 공식 API, 배포본, 공개 피드와 원문 직접 확인을 이용한다. 웹 화면 자동 수집은 사용하지 않는다. 기준일·게시일·조회 시각·유효기간을 구분한다. 확인하지 않은 사실·위치·영업 여부·조회일을 만들어 넣지 않는다.
4. 실제 변경 내용을 검토한 다음 `npm run sources:update`를 실행하고 생성된 차이를 읽는다. `data/manifest.json`이 추적하는 파일의 내용이 바뀌었을 때만 `npm run sources:update -- --refresh-manifest`를 쓴다. 틀린 등록·코드·경로가 검출되면 그 원인을 수정한다. 누락 검사를 끄지 않는다.
5. `npm run check:sources`, 해당 출처의 테스트, `npm run test:unit`, `npm run build`를 실행한다. 화면을 바꿨으면 실서버와 분리한 로컬 환경에서 모바일·데스크톱 및 로딩·실패 동작까지 확인한다. 저장소 문서와 코드·검증 파일을 같은 변경에 포함한다.
6. 키, 쿠키, 환경 파일, 원본 개인 정보, 주소가 포함된 로그는 기록하지 않는다. [운영 절차](docs/production.md)를 먼저 확인하고 승인된 대상에만 배포한다. 앱과 [중계기](relay/README.md)의 배포는 별개다. 파일 전송 방식이면 [배포 준비](docs/production.md#prepare-release)로 해당 커밋을 복원해 검증한다. 실제 반영은 커밋·운영 호스트·API 내용으로 확인한다.
7. [원본과 운영 결과 확인](docs/architecture.md#verify-external)에 따라 배포 전 `npm run check:sources:portal`, 배포 후 `npm run check:sources:site`와 바뀐 정보의 원본·화면 검사를 수행한다. 변경된 자료는 [공식 CSV 검증](docs/community-data.md#verify-files) 등 해당 출처별 절차를 따른다. 결과와 확인할 수 없었던 항목을 이슈에 남긴다. 단순 재생성으로 조회일·기준일을 올리지 않는다.
