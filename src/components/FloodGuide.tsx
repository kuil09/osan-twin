import { useEffect, useId, useRef } from "react";
import { WaterLinks } from "./WaterLevelPanel";
import { observationKst } from "@/lib/live/water-reading";
import "./flood-guide.css";

export type FloodData = {
  generated_at: string;
  is_official_flood_map: boolean;
  method: {dem: string; drainage: string; criteria_high: string; criteria_medium: string};
  by_dong: {dong:string; high_km2:number; med_km2:number}[];
  cells_lat_lon_lvl_elev_hand: number[][];
};

// Keep thresholds in the source record; only expand the comparison notation.
function criteria(rule: string) {
  return rule.replace(/HAND(?:\([^)]*\))?/g, "상대고도")
    .replace(/<=\s*([\d.]+[m°])/g, "$1 이하").replace(/ & /g, ", ");
}

export default function FloodGuide({ data, onResize }: { data: FloodData | null; onResize: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!key.current) return;
    const observer = new ResizeObserver(onResize);
    observer.observe(key.current);
    return () => observer.disconnect();
  }, [onResize]);
  const cells = data?.cells_lat_lon_lvl_elev_hand ?? [];
  const count = cells.filter(row => row[2] === 2).length;
  return <>
    <button type="button" className="flood-key" ref={key} aria-haspopup="dialog" disabled={!data}
      onClick={() => dialog.current?.showModal()}>
      <strong>침수 취약 지형 추정 · 실황 아님</strong>
      <span role="status">{data ? <>
        <i className="flood-high" aria-hidden="true"/>높음
        <i className="flood-medium" aria-hidden="true"/>중간
        <b>기준 보기</b>
      </> : "지형 자료 불러오는 중"}</span>
    </button>
    {data && <dialog className="flood-info" aria-labelledby={titleId} ref={dialog}>
      <header>
        <h2 id={titleId}>침수 취약 지형 추정</h2>
        <button className="chip-btn" type="button" onClick={() => dialog.current?.close()}>닫기</button>
      </header>
      <p><strong>실제 침수 상황, 강우 예보, 공식 위험구역을 나타내지 않습니다. 표시가 없는 곳도 안전을 뜻하지 않습니다.</strong></p>
      <p>지도 기호는 분석 지점입니다. 영역의 크기나 물의 깊이를 뜻하지 않습니다. 지도를 확대하고 기호를 누르면 해당 지점의 높이를 볼 수 있습니다.</p>
      <h3>현재 오산천 수위와 홍수특보</h3>
      <p>수위 자료에서 권역을 안성천으로 고르고 관측소 명에 ‘탑동대교’를 입력하세요.</p>
      <WaterLinks />
      <h3>지형 기준</h3>
      <p>상대고도(HAND)는 지면과 가까운 하천 지형의 높이 차이입니다. 해발고도는 바다 높이를 기준으로 한 지면 높이입니다.</p>
      <p><i className="flood-high" aria-hidden="true"/><b>높음 · {count.toLocaleString("ko-KR")}개 지점</b><br/>{criteria(data.method.criteria_high)}</p>
      <p><i className="flood-medium" aria-hidden="true"/><b>중간 · {cells.length - count}개 지점</b><br/>{criteria(data.method.criteria_medium)}</p>
      <p>중간 등급은 전체 집계 중 일부 지점만 제공됩니다. 제방, 하수관 용량, 펌프장, 포장면 빗물 유출, 공식 침수흔적은 반영하지 않았습니다.</p>
      <details>
        <summary>행정동별 추정 면적 보기</summary>
        <table>
          <caption>원본 전체 집계 (km²)</caption>
          <thead><tr><th>행정동</th><th>높음</th><th>중간</th></tr></thead>
          <tbody>{data.by_dong.map(row => <tr key={row.dong}>
            <th scope="row">{row.dong}</th><td>{row.high_km2}</td><td>{row.med_km2}</td>
          </tr>)}</tbody>
        </table>
      </details>
      <h3>자료 출처</h3>
      <p>오산트윈 분석 생성일 {observationKst(data.generated_at)} (한국시간)<br/>
        {data.method.dem}<br/>{data.method.drainage}<br/>지형과 수계의 개별 기준일은 분석 자료에 없습니다.</p>
    </dialog>}
  </>;
}
