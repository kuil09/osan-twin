"use client";

import { useMemo, useState } from "react";
import { BarList } from "@/components/Charts";
import { formatNumber, safeHttpUrl } from "@/lib/format";
import { recomputeSegyo } from "@/lib/segyo";

type Segyo = {
  official_designation: {
    notice_number: string;
    designation_date: string;
    developer: string;
    area_m2: number;
    legal_dongs: string[];
    planned_households: number;
    official_planned_population: number;
    policy_briefing_url: string;
    official_map_viewer: string;
    source_url: string;
    design_url: string;
    public_reading: { office: string; phone: string }[];
  };
  survey_procurement: { posted: string; publisher: string; areas: { area: number; url: string }[] };
  observed_osan_baseline_2026_11: {
    pop_per_household: number;
    share_0_9_pct: number;
    share_10_19_pct: number;
    source: string;
  };
  assumptions: string[];
  boundary_note: string;
  scenarios: Record<string, { estimated_population: number; total_k12_students: number }>;
};

type Flood = {
  label: string;
  method: Record<string, string>;
  city_totals: Record<string, number>;
  by_dong: Array<{ dong: string; high_km2: number; med_km2: number; high_buildings: number; med_buildings: number }>;
  top_rainfall_days_openmeteo_2020_2026: Array<{ date: string; precip_mm: number }>;
};

type Traffic = {
  label: string;
  caveat: string;
  road_network_summary: { total_segments: number; total_length_km: number; length_km_by_dong: Record<string, number> };
  parking_violations_2025: {
    total_events: number;
    by_hour: Array<{ hour: number; count: number }>;
    by_identified_dong: Record<string, number>;
    top_20_places: Array<{ place: string; count: number }>;
  };
  transit_hubs: Array<{ name: string; lat: number; lon: number }>;
};

type Highway = {
  source: string;
  note: string;
  segments: Array<{ route: string; segment: string; direction: string; daily_total: number; hourly: Array<{ hour: number; vehicles: number }> }>;
};

