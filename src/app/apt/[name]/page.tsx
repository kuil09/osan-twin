import review from "@/lib/apt-review.json";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readDataJson } from "@/lib/data";
import { formatNumber } from "@/lib/format";

type Complex = {
  name: string;
  address: string;
  haengjeong_dong: string;
  beopjeong_dong: string | null;
  households: string;
  buildings: string;
  approval_date: string;
  lat: number | null;
  lon: number | null;
  coord_source: string;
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
  const data = await readDataJson<{ complexes: Complex[] }>("apt_profiles.json");
  const item = data.complexes.find((complex) => complex.name === name);
  if (!item) notFound();
  const record = review.rows.find(row => row.name === item.name);
  const address = item.address.split("(")[0].replace(/\s/g, "").replace(/^경기도오산시/, "");
  const audited = record && record.road === address && record.year === item.approval_date.slice(0, 4)
    && record.district === (item.beopjeong_dong || "");
  const query = audited ? record.query : undefined;
  const note = record?.status === "ambiguous" ? "같은 도로명주소에 단지명이 둘 이상 있어요. 동과 지번도 확인하세요."
    : record?.status === "differentDistrict" ? "두 자료의 법정동이 달라요. 도로명주소로 확인하세요."
    : !query ? "단지명을 확정하지 못했어요. 아래 주소로 검색하세요." : null;

  return (
    <main className="page">
      <p className="small"><Link href="/apt">단지 목록</Link></p>
      <h1>{item.name}</h1>
      <p className="lede">{item.haengjeong_dong}</p>
      <section className="grid three">
        <article className="card"><div className="stat"><b>{item.households}</b><span>세대</span></div></article>
        <article className="card"><div className="stat"><b>{item.buildings}</b><span>동</span></div></article>
        <article className="card"><div className="stat"><b>{item.approval_date}</b><span>사용승인</span></div></article>
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>아파트 실거래 조회</h2>
        {query && <p>국토교통부 조회명 <strong>{query}</strong></p>}
        {note && <p>{note}</p>}
        <p>경기도 오산시 {item.address}</p>
        <a href={review.url} target="_blank" rel="noopener noreferrer">국토교통부에서 매매·전월세 확인 ↗</a>
        <p className="small muted">조회명 대조 {review.checkedAt} · 거래는 신고 또는 해제에 따라 달라질 수 있어요.</p>
      </section>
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
