"use client";

import { useMemo, useState } from "react";
import { safeHttpUrl } from "@/lib/format";

type Program = {
  id: string;
  title: string;
  summary: string;
  url: string;
  ministry: string;
  department: string;
  contact: string;
  scope_label: string;
};

export function WelfareView({
  source,
  programs,
  localPrograms = [],
}: {
  source: string;
  programs: Program[];
  localPrograms?: Array<{ id: string; title: string; summary: string; url: string | null; source: string }>;
}) {
  const [ministry, setMinistry] = useState("");
  const ministries = useMemo(() => [...new Set(programs.map((program) => program.ministry))].sort(), [programs]);
  const filtered = programs.filter(program => !ministry || program.ministry === ministry);

  return (
    <main className="page">
      <h1>복지 프로그램</h1>
      <p className="lede"><span className="tag">오산시</span> 자체 지원을 먼저 보고, 전국 공통 복지는 따로 표시합니다.</p>
      <div className="list" style={{ marginTop: 12 }}>
        {localPrograms
          .map((program) => (
            <article className="card" key={program.id}>
              {program.url ? <a href={program.url} target="_blank" rel="noreferrer"><strong>{program.title}</strong></a> : <strong>{program.title}</strong>}
              <p className="small" style={{whiteSpace:"pre-line"}}>{program.summary}</p>
              <p className="small muted">{program.source} · 오산시 지원</p>
            </article>
          ))}
      </div>
      <p className="lede" style={{ marginTop: 18 }}><span className="tag">전국 공통</span> 중앙부처 복지서비스</p>
      <div className="row" style={{ margin: "14px 0" }}>
        <select aria-label="담당 부처" value={ministry} onChange={(event) => setMinistry(event.target.value)}>
          <option value="">모든 부처</option>
          {ministries.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
      <p className="muted small">{filtered.length}건 · {source}</p>
      <div className="list" style={{ marginTop: 12 }}>
        {filtered.slice(0, 40).map((program) => {
          const href = safeHttpUrl(program.url);
          return (
            <article className="card" key={program.id}>
              {href ? <a href={href} target="_blank" rel="noreferrer"><strong>{program.title}</strong></a> : <strong>{program.title}</strong>}
              <p className="small">{program.summary}</p>
              <p className="small muted">{program.ministry} · {program.department}</p>
              <p className="small muted">{program.scope_label}</p>
            </article>
          );
        })}
      </div>
    </main>
  );
}
