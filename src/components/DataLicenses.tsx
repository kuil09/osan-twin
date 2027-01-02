import {
  boundaryCredit, boundaryTerms, demCredit, demNotice, demTerms,
  mapDownloads, odbl, osm, overture,
} from "@/lib/licenses";

const publicData = "https://www.data.go.kr/data/";
const publicApis = [
  ["경기도 버스 도착 정보", "15080346"],
  ["경기도 버스 위치 정보", "15080648"],
  ["국립중앙의료원 병·의원 찾기", "15000736"],
  ["국립중앙의료원 약국 정보", "15000576"],
];

export function DataLicenses() {
  return (
    <section className="card source-groups" id="map-data" style={{ scrollMarginTop: 90, overflowWrap: "anywhere" }}>
      <h2>지도 출처와 데이터 다운로드</h2>
      <p>
        © <a href={osm}>OpenStreetMap contributors</a>, <a href={overture}>Overture Maps Foundation</a>
        {" · "}<a href={odbl}>Open Database License 1.0 (ODbL)</a>
      </p>
      <p className="small">
        오산시 범위로 가공한 공개 지도 자료를 무료로 내려받을 수 있습니다.
        건물·도로·철도·토지 이용·수계 데이터베이스에 ODbL이 적용됩니다.
        시설은 OpenStreetMap에서 가져온 지점과 대조한 좌표에 적용됩니다.
        행정동 경계와 지형, 결합한 개별 자료는 아래 출처별 조건을 확인하세요.
      </p>
      <div className="row">
        {mapDownloads.map(([file, name]) => (
          <a key={file} className="chip-btn small" href={`/api/data/${file}?view=map`} download={file}>
            {name} ↓ <small>{file.endsWith(".geojson") ? "GeoJSON" : "JSON"}</small>
          </a>
        ))}
      </div>

      <details>
        <summary>건물, 도로와 자연 지형</summary>
        <ul>
          <li>
            <a href={overture + "#buildings"}>Overture Buildings</a>의 건물 윤곽과 높이에
            {" "}<a href={publicData + "15134735/openapi.do"}>국토교통부 건축HUB 건축물대장</a>을 대조했습니다.
            오산시 공동주택 현황과 상가 주소를 <a href={publicData + "15044720/fileData.do"}>건축물대장 표제부(2026년 11월)</a>에
            추가로 대조했습니다. 연결 방법은 건물 파일의 rg_match에, 추가 연결한 대장 식별자는 rg_pk에 기록했습니다.
            일부 높이는 <a href={publicData + "15083033/fileData.do"}>소상공인시장진흥공단 상가정보</a>와
            {" "}<a href="https://rt.molit.go.kr/">국토교통부 실거래 자료</a>의 층수로 추정했습니다.
          </li>
          <li>
            <a href={overture + "#transportation"}>Overture Transportation</a>의 도로·철도 자료에는
            OpenStreetMap 기여자와 TomTom의 자료가 포함됩니다. 오산시 구간별 길이와 행정동을 표시했습니다.
          </li>
          <li>
            토지 이용과 수계, 일부 시설의 위치와 도시 통계의 노선 정보는 <a href={osm}>OpenStreetMap</a>에서 가져왔습니다.
            {" "}<a href={overture}>Overture 원자료별 저작자와 이용 조건</a>도 확인하세요.
            Overture Places 자료에는 <a href="https://cdla.dev/permissive-2.0/">CDLA Permissive 2.0</a>이 적용됩니다.
          </li>
        </ul>
      </details>
      <details>
        <summary>행정동 경계와 통계</summary>
        <p>{boundaryCredit}</p>
        <p>
          오산트윈은 행정동 8곳을 추출하고 인구·시설 통계를 결합했습니다. 경계에 적용되는 조건입니다.
        </p>
        <p className="small">
          <a href="https://sgis.kostat.go.kr/">통계청 SGIS</a> · <a href="https://www.kogl.or.kr/info/licenseType1.do">공공누리 제1유형</a>
          {" · "}<a href="https://github.com/vuski/admdongkor">vuski/admdongkor</a>
          {" · "}<a href={boundaryTerms}>CC BY 4.0</a> · <a href="/licenses/admdongkor.txt">경계 데이터 고지 전문</a>
        </p>
      </details>
      <details>
        <summary>지형 고도와 침수 참고 자료</summary>
        <p>
          Copernicus DEM GLO-30의 30m 자료를 60m 격자로 변환해 지도와 건물의 지면 높이에 사용했습니다.
          하천과의 거리 및 상대 고도를 이용한 침수 취약성 분석은 오산트윈의 추정치입니다.
        </p>
        <p>일별 강수량이 큰 날짜는 <a href="https://open-meteo.com/">Open-Meteo</a> 자료에서 추렸습니다.{" "}
          <a href={boundaryTerms}>CC BY 4.0</a></p>
        <p className="license" lang="en">{demCredit}</p>
        <p className="small">{demNotice}</p>
        <p><a href={demTerms + "#page=2"}>Copernicus WorldDEM-30 이용 조건 제6조 (PDF)</a></p>
      </details>
      <details id="live-data" style={{ scrollMarginTop: 90 }}>
        <summary>날씨, 대기질과 생활 정보</summary>
        <ul>
          <li>날씨와 대기 추정값 · <a href="https://open-meteo.com/">Open-Meteo</a> · <a href="https://atmosphere.copernicus.eu/">CAMS</a>
            <span><a href={boundaryTerms}>CC BY 4.0</a> · 오산시 대표점에서 한국 시각으로 변환하고 온도·농도를 반올림했습니다.</span>
          </li>
          <li>보도 기사 · Google 뉴스 RSS를 통해 제목과 기사 링크를 제공합니다.</li>
          <li>
            <a href="https://apihub.kma.go.kr/notice.do?seqNotice=57">기상청</a>의 초단기실황·초단기예보·단기예보를 오산트윈이 재가공했습니다.
          </li>
          <li>
            <a href={publicData + "15073861/openapi.do"}>한국환경공단 에어코리아 대기오염정보</a> · 오산동 측정소 관측값
            <span>제3자 권리 포함 · <a href="https://www.kogl.or.kr/info/licenseType3.do">공공누리 제3유형 (출처 표시·변경 금지)</a></span>
          </li>
          <li><a href="https://www.hrfco.go.kr/web/openapiPage/openApi.do">한강홍수통제소</a> · 오산천 탑동대교 관측 수위</li>
          <li>국토교통부 국가교통정보센터 · <a href={publicData+"15040463/openapi.do"}>교통소통정보</a>
            {" · "}<a href="https://www.its.go.kr/opendata/opendataList">돌발 상황</a></li>
          <li>국토교통부 국가교통정보센터 · <a href={publicData+"15040466/openapi.do"}>CCTV 화상자료</a>
            <span>직접 재생할 때 적용 · <a href="https://www.kogl.or.kr/info/licenseType1.do">공공누리 제1유형 (출처 표시)</a></span>
          </li>
          <li>
            {publicApis.map(([name, id], i) => (
              <a key={id} href={publicData + id + "/openapi.do"}>{i ? " · " : ""}{name}</a>
            ))}
            <span>공공데이터포털에서 이용허락 범위에 제한이 없다고 안내하는 API입니다. 호출 한도와 신청 조건은 각각 다릅니다.</span>
          </li>
        </ul>
        <p className="small muted">
          <a href="https://www.data.go.kr/">공공데이터포털</a>에서 제공하는 행정안전부, 국토교통부,
          한국도로교통공단, 건강보험심사평가원, 한국사회보장정보원 등의 자료는 각 제공 페이지의 이용 조건을 확인하세요.
        </p>
      </details>
      <details>
        <summary>3D 지도, 글꼴, 아이콘과 QR 코드</summary>
        <ul>
          <li>
            점토 재질과 조명 · <a href="https://github.com/fournarin/claymation">claymation</a>
            <span>Copyright (c) 2026 Narinthon Yangngam · <a href="/licenses/claymation.txt">MIT 전문</a></span>
          </li>
          <li>
            3D 렌더링 · <a href="https://threejs.org/">three.js</a>
            <span>Copyright © 2010-2025 three.js authors · <a href="/licenses/three.txt">MIT 전문</a></span>
          </li>
          <li>
            글꼴 · <a href="https://github.com/orioncactus/pretendard/tree/v1.3.9">Pretendard Variable 1.3.9</a>
            <span>화면에 필요한 글자 묶음만 jsDelivr에서 받습니다. 연결이 늦으면 기기 글꼴로 표시합니다.</span>
            <span>Copyright (c) 2021, Kil Hyung-jin · <a href="/licenses/pretendard.txt">SIL Open Font License 1.1 전문</a></span>
          </li>
          <li>이름 QR 손글씨 · <a href="https://fonts.google.com/specimen/Gaegu">Gaegu Bold</a>
            <span>이름 QR을 선택할 때만 오산 트윈에서 압축한 글꼴을 불러옵니다.</span>
            <span>Copyright 2018 The Gaegu Project Authors · <a href="/licenses/gaegu.txt">SIL Open Font License 1.1 전문</a></span>
          </li>
          <li>공유용 QR 코드 · <a href="https://github.com/soldair/node-qrcode">node-qrcode</a>
            <span>Copyright (c) 2012 Ryan Day · <a href="/licenses/qrcode.txt">MIT 전문</a></span>
          </li>
          <li>로고, 링크 미리보기와 생활시설 아이콘은 오산 트윈에서 만든 점토 모형으로 제작했습니다.</li>
          <li>클레이 아이콘 24종은 오산트윈 프로젝트에 제공된 이미지입니다. 위 소프트웨어의 MIT 라이선스는 이 이미지에 적용되지 않습니다.</li>
        </ul>
      </details>
    </section>
  );
}
