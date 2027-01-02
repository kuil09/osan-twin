"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { AcademyFeed } from "@/lib/academies";
import { clayIcon } from "@/lib/clay-icons";
import { destinationHref } from "@/lib/format";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { canShareRow, sharedStreet } from "@/lib/share-eligibility";
import { SharePlace } from "./SharePlace";
import styles from "./academies.module.css";

type DirectoryFeed = AcademyFeed & { shareThrough?: string };

type Academy = AcademyFeed["items"][number];
const pageSize = 18;
const initial = { dong: "", category: "", kind: "", course: "", hasFees:false };
const byName = new Intl.Collator("ko", { numeric: true });
const won = new Intl.NumberFormat("ko-KR");

function choices(items: Academy[], field: "dong" | "category" | "course") {
  return [...new Set(items.map(item => item[field]).filter((v): v is string => Boolean(v)))].sort(byName.compare);
}

function AcademyRow({ item, asOf, through, focused = false }: { item: Academy; asOf: string; through?: string; focused?: boolean }) {
  const [expanded, setExpanded] = useState(focused);
  const shareAddress = expanded && canShareRow(through, item) && sharedStreet(item.address);
  const fees = item.fees?.filter(fee => fee.name && Number.isSafeInteger(fee.won) && fee.won > 0);
  const phone = item.phone?.replace(/[()\s-]/g, "");
  const subject = item.course || item.category;
  const preview = [item.dong, subject, !item.name.endsWith(item.kind) && item.kind].filter(Boolean).join(" · ");
  return (
    <details className={styles.row} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        <span className={styles.label}>
          <strong>{item.name}</strong>
          <small>{preview}</small>
        </span>
        {item.paused ? <span className={styles.paused}>휴원</span> :
          fees?.length ? <span className={styles.price}>교습비</span> : null}
      </summary>
      <div className={styles.body}>
        <p>{item.address}</p>
        <div className={styles.actions}>
        {item.lat && item.lon && <a data-directions="" aria-haspopup="dialog" data-address={item.address}
          data-precision={item.site==="complex" ? "단지 대표 위치" : "건물 위치"} href={destinationHref(item.name,item.lat,item.lon)}
          target="_blank" rel="noopener noreferrer">
          {item.site==="complex" ? "단지까지 길찾기" : "건물 길찾기"} ↗
        </a>}
        {phone && /^\d{8,11}$/.test(phone) && (
          <a href={"tel:" + phone} aria-label={item.name + " 전화 " + item.phone}>전화 {item.phone}</a>
        )}
        </div>
        {shareAddress && <SharePlace kind="academy" id={item.id} name={item.name} address={shareAddress}
          category={item.kind} asOf={asOf} facts={[
            ...(item.paused ? [{label:"상태",value:"휴원 등록"}] : []),
            {label:"분야",value:item.category},
            ...(item.course && item.course !== item.category ? [{label:"과정",value:item.course}] : []),
            ...(!item.paused && fees?.length ? [{label:"교습비",value:fees.length + "개 항목 공개"}] : []),
          ]}/>}
        {item.loaded && <small className={styles.sourceDay}>나이스 연계일 <time dateTime={item.loaded}>{item.loaded}</time></small>}
        {fees && fees.length > 0 && (
          <div className={styles.fees}>
            <strong>교육청 공개 교습비</strong>
            <dl>
              {fees.map((fee, i) => (
                <div key={i}><dt>{fee.name}</dt><dd>{won.format(fee.won)}원</dd></div>
              ))}
            </dl>
            <small>일부 과정만 공개될 수 있어요. 수강 기간과 현재 금액은 등록 전에 문의하세요.</small>
          </div>
        )}
      </div>
    </details>
  );
}

