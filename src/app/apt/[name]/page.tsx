import Link from "next/link";
import { notFound } from "next/navigation";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";

type Complex = {
  name: string;
  address: string;
  haengjeong_dong: string;
  beopjeong_dong: string;
  households: string;
  buildings: string;
  approval_date: string;
  lat: number | null;
  lon: number | null;
  coord_source: string;
  transactions_1y: {
    sale_count: number;
    sale_avg_manwon: number | null;
    jeonse_count: number;
    jeonse_avg_manwon: number | null;
    wolse_count: number;
  } | null;
  accessibility_straight_line_m: Record<string, { name: string; dist_m: number } | null>;
};

const ACCESS_LABELS: Record<string, string> = {
  nearest_school: "가까운 학교",
  nearest_park: "가까운 공원",
  nearest_bus_stop: "가까운 버스정류장",
  nearest_library: "가까운 도서관",
  nearest_hospital: "가까운 병·의원",
};

export default async function AptPage({ params }: { params: Promise<{ name: string }> }) {
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);
  const data = await readDataJson<{ note: string; complexes: Complex[] }>("apt_profiles.json");
  const item = data.complexes.find((complex) => complex.name === name);
  if (!item) notFound();
  const tx = item.transactions_1y;

  return (
    <main className="page">
      <p className="small"><Link href="/apt">단지 목록</Link></p>
      <h1>{item.name}</h1>
      <p className="lede">{item.haengjeong_dong} · {item.beopjeong_dong} · {item.address}</p>
      <section className="grid three">
        <article className="card"><div className="stat"><b>{item.households}</b><span>세대</span></div></article>
        <article className="card"><div className="stat"><b>{item.buildings}</b><span>동</span></div></article>
        <article className="card"><div className="stat"><b>{item.approval_date}</b><span>사용승인</span></div></article>
      </section>
      {tx ? (
        <section className="card" style={{ marginTop: 14 }}>
          <h2>최근 1년 실거래</h2>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr><th>매매</th><td>{formatNumber(tx.sale_count)}건</td><td>평균 {tx.sale_avg_manwon == null ? "자료 없음" : `${formatNumber(tx.sale_avg_manwon)}만원`}</td></tr>
                <tr><th>전세</th><td>{formatNumber(tx.jeonse_count)}건</td><td>평균 {tx.jeonse_avg_manwon == null ? "자료 없음" : `${formatNumber(tx.jeonse_avg_manwon)}만원`}</td></tr>
                <tr><th>월세</th><td>{formatNumber(tx.wolse_count)}건</td><td></td></tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="card" style={{ marginTop: 14 }}>
          <h2>최근 1년 실거래</h2>
          <p className="muted small">실거래 매칭 정보 없음</p>
        </section>
      )}
      <section className="card" style={{ marginTop: 14 }}>
        <h2>가까운 시설</h2>
        <div className="list">
          {Object.entries(item.accessibility_straight_line_m ?? {}).map(([key, value]) => (
            <div className="item" key={key}>
              <strong>{ACCESS_LABELS[key] ?? key}</strong>
              <span className="small muted">{value ? `${value.name} · 직선 ${formatNumber(value.dist_m)} m` : "정보 없음"}</span>
            </div>
          ))}
        </div>
        <p className="muted small"><span className="tag">직선</span></p>
      </section>
    </main>
  );
}
