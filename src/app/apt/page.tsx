import Link from "next/link";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import "./apartments.css";

export default async function AptIndexPage() {
  const data = await readDataJson<{
    total_complexes: number;
    complex_source: {reference_date:string};
    complexes: Array<{ name: string; haengjeong_dong: string; households: string; address: string }>;
  }>("apt_profiles.json");
  const districts = ["중앙동","대원1동","대원2동","남촌동","신장1동","신장2동","세마동","초평동"];
  const groups = districts.map(dong=>({
    dong, items:data.complexes.filter(item=>item.haengjeong_dong===dong)
      .sort((a,b)=>a.name.localeCompare(b.name,"ko",{numeric:true})),
  }));
  return (
    <main className="page apt-page">
      <h1>아파트 단지</h1>
      <p className="lede">{data.total_complexes}개 단지 · {data.complex_source.reference_date.replaceAll("-",".")} 기준</p>
      <nav className="apt-districts" aria-label="행정동 바로가기" id="districts">
        {groups.map(({dong})=><a href={"#"+encodeURIComponent(dong)} key={dong}>{dong}</a>)}
      </nav>
      {groups.map(({dong,items})=><section key={dong} id={dong} className="apt-group">
        <h2>{dong} <small>{items.length}곳</small><a href="#districts">동 선택 ↑</a></h2>
        <ul>{items.map(item=><li key={item.name}>
          <Link href={"/apt/"+encodeURIComponent(item.name)} prefetch={false}>
            <strong>{item.name}</strong>
            <span className="small muted">{formatNumber(Number(item.households))}세대 · {item.address}</span>
          </Link>
        </li>)}</ul>
      </section>)}
      <Link className="apt-back" href="/sources#apartments" prefetch={false}>단지·시설 자료 기준 ›</Link>
    </main>
  );
}
