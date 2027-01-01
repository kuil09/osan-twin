"use client";

import { useEffect, useState } from "react";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import type { SchoolCalendarResult, SchoolEvent } from "@/lib/school-calendar";
import { plusDays, type MealSchool } from "@/lib/school-meals";
import { seoulDay } from "@/lib/service-day";
import styles from "./school-calendar.module.css";

function label(date: string, from = date) {
  const day = seoulDay(new Date(date));
  const year = from.slice(0, 4) === date.slice(0, 4) ? "" : date.slice(0, 4) + "년 ";
  return `${year}${day.month}월 ${day.dayOfMonth}일(${day.name})`;
}

function Days({ items, today, school }: { items: SchoolEvent[]; today: string; school: MealSchool }) {
  const days = new Map<string, SchoolEvent[]>();
  for (const event of items) {
    const entries = days.get(event.start) ?? [];
    entries.push(event);
    days.set(event.start, entries);
  }
  const tomorrow = plusDays(today, 1);
  return <ol className={styles.days}>
    {[...days].map(([date, entries]) => {
      const day = seoulDay(new Date(date));
      return <li key={date} className={styles.day}>
        <time className={styles.stamp} dateTime={date} aria-label={label(date, today)}
          aria-current={date === today ? "date" : undefined}>
          <span>{date === today ? "오늘" : date === tomorrow ? "내일" : day.month + "월"}</span>
          <b>{day.dayOfMonth}</b>
          <span>{day.name}요일</span>
        </time>
        <ul className={styles.events}>
          {entries.map((event, i) => {
            const audience = [
              event.course && !school.name.endsWith(event.course) ? event.course : "",
              event.shift === "야간" ? event.shift : "",
              event.grades.length ? event.grades.join("·") + "학년" : "",
            ].filter(Boolean).join(" · ");
            return <li key={i}>
              <strong>{event.title}</strong>
              {event.end !== date && <span className={styles.span}>
                <time dateTime={date}>{label(date)}</time> – <time dateTime={event.end}>{label(event.end, date)}</time>
              </span>}
              {audience && <span className={styles.audience}>{audience}</span>}
            </li>;
          })}
        </ul>
      </li>;
    })}
  </ol>;
}

function CalendarPanel({ school }: { school: MealSchool }) {
  const [data, setData] = useState<SchoolCalendarResult | null>();
  const [attempt, setAttempt] = useState(0);
  const path = "/api/school-calendar?school=" + encodeURIComponent(school.code);
  useEffect(() => {
    return pollJson<SchoolCalendarResult>(path, 5 * 60_000, setData, 30_000, undefined,
      value => Date.parse(plusDays(value.from, 1) + "T00:00:00+09:00"));
  }, [path, attempt]);

  return <section className={styles.calendar} aria-label={school.name + " 학사일정"} aria-busy={data === undefined}>
    {data === undefined ? <p role="status">학사일정을 불러오고 있어요.</p>
      : data === null ? <div className={styles.retry} role="status">
          <p>학사일정을 불러오지 못했어요.</p>
          <button type="button" onClick={() => { invalidateJson(path); setData(undefined); setAttempt(n => n + 1); }}>다시 시도</button>
        </div>
      : data.source === "school-link" ? <p>학사일정은 학교 홈페이지에서 확인해 주세요.</p>
      : <>
        <div className={styles.range}>
          <time dateTime={data.from}>{label(data.from)}</time>
          <span>–</span>
          <time dateTime={data.to}>{label(data.to, data.from)}</time>
        </div>
        {data.items.length
          ? <Days school={school} items={data.items} today={data.from}/>
          : <p role="status">이 기간에 표시할 학사일정이 없어요.</p>}
      </>}
  </section>;
}

export function SchoolCalendar({ school }: { school: MealSchool }) {
  return <CalendarPanel key={school.code} school={school}/>;
}
