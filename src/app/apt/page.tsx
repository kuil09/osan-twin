import Link from "next/link";
import { readDataJson } from "@/lib/data";

export default async function AptIndexPage() {
  const data = await readDataJson<{
    total_complexes: number;
    joined_with_molit_tx: number;
    note: string;
    complexes: Array<{ name: string; haengjeong_dong: string; households: string; address: string }>;
  }>("apt_profiles.json");

  return (
    <main className="page">
      <h1>아파트 단지</h1>
      <p className="lede">{data.total_complexes}개 단지</p>
      <div className="list card">
        {data.complexes.map((item) => (
          <div className="item" key={item.name}>
            <Link href={`/apt/${encodeURIComponent(item.name)}`}><strong>{item.name}</strong></Link>
            <span className="small muted">{item.haengjeong_dong} · {item.households}세대 · {item.address}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
