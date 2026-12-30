import Link from "next/link";
import { notFound } from "next/navigation";
import { BarList, Sparkline } from "@/components/Charts";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { FACILITY_TYPES, labelOf } from "@/lib/labels";

type PopRow = { period: string; total_pop: number; households: number };

export default async function DongPage({ params }: { params: Promise<{ name: string }> }) {
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);
  const [dongStats, city, stores] = await Promise.all([
    readDataJson<{ features: Array<{ properties: Record<string, unknown> & { name: string; facilities: Record<string, number> } }> }>("dong_stats.json"),
    readDataJson<{
      population_timeseries_by_dong: Record<string, PopRow[]>;
      age_distribution: Record<string, Array<{ age_group: string; total: number; male: number; female: number }>>;
      real_estate_by_dong: Array<{ dong: string; deal_type: string; count: number; avg_price_manwon: number; avg_price_per_m2_manwon: number }>;
      population_dong_meta: Record<string, { historical?: boolean; note?: string }>;
    }>("city_stats.json"),
    readDataJson<{ rows: Array<[string, string, number, number, string]> }>("stores.json"),
  ]);

  const dong = dongStats.features.find((feature) => feature.properties.name === name);
  if (!dong) notFound();
  const props = dong.properties;
  const series = city.population_timeseries_by_dong[name] ?? [];
  const ages = city.age_distribution[`2026-11|${name}`] ?? [];
  const deals = city.real_estate_by_dong.filter((row) => row.dong === name);
  const mix = new Map<string, number>();
  for (const row of stores.rows) {
    if (row[4] === name) mix.set(row[1], (mix.get(row[1]) ?? 0) + 1);
  }

  return (
    <main className="page">
      <p className="small"><Link href="/dong">동네 목록</Link></p>
      <h1>{name}</h1>
      <p className="lede">
        인구 {formatNumber(Number(props.population_2026_11))}명 · {formatNumber(Number(props.households_2026_11))}세대 ·
        밀도 {formatNumber(Number(props.density_per_km2))}명/km²
      </p>

      <section className="grid two">
        <article className="card">
          <h2>인구 추이</h2>
          <Sparkline label={`${name} 인구 추이`} points={series.map((row) => ({ x: row.period, y: row.total_pop }))} />
          <p className="muted small">{series[0]?.period}부터 {series.at(-1)?.period}까지 주민등록 인구</p>
        </article>
        <article className="card">
          <h2>연령 분포</h2>
          <BarList rows={ages.map((row) => ({ label: row.age_group, value: row.total }))} unit="명" />
          <p className="muted small">2026년 11월 행정안전부 주민등록 연령별 인구</p>
        </article>
      </section>

      <section className="grid two" style={{ marginTop: 14 }}>
        <article className="card">
          <h2>부동산</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>유형</th><th>건수</th><th>평균</th><th>㎡당</th></tr></thead>
              <tbody>
                {deals.map((row) => (
                  <tr key={row.deal_type}>
                    <td>{row.deal_type}</td>
                    <td>{formatNumber(row.count)}</td>
                    <td>{formatNumber(row.avg_price_manwon, 1)}만원</td>
                    <td>{formatNumber(row.avg_price_per_m2_manwon, 1)}만원</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">국토교통부 아파트 실거래 최근 1년 집계</p>
        </article>
        <article className="card">
          <h2>상권 구성</h2>
          <BarList rows={[...mix.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} unit="곳" />
          <p className="muted small">소상공인시장진흥공단 상가정보 2026-09-30, 이 행정동 상가</p>
        </article>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>시설</h2>
        <BarList
          rows={Object.entries(props.facilities ?? {})
            .sort((a, b) => b[1] - a[1])
            .map(([key, value]) => ({ label: key === "bus_stop" ? "버스정류장" : labelOf(FACILITY_TYPES, key, key), value }))}
          unit="곳"
        />
        <p className="muted small">
          사고다발지역 {String(props.accident_hotspots)}곳 · 주정차 단속 {formatNumber(Number(props.parking_violations_2025_tagged))}건 ·
          침수 참고 높음 {String(props.flood_screening_high_km2)} km²
        </p>
      </section>
    </main>
  );
}
