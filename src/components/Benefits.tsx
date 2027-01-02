"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { benefitExpiresAt, benefits, benefitsCheckedOn, type Benefit, type BenefitsFeed, type BenefitUpdate } from "@/lib/benefits";
import { clayIcon } from "@/lib/clay-icons";
import { cachedRequest } from "@/lib/live/client-cache";
import styles from "./benefits.module.css";

const scopes = ["전체", "오산시", "경기도", "전국"] as const;
const external = { target: "_blank", rel: "noopener noreferrer" };

// Keep the most useful condition visible before expanding each service.
const previews: Record<string, { icon: string; hint: string }> = {
  "400000000107": { icon: clayIcon("school"), hint: "첫 입소 준비금 1회 지원" },
  O00009300001: { icon: clayIcon("home"), hint: "다자녀·한부모·조손 가정 등" },
  O00009200001: { icon: clayIcon("community_center"), hint: "65세 이상·다자녀 가족 등" },
  "400000000124": { icon: clayIcon("welfare"), hint: "별도 가입 없이 보험금 청구" },
  O00009200006: { icon: "/clay/foldmap.webp", hint: "경차·저공해차 등 주차 할인" },
  "400000000117": { icon: clayIcon("welfare"), hint: "다음 달에 요금 일부 환급" },
  O00009200005: { icon: "/clay/foldmap.webp", hint: "거리별 요금으로 차량 이용" },
  "641000000137": { icon: clayIcon("clinic"), hint: "2026년 출생아까지 지원" },
  B55145700016: { icon: "/clay/station-rail.webp", hint: "임산부와 동반 1명까지 할인" },
};

function validDay(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function BenefitCard({ item, extra }: { item: Benefit; extra?: BenefitUpdate }) {
  const preview = previews[item.id];
  const documents = Array.isArray(extra?.documents)
    ? [...new Set(extra.documents.filter(line => typeof line === "string").map(line => line.trim()).filter(Boolean))]
    : [];
  const deadline = typeof extra?.deadline === "string" ? extra.deadline.trim() : "";
  const updated = extra?.updated;

  return (
    <details className={styles.card} data-benefit={item.id}>
      <summary>
        <Image unoptimized alt="" src={preview?.icon ?? clayIcon("welfare")} width={40} height={40}/>
        <span>
          <strong>{item.name}</strong>
          {preview && <small>{preview.hint}</small>}
        </span>
      </summary>
      <div className={styles.body}>
        <dl>
          <dt>지원 대상</dt><dd>{item.target}</dd>
          <dt>혜택</dt><dd>{item.support}</dd>
          <dt>신청 기한</dt>
          <dd>
            {item.deadline}
            {deadline && !item.deadline.includes(deadline) && (
              <span className={styles.deadline}>정부24 안내 · {deadline}</span>
            )}
          </dd>
          <dt>신청 방법</dt><dd>{item.method}</dd>
          {documents.length > 0 && (
            <>
              <dt>구비서류</dt>
              <dd><ul>{documents.map(line => <li key={line}>{line}</li>)}</ul></dd>
            </>
          )}
        </dl>
        <div className={styles.actions}>
          {item.action && (
            <a {...external} href={item.action.url}>
              {item.action.label}<span aria-hidden="true">↗</span>
            </a>
          )}
          {item.phone && (
            <a href={"tel:" + item.phone.replaceAll("-", "")}>전화 문의 {item.phone}</a>
          )}
          <a {...external} href={item.url} aria-label={item.name + " 정부24 상세 (새 창)"}>
            정부24 상세<span aria-hidden="true">↗</span>
          </a>
        </div>
        {validDay(updated) && <small className={styles.date}>정부24 수정일 <time dateTime={updated}>{updated}</time></small>}
      </div>
    </details>
  );
}

export function Benefits() {
  const [scope, setScope] = useState<(typeof scopes)[number]>("전체");
  const [updates, setUpdates] = useState<BenefitsFeed["items"]>([]);

  useEffect(() => {
    let active = true, pending = false, due = 0, timer = 0;
    const check = async () => {
      if (!active || pending || document.visibilityState !== "visible" || Date.now()<due) return;
      pending = true;
      setUpdates([]);
      window.clearTimeout(timer);
      try {
        const feed = await cachedRequest<BenefitsFeed>("/api/benefits",300_000,{
          expiresAt:benefitExpiresAt, timeoutMs:20_000,
        }).pending;
        if (!active) return;
        if (!Array.isArray(feed?.items)) throw Error("Invalid benefits");
        due = benefitExpiresAt(feed);
        if (due<=Date.now()) throw Error("Expired benefits");
        setUpdates(feed.items);
      } catch {
        // Keep the reviewed instructions while the supplemental feed is down.
        due=Date.now()+300_000;
      } finally {
        pending = false;
        if (active) timer = window.setTimeout(check,Math.max(0,due-Date.now()));
      }
    };
    void check();
    document.addEventListener("visibilitychange",check);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",check);
    };
  }, []);

  return (
    <section className={styles.directory} aria-label="생활 혜택">
      <h2><Image unoptimized src={clayIcon("welfare")} width={34} height={34} alt=""/>생활 혜택</h2>
      <div className={styles.filters} role="group" aria-label="혜택 지역">
        {scopes.map(area => (
          <button type="button" key={area} aria-pressed={area === scope} onClick={() => setScope(area)}>
            {area} <b>{area === "전체" ? benefits.length : benefits.filter(item => item.scope === area).length}</b>
          </button>
        ))}
      </div>
      {scopes.slice(1).map(area => (scope === "전체" || scope === area) && (
        <div className={styles.list} key={area}>
          {scope === "전체" && <h3>{area}</h3>}
          {benefits.filter(item => item.scope === area).map(item => (
            <BenefitCard key={item.id} item={item} extra={updates.find(row => row?.id === item.id)}/>
          ))}
        </div>
      ))}
      <small className={styles.date}>제도 안내 기준일 <time dateTime={benefitsCheckedOn}>{benefitsCheckedOn}</time></small>
      <Link className={styles.more} href="/welfare" prefetch={false}>복지 제도 더 보기<span aria-hidden="true">›</span></Link>
    </section>
  );
}
