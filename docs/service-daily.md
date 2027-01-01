# 오산 생활시설 정적 자료

[수집기](../scripts/import-daily-services.py)가 생성하는 [daily.json](../src/lib/local-services/daily.json)은 오산시 제공 시설 43건을 담는다. 공식 배포 파일을 갱신할 때만 공공데이터포털에 접속한다. 앱은 이용자의 위치, 키 또는 방문 기록을 원본 기관에 보내지 않는다.

## 2027년 1월 2일 대조한 배포본

|공공데이터포털 표준 원본|전국 배포 행|오산시 제공 행|오산시 데이터 기준일|항목|
|---|---:|---:|---|---|
|[전동휠체어급속충전기](https://www.data.go.kr/data/15034533/standard.do)|4,444|24|2026-06-30|`chargers`|
|[교통약자이동지원센터정보](https://www.data.go.kr/data/15028207/standard.do)|178|1|2026-10-28|`mobility`|
|[지역아동센터](https://www.data.go.kr/data/15129438/standard.do)|2,568|9|2026-08-20|`care`|
|[자동차검사소](https://www.data.go.kr/data/15021107/standard.do)|831|9|2026-11-03|`inspections`|

제공기관은 경기도 오산시다. 포털은 네 표준 자료를 무료로 제공하며 각 상세 화면에 이용허락범위 안내가 있다. 2027년 1월 2일 대조한 포털 공식 검색 API의 전국표준자료 이용 조건은 지역아동센터가 저작자표시이며 나머지 세 종류는 이용허락범위 제한 없음이다. 출처 링크와 기준일을 유지한다. 재배포 전 각 원본의 이용 조건과 [공공데이터포털 정책](https://www.data.go.kr/ugs/selectPortalPolicyView.do)을 다시 검토한다. 기관별 별도 파일의 공공누리 유형을 전국 합본에 일괄 적용하지 않는다.

시설의 `asOf`는 원본의 데이터기준일자다. `sources[].checked`는 한국 시간으로 수집기가 원본을 대조한 날이며, `guideChecked`는 담당자가 운영기관 안내를 검토한 날이다. 포털의 수정일로 시설별 기준일을 덮어쓰지 않는다.

## 사용 시 주의

- 급속충전기 24건에는 오산시청1과 오산시청2가 포함된다. 두 시설의 좌표는 같고 설치 설명이 달라 23개 좌표를 쓴다. `capacity`는 동시 사용 가능 대수다. 13곳은 2대, 11곳은 1대이며 공기 주입 6곳, 휴대전화 충전 13곳이다. AC 단자 정보는 없다. 전화는 관리기관 문의처다.
- 충전기 21곳은 토요일과 공휴일이 모두 00시부터 00시로 기재돼 `null`로 처리한다. 나머지 3곳의 토요일과 공휴일은 05시부터 23시까지다. 일요일 전용 열은 전 시설에 없다. 누락된 시간을 24시간 운영이나 휴무로 추정하지 않는다.
- 이동지원은 [오산도시공사 안내](https://www.osuc.or.kr/cms/content/view/222)에 따라 경기도 특별교통수단과 오산시 대체수단을 분리한다. 전자는 24시간 운행하며 [광역센터](https://ggsts.gg.go.kr/)에서 접수한다. 후자는 07시부터 21시까지 운행하며 오산센터에 전화한다. 사전 예약은 평일 09–18시, 당일 호출 접수는 평일 07–21시, 주말·공휴일 08–19시다. [센터 위치](https://www.osuc.or.kr/cms/content/view/225)는 경기동로 15 오산종합운동장 7번 출입구 안 21호다. 회원 등록과 자격 심사가 필요하다. 표준 파일은 예약 평일 09–18시와 주말 08–19시, 운행 평일 00시부터 23시 59분까지와 주말 08–19시를 구분 없이 싣는다. 이 통합 시간표를 화면에 쓰지 않는다. 변경 시 운영기관의 운행, 접수, 자격, 요금과 권역을 각각 대조한다.
- 아동센터의 `capacity`는 정원이다. 현재 모집 인원이나 이용 가능 여부를 뜻하지 않는다. 대표자명과 현원, 개인 전화는 제외했다. 9곳 모두 기관별 안내의 전화번호와 도로명·건물번호를 대조했다. 070도 기관 안내에 공개한 두 회선만 포함한다.
  - 031 기관 안내는 [다솜](https://ion.or.kr/24560), [대원](https://www.ion.or.kr/anbh36/content/location), [매홀](https://ion.or.kr/mahall1/content/location), [양문](https://ion.or.kr/osymlccc/content/location), [오산시립](https://www.ion.or.kr/osancity/content/location), [청호](https://ion.or.kr/34907/content/location), [푸른학교](https://ion.or.kr/osblueschool/content/location)에서 대조했다.
  - 070 기관 안내는 [드림지역아동센터](https://www.ion.or.kr/osandream)와 [오산지역아동센터](https://ion.or.kr/dream54/content/location)에서 대조했다.
- 검사소 9곳은 민간이며 모두 정기검사, 수리검사, 배출가스 정밀검사를 제공한다. 7곳은 택시미터 검정도 제공한다. 평일 09–18시와 토요일 09–13시만 명시됐다. 종합검사, 당일 접수 및 개별 사업장 온라인 예약 가능 여부는 추정하지 않는다. [자동차365](https://www.car365.go.kr/ccpt/carlife/operate/carInspRsvtView.do?_menuId=M620301000)는 검사 안내와 민간 검사소 확인에 사용한다.

## 검증 및 갱신

Python 3.10 이상 표준 라이브러리로 저장소 루트에서 실행한다. 기본 명령은 네트워크를 사용하지 않는다.

```sh
rtk proxy python3 -B scripts/import-daily-services.py
```

공식 [포털 다운로드 절차](https://www.data.go.kr/js/biz/mvc/std/std-download-manager.js)의 JSON 열 정보와 페이지를 순서대로 읽는다. `load_standard`는 도로 시설 수집기에서도 사용한다. 페이지당 최대 1만 행, 요청 사이 최소 5.2초를 적용한다. 한 배포본은 포털 한도와 5만 행 중 더 낮은 한도 안에서만 처리하며, 한도와 행 수가 같으면 전국 전수라고 판단하지 않는다. 이 네 표준 자료는 모두 한도 미만이다.

다음 방법 중 하나만 사용한다. 온라인 검증만 필요하면 첫 명령에서 `--write`를 뺀다.

```sh
rtk proxy python3 -B scripts/import-daily-services.py --fetch --write
rtk proxy python3 -B scripts/import-daily-services.py --directory /absolute/path/outside/repo --write
```

온라인 명령은 원본을 메모리에서만 다룬다. 외부 디렉터리에는 원본 응답 바이트를 그대로 보존한 `<번호>-header.json` 및 `<번호>-1.json`부터 시작하는 페이지 파일이 필요하다. 열 정보와 페이지의 SHA-256은 각각 `headerSha256`, `sha256`에 기록한다. 전국 원문, 임시 내려받기 파일, 개인정보를 저장소에 넣지 않는다.

열 정보나 페이지가 바뀌면 기존 파일을 유지하고 멈춘다. 새 버전은 원문 제공 조건, 필드명, 전화의 기관 소속, 기준일, 위치, 운영시간 예외를 검토한 후 `HEADER_DIGESTS`, `RELEASES`, `LICENSES`와 검증 조건을 갱신한다. 저장소 밖에서 대조한 원본을 재사용하려면 다음처럼 메타정보만 확인한다.

```sh
rtk proxy python3 -B - <<'PY'
from pathlib import Path
from runpy import run_path
module = run_path("scripts/import-daily-services.py")
for cid in module["RELEASES"]:
    meta, rows = module["load_standard"](cid, Path("/absolute/path/outside/repo"))
    local = [r for r in rows if r["제공기관코드"] == "4000000"]
    print(cid, meta["headerSha256"], meta["sha256"], len(local),
          sorted({r["데이터기준일자"] for r in local}))
PY
```

제공기관코드 4000000과 제공기관명, 오산시 도로명주소 및 제공된 지역 코드를 교차 검증한다. 위경도는 [행정동 경계](../src/lib/map/district-boundaries.json) 안에 들어야 한다. 시 경계 통과만으로 출입구의 정확한 위치를 확정할 수 없다. ID는 공백을 제외한 시설명과 주소를 `|`로 연결한 SHA-256 앞 16자리와 분류 접두어로 만든다. 이름이나 주소 변경은 ID에 영향을 주므로 기존 참조와 중복을 확인한다. 생성 후 기본 검증을 다시 실행하고 화면의 시간, 연락처, 자료 기준일과 공식 안내 링크를 점검한다.
