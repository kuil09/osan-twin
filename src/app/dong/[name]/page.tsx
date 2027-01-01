import { facilityCounts, readReviewedFacilities } from "@/lib/map/facility-assignments";
import review from "@/lib/apt-review.json";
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
  const [dongStats, city, stores, locations] = await Promise.all([
    readDataJson<{ features: Array<{ properties: Record<string, unknown> & { name: string } }> }>("dong_stats.json"),
    readDataJson<{
      population_timeseries_by_dong: Record<string, PopRow[]>;
      age_distribution: Record<string, Array<{ age_group: string; total: number; male: number; female: number }>>;
      population_dong_meta: Record<string, { historical?: boolean; note?: string }>;
    }>("city_stats.json"),
    readDataJson<{ rows: Array<[string, string, number, number, string]> }>("stores.json"),
    readReviewedFacilities(),
  ]);

  const dong = dongStats.features.find((feature) => feature.properties.name === name);
  if (!dong) notFound();
  const props = dong.properties;
  const series = city.population_timeseries_by_dong[name] ?? [];
  const ages = city.age_distribution[`2026-11|${name}`] ?? [];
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
          <h2>아파트 실거래 조회</h2>
          <p>국토교통부에서 경기도 오산시를 고른 뒤 단지명이나 도로명주소로 검색하세요.</p>
          <p><Link href="/apt">오산시 아파트 단지명과 주소 찾기</Link></p>
          <p><a href={review.url} target="_blank" rel="noopener noreferrer">국토교통부 매매·전월세 지도 ↗</a></p>
          <p className="small muted">신고일 기준 공식 통계를 확인하지 못해 {name}의 거래 건수와 평균 가격은 표시하지 않습니다.</p>
        </article>
        <article className="card">
          <h2>상권 구성</h2>
          <BarList rows={[...mix.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} unit="곳" />
          <p className="muted small">소상공인시장진흥공단 상가정보 2026-09-30, 이 행정동 상가</p>
        </article>
      </section>

      <section className="card dong-facilities" style={{ marginTop: 14 }}>
        <h2>시설별 등록 지점</h2>
        <BarList
          rows={facilityCounts(locations.features, name).map(([key, value]) => ({
            label: key === "bus_stop_molit" ? "버스정류장" : labelOf(FACILITY_TYPES, key, key), value,
          }))}
          unit="곳"
        />
        <p className="muted small">
          시설 명부에 등록된 지점을 동별로 셉니다. 같은 주소에 여러 시설이 있을 수 있어요.
          정류장은 국토교통부 정류장 번호별로 세며 승차가 어려운 종점도 포함합니다.
        </p>
        <Link href="/sources#facility-districts" className="district-method" prefetch={false}>위치와 집계 기준 보기</Link>
        <p className="muted small">
          어린이집 수는 교육부 어린이집정보공개포털에서 2026년 11월 30일 기준 정상 운영으로 공시한 시설입니다.
          화장실·전기차 충전소·무더위쉼터·보호수·CCTV는 2020년 자료여서 시설 수에서 제외했습니다.
        </p>
        <p className="muted small">
          사고다발지역 {String(props.accident_hotspots)}곳 · 주정차 단속 {formatNumber(Number(props.parking_violations_2025_tagged))}건 ·
          침수 참고 높음 {String(props.flood_screening_high_km2)} km²
        </p>
      </section>
    </main>
  );
}
