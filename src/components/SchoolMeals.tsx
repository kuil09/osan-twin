"use client";

import { useEffect, useState } from "react";
import { pollJson } from "@/lib/live/client-cache";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { plusDays, schoolsAt, type MealSchool, type MealResult } from "@/lib/school-meals";
import styles from "./school-meals.module.css";

const source = "https://open.neis.go.kr/portal/data/service/selectServicePage.do?infId=OPEN17320190722180924242823&infSeq=2";
const allergens = [
  "난류", "우유", "메밀", "땅콩", "대두", "밀", "고등어", "게", "새우", "돼지고기",
  "복숭아", "토마토", "아황산류", "호두", "닭고기", "쇠고기", "오징어", "조개류(굴·전복·홍합 포함)", "잣",
];

function label(date: string) {
  const day = seoulDay(new Date(date));
  return `${day.month}월 ${day.dayOfMonth}일(${day.name})`;
}

function Menu({ school, date, today, chooseDate }: {
  school: MealSchool; date: string; today: string; chooseDate: (date: string) => void;
}) {
  const [data, setData] = useState<MealResult | null>();
  const [next, setNext] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => pollJson<MealResult>(
    `/api/school-meals?school=${school.code}&date=${date}`,
    15 * 60_000, result => setData(result?.date === date ? result : null), 60_000,
  ), [school.code, date, attempt]);

  if (data?.source === "school-link") {
    return <a className={styles.link} href={school.url + "&schDt=" + encodeURIComponent(date)}
      target="_blank" rel="noopener noreferrer" aria-label={school.name+" 주간 급식 식단"}>학교 급식 · 주간 식단 ↗</a>;
  }
  const when = today === date ? "오늘" : plusDays(today, 1) === date ? "내일" : "선택일";
  const following = data?.next[0]?.date;
  const useNext = !!following && (next || !data?.today.length);
  const shown = (useNext ? data?.next : data?.today) ?? [];
  const official = school.url + "&schDt=" + encodeURIComponent(shown[0]?.date ?? date);

  return <div aria-live="polite" aria-busy={data === undefined}>
    <div className={styles.heading}>
      <strong>학교 급식</strong>
      <a href={official} target="_blank" rel="noopener noreferrer">학교 주간 식단 ↗</a>
    </div>
    {data === undefined ? <p>식단을 불러오고 있어요.</p> : data === null
      ? <p>학교 식단을 불러오지 못했어요. <button type="button" onClick={() => {
        setData(undefined);
        setAttempt(n => n + 1);
      }}>다시 시도</button></p>
      : <>
        <label className={styles.picker}>급식 날짜
          <input type="date" value={date} min={today} max={plusDays(today, 13)}
            onChange={event => {
              const input = event.currentTarget;
              if (input.value && input.validity.valid) chooseDate(input.value);
            }}/>
        </label>
        {data.today.length > 0 && following
          ? <div className={styles.choices} role="group" aria-label="급식 날짜">
            <button type="button" aria-pressed={!useNext} onClick={() => setNext(false)}>{when} · {label(date)}</button>
            <button type="button" aria-pressed={useNext} onClick={() => setNext(true)}>다음 · {label(following)}</button>
          </div>
          : <>
            {!data.today.length && <p>{following
              ? `${label(date)} 식단은 나이스에 등록되지 않았어요.`
              : `${label(date)}부터 ${label(data.through)}까지 나이스에 등록된 식단이 없어요.`}</p>}
            {shown.length > 0 && <div className={styles.date}>{useNext ? "다음 급식" : when} · {label(shown[0].date)}</div>}
          </>}
        {shown.map((item, i) => <div className={styles.meal} key={item.kind + i}>
          <b>{item.kind}</b>
          <ul>{item.dishes.map((dish, j) => <li key={j}>{dish}</li>)}</ul>
        </div>)}
        {shown.length > 0 && <details className={styles.notes}>
          <summary>알레르기 번호 안내</summary>
          <ol>{allergens.map((name, i) => <li key={name}>{i + 1}. {name}</li>)}</ol>
          <p>학교가 표기한 번호를 그대로 보여드려요. 번호가 없어도 해당 재료가 들어갈 수 있으니 알레르기가 있다면 학교에 문의해 주세요.</p>
          <a href={source} target="_blank" rel="noopener noreferrer">교육부 나이스 급식식단정보 ↗</a>
        </details>}
      </>}
  </div>;
}

export function SchoolMeals({ name, date }: { name: string; date?: string }) {
  const options = schoolsAt(name);
  const [code, choose] = useState("");
  const [today, setToday] = useState(() => seoulDay(new Date()).date);
  useEffect(() => {
    const refresh = () => setToday(seoulDay(new Date()).date);
    const midnight = Date.parse(today + "T00:00:00+09:00") + DAY_MS;
    const timer = window.setTimeout(refresh, Math.max(1, midnight - Date.now() + 1));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today]);

  const [selected, chooseDate] = useState("");
  const active = selected >= today && selected <= plusDays(today, 13) ? selected : date ?? today;
  const school = options.find(item => item.code === code) ?? options[0];
  if (!school) return null;
  return <section className={styles.panel} aria-label={school.name + " 급식"}>
    {options.length > 1 && <div className={styles.choices} role="group" aria-label="급식 학교">
      {options.map(item => <button key={item.code} type="button" aria-pressed={school === item}
        onClick={() => choose(item.code)}>{item.name}</button>)}
    </div>}
    <Menu key={school.code + active} school={school} date={active} today={today} chooseDate={chooseDate}/>
  </section>;
}
