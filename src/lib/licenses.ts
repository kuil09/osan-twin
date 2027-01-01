// Source-specific notices travel with the public file as well as its download link.
// "license" covers the named layer or field only. Other sources retain their terms.
export const osanFactorySource = "https://www.data.go.kr/data/15033599/fileData.do";
export const hiraFacilitySource = "https://www.data.go.kr/data/15051059/fileData.do";
export const archivedChargerSource = "https://www.data.go.kr/data/15013115/standard.do";
export const typeOneTerms = "https://www.kogl.or.kr/info/licenseType1.do";
export const odbl = "https://opendatacommons.org/licenses/odbl/1-0/";
export const osm = "https://www.openstreetmap.org/copyright";
export const overture = "https://docs.overturemaps.org/attribution/";
export const boundaryTerms = "https://creativecommons.org/licenses/by/4.0/";
export const demTerms = "https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf";

export const boundaryCredit = "본 데이터는 통계청 통계지리정보서비스(SGIS, https://sgis.kostat.go.kr)에서 공공누리 제1유형으로 개방한 행정동 경계를 가공한 것이며(가공: vuski/admdongkor, https://github.com/vuski/admdongkor), CC BY 4.0으로 배포됩니다.";
export const demCredit = "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved";
export const demNotice = "법률 또는 위임에 따라 코페르니쿠스 사업을 담당하는 기관은 Copernicus WorldDEM-30의 어떠한 사용에 대해서도 책임을 지지 않습니다. 재배포 시에도 원문 제6조의 출처 표시와 면책 등 의무를 지켜야 합니다.";

const osmCredit = `© OpenStreetMap contributors (${osm})`;
const overtureCredit = `${osmCredit}, Overture Maps Foundation (${overture})`;

export const mapDownloads = [
  ["buildings.geojson", "건물 윤곽·높이"],
  ["roads.geojson", "도로·철도"],
  ["landuse.geojson", "토지 이용"],
  ["water.geojson", "하천·수계"],
  ["facilities.geojson", "지도 시설 위치"],
  ["dong_stats.json", "행정동 경계·통계"],
  ["terrain.json", "지형 격자"],
] as const;

type DataNotice = { attribution: string; license: string; notice: string };

export function dataNotice(file: string, view: "archive" | "map" = "archive"): DataNotice | undefined {
  switch (file) {
    case "buildings.geojson":
      return {
        attribution: `${overtureCredit}, 국토교통부 건축HUB 건축물대장 및 2026년 11월 표제부 (https://www.data.go.kr/data/15044720/fileData.do), 오산시 공동주택 현황, 소상공인시장진흥공단 상가정보(2026-09-30), 국토교통부 실거래 자료. ${demCredit}`,
        license: odbl,
        notice: `오산시 건물 윤곽을 추출하고 높이·층수와 지형 고도를 결합했습니다. 지형 이용 조건 ${demTerms} ${demNotice}`,
      };
    case "roads.geojson":
      return { attribution: `${overtureCredit}, TomTom`, license: odbl, notice: "오산시 도로·철도 구간을 추출하고 길이와 행정동 정보를 추가했습니다." };
    case "facilities.geojson": {
      // The 2020 survey is only distributed with the historical archive.
      const archive = view === "archive";
      return {
        attribution: `${osmCredit}, 경기도 오산시 기업체 현황(공장등록현황) 2026-06-30 (${osanFactorySource}), 건강보험심사평가원 전국 병의원 및 약국 현황 2026-09-30 (${hiraFacilitySource})` +
          (archive ? `, 전국전기차충전소표준데이터 오산 자료 2020-09-22 (현 제공기관 한국환경공단, ${archivedChargerSource})` : ""),
        license: odbl,
        notice: `시설 중 ds가 osm_으로 시작하는 지점과 cs가 matched_osm인 대조 좌표에 ODbL이 적용됩니다. 오산시 공장 명부와 건강보험심사평가원 병·의원 및 약국 명부(source_id 15051059)는 공공누리 제1유형(${typeOneTerms})으로 개방된 자료입니다. 시설을 추려 유형과 행정동을 붙였습니다. 지도용 자료는 행정안전부 도로명주소, 경기도 공장등록 자료와 상가·승강기 주소로 일부 행정동과 위치를 대조했습니다. 나머지 시설은 각 제공기관의 이용 조건을 확인하세요.` +
          (archive ? " 전기차 충전소(source_id 15013115)는 과거 위치 기록입니다. 현재 원문에는 공공누리 제1유형과 제3자 권리(저작권 표시)가 명시되어 있습니다. 재이용 전 당시 배포판의 별도 조건을 확인하세요." : ""),
      };
    }
    case "water.geojson":
    case "landuse.geojson":
      return { attribution: osmCredit, license: odbl, notice: "오산시 범위의 지형지물을 추출하고 행정동 정보를 추가했습니다." };
    case "dong_stats.json":
      return { attribution: boundaryCredit, license: boundaryTerms, notice: "오산시 행정동 8곳을 추출하고 인구와 시설 통계를 결합했습니다. CC BY 4.0은 경계에 적용됩니다." };
    case "terrain.json":
      return { attribution: demCredit, license: demTerms, notice: "30m 원자료를 60m 격자로 변환했습니다. " + demNotice };
    case "scenario_flood.json":
      return {
        attribution: `${demCredit} · ${osmCredit} (ODbL 1.0, ${odbl}) · Open-Meteo (https://open-meteo.com/, CC BY 4.0, ${boundaryTerms})`,
        license: demTerms,
        notice: "지형과 수계를 이용한 침수 취약성 추정치입니다. 지형 자료에 적용되는 조건입니다. top_rainfall_days_openmeteo_2020_2026은 Open-Meteo의 일별 강수량에서 강수량이 큰 날짜를 추린 값입니다. " + demNotice,
      };
    case "city_stats.json":
      return { attribution: osmCredit, license: odbl, notice: "OSM에서 오산 관련 노선을 선별한 bus_routes_osm 항목에 적용됩니다." };
    case "scenario_traffic.json":
      return { attribution: overtureCredit, license: odbl, notice: "교통 분석에 사용한 원본 도로망의 이용 조건입니다." };
  }
}