export function ScenarioView({
  segyo,
  flood,
  traffic,
  highway,
}: {
  segyo: Record<string, unknown>;
  flood: Record<string, unknown>;
  traffic: Record<string, unknown>;
  highway: Record<string, unknown>;
}) {
  const s = segyo as unknown as Segyo;
  const f = flood as unknown as Flood;
  const t = traffic as unknown as Traffic;
  const h = highway as unknown as Highway;
  const [households, setHouseholds] = useState(s.official_designation.planned_households);
  const [pph, setPph] = useState(2.3);
  const [classSize, setClassSize] = useState(25);
  const result = useMemo(() => recomputeSegyo({ households, peoplePerHousehold: pph, classSize }), [households, pph, classSize]);
  const briefing = safeHttpUrl(s.official_designation.policy_briefing_url);
  const notice = safeHttpUrl(s.official_designation.source_url);
  const drawings = safeHttpUrl(s.official_designation.official_map_viewer);
  const design = safeHttpUrl(s.official_designation.design_url);

  return (
    <main className="page">
      <h1>시나리오</h1>

      <section className="card">
        <h2>세교3지구</h2>
        <p>{s.official_designation.notice_number} · 지정일 {s.official_designation.designation_date} · {s.official_designation.developer}</p>
        <p className="small">지정 면적 {formatNumber(s.official_designation.area_m2)}㎡ · {s.official_designation.legal_dongs.join("·")} 일부</p>
        <p className="small">고시문 붙임 1에서 법정동과 지번을 찾고 ‘편입면적’을 세부 지형도면과 대조하세요.</p>
        <div className="row">
          {notice && <a className="chip-btn" href={notice} target="_blank" rel="noreferrer">지정 고시·총괄도 ↗</a>}
          {drawings && <a className="chip-btn" href={drawings} target="_blank" rel="noreferrer">세부 지형도면 열람 ↗</a>}
        </div>
        <p className="muted small">{s.boundary_note}</p>
        <details>
          <summary>열람 문의와 지장물 조사 공고</summary>
          {s.official_designation.public_reading.map(({ office, phone }) =>
            <p key={phone} className="small">{office} <a href={"tel:" + phone}>{phone}</a></p>)}
          <p className="small">{s.survey_procurement.publisher}가 {s.survey_procurement.posted}에 낸 지장물 기본조사 용역 입찰이에요. 입찰 기한은 조사 업체에 적용돼요. 주민 의견 제출이나 보상 신청은 별도 공고를 확인하세요.</p>
          <div className="row">
            {s.survey_procurement.areas.map(({ area, url }) => {
              const href = safeHttpUrl(url);
              return href && <a key={area} className="chip-btn" href={href} target="_blank" rel="noreferrer">{area}구역 입찰 공고 ↗</a>;
            })}
          </div>
        </details>
        <h3>세대수에 따른 인구와 학교 수요</h3>
        <p className="small">LH 설계 공모 기준은 {formatNumber(s.official_designation.planned_households)}세대, {formatNumber(s.official_designation.official_planned_population)}명이에요. 국토교통부가 지구 지정 당시 발표한 지구계획 최초 승인 목표는 2028년이에요.</p>
        <div className="row">
          {design && <a className="chip-btn" href={design} target="_blank" rel="noreferrer">LH 설계 공모 지침서 4쪽 ↗</a>}
          {briefing && <a className="chip-btn" href={briefing} target="_blank" rel="noreferrer">지구 지정 당시 발표 ↗</a>}
        </div>

        <div className="grid three" style={{ marginTop: 12 }}>
          <label className="field">세대수
            <input type="number" min={1} value={households} onChange={(event) => setHouseholds(Number(event.target.value) || 0)} />
          </label>
          <label className="field">세대당 인구
            <input type="number" min={0.1} step={0.001} value={pph} onChange={(event) => setPph(Number(event.target.value) || 0)} />
          </label>
          <label className="field">학급당 인원
            <input type="number" min={1} value={classSize} onChange={(event) => setClassSize(Number(event.target.value) || 1)} />
          </label>
        </div>
        <div className="row">
          <button className="chip-btn" type="button" onClick={() => setPph(2.3)}>LH 공모 기준 2.30명</button>
          <button className="chip-btn" type="button" onClick={() => setPph(s.observed_osan_baseline_2026_11.pop_per_household)}>2026-11 오산 평균 {s.observed_osan_baseline_2026_11.pop_per_household}명</button>
        </div>
        <div className="grid three" style={{ marginTop: 12 }}>
          <div className="stat"><b>{formatNumber(result.population)}</b><span>추정 인구</span></div>
          <div className="stat"><b>{formatNumber(result.totalStudents)}</b><span>초·중·고 추정 학생</span></div>
          <div className="stat"><b>{formatNumber(result.classes.elementary + result.classes.middle + result.classes.high)}</b><span>추정 학급</span></div>
        </div>
        <p className="small">초등 {formatNumber(result.elementary)}명 · 중등 {formatNumber(result.middle)}명 · 고등 {formatNumber(result.high)}명</p>
        <p className="small">학교당 30학급 기준 추정 학교 수: 초 {result.schools.elementary} · 중 {result.schools.middle} · 고 {result.schools.high}</p>
        <p className="muted small">
          {formatNumber(s.official_designation.planned_households)}세대일 때 LH 공모 기준 {formatNumber(s.scenarios.official_plan_basis_2_30_pph.estimated_population)}명 · 오산 평균 적용 시 {formatNumber(s.scenarios.observed_osan_ratio_basis.estimated_population)}명
        </p>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>침수 취약 <span className="tag">참고</span></h2>
        <div className="grid three">
          <div className="stat"><b>{f.city_totals.high_susceptibility_km2}</b><span>높음 km²</span></div>
          <div className="stat"><b>{f.city_totals.medium_susceptibility_km2}</b><span>중간 km²</span></div>
          <div className="stat"><b>{formatNumber(f.city_totals.high_exposed_buildings)}</b><span>높음 노출 건물</span></div>
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>행정동</th><th>높음 km²</th><th>중간 km²</th><th>높음 건물</th></tr></thead>
            <tbody>
              {f.by_dong.map((row) => (
                <tr key={row.dong}><td>{row.dong}</td><td>{row.high_km2}</td><td>{row.med_km2}</td><td>{row.high_buildings}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>강수 상위일 <span className="tag">추정</span></h3>
        <BarList rows={f.top_rainfall_days_openmeteo_2020_2026.map((row) => ({ label: row.date.slice(5), value: row.precip_mm }))} unit="mm" />
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>교통과 주차</h2>
        <p className="small">도로 {formatNumber(t.road_network_summary.total_segments)}구간 · {t.road_network_summary.total_length_km} km</p>
        <BarList rows={Object.entries(t.road_network_summary.length_km_by_dong).map(([label, value]) => ({ label, value }))} unit="km" />
        <h3>2025년 주정차 단속 시간대</h3>
        <p className="small">총 {formatNumber(t.parking_violations_2025.total_events)}건</p>
        <BarList rows={t.parking_violations_2025.by_hour.map((row) => ({ label: `${row.hour}시`, value: row.count }))} />
        <h3>단속이 많은 장소</h3>
        <div className="list">
          {t.parking_violations_2025.top_20_places.slice(0, 8).map((row) => (
            <div className="item" key={row.place}><strong>{row.place}</strong><span className="small muted">{formatNumber(row.count)}건</span></div>
          ))}
        </div>
        <h3>고속도로 교통량</h3>
        <p className="small muted">{h.source}</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>노선</th><th>구간</th><th>방향</th><th>일 교통량</th></tr></thead>
            <tbody>
              {h.segments.map((segment) => (
                <tr key={`${segment.segment}-${segment.direction}`}>
                  <td>{segment.route}</td><td>{segment.segment}</td><td>{segment.direction}</td><td>{formatNumber(segment.daily_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
