import review from "@/lib/apt-review.json";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import "../apartments.css";

type Complex = {
  name: string;
  address: string;
  haengjeong_dong: string;
  beopjeong_dong: string | null;
  households: string;
  buildings: string;
  approval_date: string;
  inspection_date?: string;
  residential_roads?: string[];
  coord_source: string;
  accessibility_straight_line_m: Record<string, { name: string; dist_m: number } | null>;
};

const ACCESS_LABELS: Record<string, string> = {
  nearest_school: "학교", nearest_park: "공원", nearest_bus_stop: "정류장",
  nearest_library: "도서관", nearest_hospital: "병·의원",
};

export default async function AptPage({ params }: { params: Promise<{ name: string }> }) {
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);
  const data = await readDataJson<{
    complexes: Complex[];
    complex_source: {reference_date:string; building_register:string};
    access_basis: {checked_at:string};
  }>("apt_profiles.json");
  const item = data.complexes.find(complex => complex.name === name);
  if (!item) notFound();
  const record = review.rows.find(row => row.name === item.name);
  const address = item.address.split("(")[0].replace(/\s/g, "").replace(/^경기도오산시/, "");
  const audited = record && record.road === address && record.year === item.approval_date.slice(0, 4)
    && record.district === (item.beopjeong_dong || "");
  const query = audited ? record.query : undefined;
  const alternatives = audited && record.status === "ambiguous" ? record.names : undefined;
  const point = item.coord_source === "garage_point" ? "단지 내 지하주차장 충전소 위치"
    : item.coord_source === "community_building" ? "단지 내 관리동 위치" : "단지 대표점";
  const details = Object.entries(item.accessibility_straight_line_m ?? {}).flatMap(([key,value]) =>
    value && ACCESS_LABELS[key] ? [{...value,key}] : []).sort((a,b)=>a.dist_m-b.dist_m);
  return (
    <main className="page apt-page">
      <Link className="apt-back" href={"/apt#"+encodeURIComponent(item.haengjeong_dong)}>‹ {item.haengjeong_dong} 단지 목록</Link>
      <h1>{item.name}</h1>
      <p className="lede">경기도 오산시 {item.address}</p>
      {item.residential_roads && <details><summary>동별 도로명주소</summary>
        <p>{item.residential_roads.join(" · ")}</p>
      </details>}
      <dl className="apt-stats">
        <div><dt>세대수</dt><dd>{formatNumber(Number(item.households))}세대</dd></div>
        <div><dt>규모</dt><dd>{item.buildings}개 동</dd></div>
        <div><dt>사용승인일</dt><dd>{item.approval_date.replaceAll("-",".")}</dd></div>
      </dl>
      <p className="small muted">단지 현황 {data.complex_source.reference_date.replaceAll("-",".")} 기준 · 건축물대장 {data.complex_source.building_register.replace("-",".")} 대조</p>
      <section className="card apt-nearby">
        <h2>가까운 시설</h2>
        <p className="small muted">{point}에서 잰 직선거리예요. 실제 이동 경로와 학교 배정은 다를 수 있어요.</p>
        <ul>{details.map(({key,name,dist_m}) =>
          <li key={key}>
            <span>{ACCESS_LABELS[key]}</span>
            <b>{name}</b>
            <span>{formatNumber(dist_m)}m</span>
          </li>
        )}</ul>
        <p className="small muted">시설 위치 대조 {data.access_basis.checked_at.replaceAll("-",".")}</p>
      </section>
      <section className="card apt-trades">
        <h2>매매·전월세 조회</h2>
        {query ? <p>국토교통부에서 <strong>{item.beopjeong_dong} {query}</strong>로 조회하세요.</p> :
          alternatives?.length ? <p>같은 주소에 <strong>{alternatives.join(" · ")}</strong> 두 이름이 있어요. 해당하는 동을 확인해 주세요.</p> :
          <p>국토교통부에서 도로명주소로 확인하세요.</p>}
        <p>{item.address}</p>
        <a href={review.url} target="_blank" rel="noopener noreferrer">국토교통부 실거래가 조회 ↗</a>
        <p className="small muted">조회명 대조 {review.checkedAt.replaceAll("-",".")} · 거래는 신고나 해제에 따라 달라질 수 있어요.</p>
      </section>
      <Link className="apt-back" href="/sources#apartments">단지·시설 자료 기준 ›</Link>
    </main>
  );
}
