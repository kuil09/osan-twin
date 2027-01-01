"use client";

import { useState } from "react";
import { rentalId } from "@/lib/share-eligibility";
import { SharePlace } from "./SharePlace";
import { rentalCheckedAt, rentalsFor, type RentalPlace } from "@/lib/osan-rentals";
import { seoulDay } from "@/lib/service-day";
import styles from "./osan-rentals.module.css";

const sections = [
  { kind: "tool", title: "무료 공구 대여" },
  { kind: "room", title: "도서관 공간 대관" },
  { kind: "device", title: "무료 건강 측정기 이용" },
] as const;

function Place({ place, today, single, focused }: { place: RentalPlace; today: string; single: boolean; focused: boolean }) {
  const [expanded, setExpanded] = useState(focused);
  const { notice, name, kind } = place;
  const count = place.desks.reduce((n, desk) => n + desk.items.length, 0);
  const room = kind === "room";
  return (
    <details className={styles.place} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        <span>
          <strong>{single ? sections.find(s => s.kind === kind)?.title : name}</strong>
          <small>{place.preview}</small>
        </span>
        <b>{count}{room ? "실" : "종"}</b>
      </summary>
      <div className={styles.body}>
        <p className={styles.address}>{single && name + " · "}{place.address}</p>
        {expanded && <SharePlace kind="rental" id={rentalId(place)} name={name} address={place.address}/>}
        {notice && notice.from <= today && today <= notice.through && (
          <aside className={styles.notice}>
            {notice.text}{" "}
            <a href={notice.url} target="_blank" rel="noopener noreferrer">
              공사 안내<span aria-hidden="true"> ↗</span>
            </a>
          </aside>
        )}
        {room && <p>공간을 선택하면 오산시 교육포털로 이동해요. 로그인 후 신청하고 도서관의 승인 안내를 기다려 주세요.</p>}
        {place.desks.map(desk => (
          <div className={styles.desk} key={desk.phone}>
            <p>{desk.instructions}</p>
            <a className={styles.call} href={"tel:" + desk.phone.replaceAll("-", "")}>
              {desk.phoneLabel ?? (room ? "대관 문의" : "예약 문의")} <strong>{desk.phone}</strong>
            </a>
            <ul className={room ? styles.rooms : styles.tools}>
              {desk.items.map(({ name: item, url, detail }) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${name} ${item}${detail ? ", " + detail : ""} · ${room ? "교육포털 신청" : "공유누리 상세"} (새 창)`}
                  >
                    <span>{item}{detail && <small>{detail}</small>}</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

export function OsanRentals({ placeName, kind, focusedId }: { placeName?: string; kind?: RentalPlace["kind"]; focusedId?: string }) {
  const places = rentalsFor(placeName).filter(site =>
    (!kind || kind === site.kind) && (!focusedId || rentalId(site) === focusedId));
  if (!places.length) return null;
  const single = placeName !== undefined;
  const today = seoulDay(new Date()).date;
  const sources = [places.some(p => p.kind !== "room") && "공유누리", places.some(p => p.kind === "room") && "오산시 교육포털"];
  return (
    <section className={styles.rentals} aria-label="공공시설·물품 대여">
      {sections.map(({ kind, title }) => {
        const sites = places.filter(p => p.kind === kind);
        return sites.length > 0 && (
          <div key={kind}>
            {!single && <h3>{title}</h3>}
            {sites.map(place => <Place key={place.name} place={place} today={today} single={single} focused={!!focusedId} />)}
          </div>
        );
      })}
      <small className={styles.date}>
        {sources.filter(Boolean).join(" · ")} <time dateTime={rentalCheckedAt}>{rentalCheckedAt}</time> 기준
      </small>
    </section>
  );
}