function Directory({ feed }: { feed: DirectoryFeed }) {
  const [filters, setFilters] = useState(initial);
  const [limit, setLimit] = useState(pageSize);
  const { dong, kind, category, course, hasFees } = filters;
  const { items, areas, fields } = useMemo(() => {
    const items = [...feed.items].sort((a, b) => byName.compare(a.name, b.name));
    return { items, areas: choices(items, "dong"), fields: choices(items, "category") };
  }, [feed.items]);
  const courses = category ? choices(items.filter(item => item.category === category), "course") : [];
  const scope = items.filter(item => (!dong || item.dong === dong) && (!kind || item.kind === kind) &&
    (!category || item.category === category) && (!course || item.course === course));
  const priced = scope.filter(item=>item.fees?.length);
  const matches = hasFees ? priced : scope;
  const remaining = matches.length - limit;

  function change(next: Partial<typeof filters>) {
    setFilters({ ...filters, ...next });
    setLimit(pageSize);
  }

  return (
    <>
      <div className={styles.filters} role="group" aria-label="학원·교습소 조건">
        <select aria-label="동네" value={dong} onChange={e => change({ dong: e.target.value })}>
          <option value="">동네 전체</option>
          {areas.map(area => <option key={area}>{area}</option>)}
        </select>
        <select aria-label="분야" value={category} onChange={e => change({ category: e.target.value, course: "" })}>
          <option value="">분야 전체</option>
          {fields.map(field => <option key={field}>{field}</option>)}
        </select>
        <select aria-label="기관 유형" value={kind} onChange={e => change({ kind: e.target.value })}>
          <option value="">유형 전체</option>
          <option>학원</option>
          <option>교습소</option>
        </select>
        {courses.length > 1 && (
          <select className={styles.course} aria-label="교습과정" value={course} onChange={e => change({ course: e.target.value })}>
            <option value="">{category} 과정 전체</option>
            {courses.map(name => <option key={name}>{name}</option>)}
          </select>
        )}
      </div>
      <div className={styles.meta}>
        <label className={styles.priceFilter}>
          <input type="checkbox" checked={hasFees} onChange={event=>change({hasFees:event.currentTarget.checked})}/>
          교습비 공개 {priced.length}곳만
        </label>
        <strong role="status">{matches.length}곳</strong>
        {(dong || category || kind || hasFees) && <button type="button" onClick={() => change(initial)}>초기화</button>}
      </div>
      <small className={styles.sourceDay}>
        나이스 · <time dateTime={feed.asOf}>{feed.asOf}</time> 조회{feed.stale && " · 마지막으로 저장한 목록"}
      </small>
      {matches.length === 0 ? (
        <p className={styles.message}>{items.length ? "조건에 맞는 곳이 없어요. 동네나 분야를 바꿔 보세요." : "공개된 학원·교습소가 없어요."}</p>
      ) : (
        <div key={JSON.stringify(filters)}>
          {matches.slice(0, limit).map(item => <AcademyRow item={item} key={item.id} asOf={feed.asOf} through={feed.shareThrough}/>)}
          {remaining > 0 && (
            <button type="button" className={styles.more} onClick={() => setLimit(limit + pageSize)}>
              {Math.min(pageSize, remaining)}곳 더 보기 <span>{limit} / {matches.length}곳</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function Academies({ sharedId }: { sharedId?: string } = {}) {
  const [dismissed, dismiss] = useState<string>();
  const [feed, setFeed] = useState<DirectoryFeed | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    return pollJson<DirectoryFeed>("/api/academies", 3600_000, result => {
      setFeed(result);
      setFailed(!result);
    }, 300_000, data => data.stale,
    data => Date.parse(data.asOf + "T00:00:00+09:00") + 86400_000, undefined, () => setFeed(null));
  }, [attempt]);

  const incoming = sharedId && sharedId !== dismissed;
  const item = incoming && feed?.items.find(row => row.id === sharedId && canShareRow(feed.shareThrough, row));

  return (
    <section className={styles.directory} aria-label="오산 학원·교습소">
      <h2><Image unoptimized src={clayIcon("class")} width={32} height={32} alt=""/>오산 학원·교습소</h2>
      {incoming && feed ? <>
        <button type="button" className={styles.more} onClick={() => dismiss(sharedId)}>학원·교습소 목록으로</button>
        {item ? <>
          <small className={styles.sourceDay}>
            나이스 · <time dateTime={feed.asOf}>{feed.asOf}</time> 조회{feed.stale && " · 마지막으로 저장한 목록"}
          </small>
          <AcademyRow key={item.id} item={item} asOf={feed.asOf} through={feed.shareThrough} focused/>
        </> : <p className={styles.message} role="status">공유받은 학원·교습소를 현재 명부에서 확인할 수 없어요.</p>}
      </> : feed ? <Directory feed={feed}/> : failed ? (
        <div className={styles.message}>
          <p role="status">교육청 목록을 불러오지 못했어요.</p>
          <button type="button" className={styles.more} onClick={() => {
            invalidateJson("/api/academies");
            setFailed(false);
            setAttempt(value => value + 1);
          }}>다시 시도</button>
        </div>
      ) : <p className={styles.message} role="status">학원·교습소를 불러오고 있어요.</p>}
    </section>
  );
}
