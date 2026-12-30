import Link from "next/link";
import { BarList, Sparkline } from "@/components/Charts";
import { readDataJson } from "@/lib/data";
import { formatNumber, safeHttpUrl } from "@/lib/format";

export default async function OverviewPage() {
  const city = await readDataJson<{
    budget_2026: Array<{ title: string; summary: string; value: number; unit: string }>;
    city_overview: Array<{ title: string; summary: string; url: string }>;
    weather_history_monthly: Array<{ month: string; temp_mean_c: number; precip_total_mm: number }>;
    traffic_accidents: { yearly_city_totals: { source: string; rows: Array<{ year: number; accidents: number; casualties: number; deaths: number }> } };
    population_timeseries_by_dong: Record<string, Array<{ period: string; total_pop: number }>>;
  }>("city_stats.json");

  const pop = city.population_timeseries_by_dong["오산시 전체"] ?? [];
  const history = city.city_overview.filter((item) => item.title.includes("역사") || item.title.includes("연혁"));

  return (
    <main className="page">
      <h1>시 현황</h1>

      <section className="card">
        <h2>2026년 예산</h2>
        <BarList rows={city.budget_2026.filter((row) => row.title.startsWith("일반회계 —")).map((row) => ({ label: row.title.replace("일반회계 — ", ""), value: row.value }))} unit="억원" />
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <tbody>
              {city.budget_2026.slice(0, 5).map((row) => (
                <tr key={row.title}><th>{row.title}</th><td>{formatNumber(row.value, 1)}{row.unit}</td><td className="small muted">{row.summary}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid two" style={{ marginTop: 14 }}>
        <article className="card">
          <h2>인구</h2>
          <Sparkline label="오산시 전체 인구" points={pop.map((row) => ({ x: row.period, y: row.total_pop }))} />
          <p className="muted small">행정안전부 주민등록 인구, {pop[0]?.period}–{pop.at(-1)?.period}</p>
        </article>
        <article className="card">
          <h2>교통사고 연간 합계</h2>
          <BarList rows={city.traffic_accidents.yearly_city_totals.rows.map((row) => ({ label: String(row.year), value: row.accidents }))} unit="건" />
          <p className="muted small">{city.traffic_accidents.yearly_city_totals.source}</p>
        </article>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>날씨 기록 <span className="tag">추정</span></h2>
        <Sparkline label="월평균 기온" points={city.weather_history_monthly.map((row) => ({ x: row.month, y: row.temp_mean_c }))} />
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>연혁</h2>
        {history.map((item) => {
          const href = safeHttpUrl(item.url);
          return (
            <article key={item.title} style={{ marginBottom: 12 }}>
              <strong>{item.title}</strong>
              <p className="small">{item.summary}</p>
              {href ? <a className="small" href={href} target="_blank" rel="noreferrer">원문</a> : null}
            </article>
          );
        })}
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>시 개요</h2>
        <div className="list">
          {city.city_overview.map((item) => (
            <div className="item" key={item.title}>
              <strong>{item.title}</strong>
              <span className="small">{item.summary}</span>
            </div>
          ))}
        </div>
      </section>

      <p className="footer-note">
        <Link href="/scenarios">시나리오</Link> · <Link href="/welfare">복지</Link> · <Link href="/sources">출처와 라이선스</Link> · <Link href="/apt">아파트</Link>
      </p>
    </main>
  );
}
