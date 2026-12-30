"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { EVENT_CATEGORIES, FACILITY_TYPES, facilityDate, labelOf } from "@/lib/labels";
import { safeHttpUrl } from "@/lib/format";

const KIND_LABEL: Record<string, string> = {
  event: "동네 일정",
  program: "오산시 지원",
  waste: "생활 규칙",
  road: "도로·공사",
  business: "가게 변동",
  place: "생활 장소",
  change: "동네 변화",
};

export function SearchView({
  facilities,
  stores,
  apts,
  welfare,
  events,
  local,
}: {
  facilities: Array<Record<string, string>>;
  stores: Array<[string, string, number, number, string]>;
  apts: Array<{ name: string; address: string; haengjeong_dong: string }>;
  welfare: Array<{ id: string; title: string; ministry: string; summary: string }>;
  events: Array<{ title: string; category: string; url: string; dongs: string[] }>;
  local: Array<{
    id: string;
    kind: string;
    title: string;
    summary: string;
    source: string;
    url: string | null;
    deadline: string | null;
    lat: number | null;
    text: string;
    positions: Array<{ stance: string; who: string; reason: string; url: string | null }>;
  }>;
}) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const q = query.trim();

  const results = useMemo(() => {
    if (q.length < 1) return null;
    const hit = (text: string) => text.includes(q);
    return {
      local: local.filter((item) => hit(item.text)).slice(0, 30),
      facilities: facilities.filter((item) => hit(`${item.n ?? ""} ${item.addr ?? ""} ${item.hd ?? ""} ${labelOf(FACILITY_TYPES, item.t)}`)).slice(0, 20),
      stores: stores.filter((row) => hit(`${row[0]} ${row[1]} ${row[4]}`)).slice(0, 20),
      apts: apts.filter((item) => hit(`${item.name} ${item.address} ${item.haengjeong_dong}`)).slice(0, 20),
      events: events.filter((item) => hit(`${item.title} ${item.dongs.join(" ")}`)).slice(0, 20),
      welfare: welfare.filter((item) => hit(`${item.title} ${item.ministry} ${item.summary}`)).slice(0, 20),
    };
  }, [q, facilities, stores, apts, events, welfare, local]);

  return (
    <main className="page">
      <h1>검색</h1>
      <p className="lede">동네 생활, 시설, 상가, 아파트, 소식, 복지</p>
      <input className="search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="예: 도서관, 세교, 약국" />
      {!results ? <p className="muted" style={{ marginTop: 16 }}>검색어를 입력하면 결과가 나타납니다.</p> : null}
      {results ? (
        <div className="grid" style={{ marginTop: 16 }}>
          <ResultCard title={`동네 생활 ${results.local.length}건`}>
            {results.local.map((item) => (
              <div className="item" key={item.id}>
                <button type="button" onClick={() => setOpenId(openId === item.id ? null : item.id)}>
                  <strong>{item.title}</strong>
                </button>
                <span className="small muted">
                  {KIND_LABEL[item.kind] ?? item.kind}
                  {item.deadline ? ` · 마감 ${item.deadline}` : ""}
                  {item.lat == null ? " · 위치 미확인" : ""}
                  {item.source ? ` · ${item.source}` : ""}
                </span>
                {openId === item.id ? (
                  <>
                    {item.summary ? <p className="small">{item.summary}</p> : null}
                    {item.positions.map((position, index) => (
                      <p className="small" key={index}>
                        {[position.who, position.stance, position.reason].filter(Boolean).join(" · ")}
                        {position.url ? <> · <a href={position.url} target="_blank" rel="noreferrer">출처</a></> : null}
                      </p>
                    ))}
                    {item.url ? <a className="small" href={item.url} target="_blank" rel="noreferrer">출처 보기</a> : null}
                  </>
                ) : null}
              </div>
            ))}
          </ResultCard>
          <ResultCard title={`시설 ${results.facilities.length}건`}>
            {results.facilities.map((item, index) => (
              <div className="item" key={`${item.n}-${index}`}>
                <strong>{item.n}</strong>
                {facilityDate(item.reference_date) && <span className="small"> · {facilityDate(item.reference_date)}</span>}
                {item.prec === "complex_center" && <span className="small"> · 아파트 단지 대표 위치</span>}
                <span className="small muted">{labelOf(FACILITY_TYPES, item.t)} · {item.hd} · {item.addr || "주소 없음"}</span>
              </div>
            ))}
          </ResultCard>
          <ResultCard title={`상가 ${results.stores.length}건`}>
            {results.stores.map((row, index) => (
              <div className="item" key={`${row[0]}-${index}`}>
                <strong>{row[0]}</strong>
                <span className="small muted">{row[1]} · {row[4]} · 검색 보조</span>
              </div>
            ))}
          </ResultCard>
          <ResultCard title={`아파트 ${results.apts.length}건`}>
            {results.apts.map((item) => (
              <div className="item" key={item.name}>
                <Link href={`/apt/${encodeURIComponent(item.name)}`}><strong>{item.name}</strong></Link>
                <span className="small muted">{item.haengjeong_dong} · {item.address}</span>
              </div>
            ))}
          </ResultCard>
          <ResultCard title={`소식 ${results.events.length}건`}>
            {results.events.map((item) => {
              const href = safeHttpUrl(item.url);
              return (
                <div className="item" key={item.title}>
                  {href ? <a href={href} target="_blank" rel="noreferrer"><strong>{item.title}</strong></a> : <strong>{item.title}</strong>}
                  <span className="small muted">{labelOf(EVENT_CATEGORIES, item.category)}</span>
                </div>
              );
            })}
          </ResultCard>
          <ResultCard title={`복지 ${results.welfare.length}건`}>
            {results.welfare.map((item) => (
              <div className="item" key={item.id}>
                <Link href={`/welfare?q=${encodeURIComponent(item.title)}`}><strong>{item.title}</strong></Link>
                <span className="small muted">{item.ministry} · 전국 공통 복지</span>
              </div>
            ))}
          </ResultCard>
        </div>
      ) : null}
    </main>
  );
}

function ResultCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="list">{children}</div>
    </section>
  );
}
