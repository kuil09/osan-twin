import Link from "next/link";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";

export default async function DongIndexPage() {
  const dongs = await readDataJson<{
    features: Array<{
      properties: {
        name: string;
        population_2026_11: number;
        households_2026_11: number;
        area_km2: number;
      };
    }>;
  }>("dong_stats.json");

  return (
    <main className="page">
      <h1>동네</h1>
      <p className="lede">오산의 동네</p>
      <div className="grid two">
        {dongs.features.map((feature) => (
          <Link className="card" key={feature.properties.name} href={`/dong/${encodeURIComponent(feature.properties.name)}`}>
            <h2>{feature.properties.name}</h2>
            <p>인구 {formatNumber(feature.properties.population_2026_11)}명 · {formatNumber(feature.properties.households_2026_11)}세대</p>
            <p className="muted small">면적 {feature.properties.area_km2} km² · 2026년 11월 주민등록</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
