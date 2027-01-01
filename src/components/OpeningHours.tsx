"use client";

import { useEffect, useState } from "react";
import { DAY_MS, checkedDay, seoulDay } from "@/lib/service-day";
import { activity, hourText, hoursBasis, openState, type HoursMap, type Activity } from "@/lib/live/hours";
import type { Site } from "@/lib/map/sites";
import { siteActivity, siteSchedule, nextClosure } from "@/lib/map/site-status";
import { isCityLibrary, libraryBreak, libraryClass, libraryDay, libraryNotes } from "@/lib/map/libraries";

export function useLocalClock() {
  const [now,setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow(new Date());
      timer = window.setTimeout(update, 60000 - Date.now() % 60000);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  return now;
}

type Place = { kind:string; checked_at?:string; tel?:string; name?:string; hours?:HoursMap; breaks?:HoursMap; hours_text?:string|null; activity?:Activity };
export function OpeningHours({site,place,initialDate,showClass=true}: {site?:Site;place?:Place;initialDate?:string;showClass?:boolean}) {
  const now = useLocalClock();
  const today = seoulDay(now);
  const [chosen, choose] = useState(()=>({ date:today.date, offset:initialDate===seoulDay(new Date(now.getTime()+DAY_MS)).date ? 1 : 0 }));
  const offset = chosen.date === today.date ? chosen.offset : 0;
  const kind = site?.model === "small_library" ? "library" : site?.model ?? place?.kind ?? "";
  const clinic = kind === "clinic" || kind === "vet";
  const name = site?.name ?? place?.name ?? "";
  const library = kind === "library" && isCityLibrary(name) ? name : "";
  const course = showClass && library && libraryClass(library, today.date);
  const verb = clinic ? "진료" : kind === "library" ? "이용" : "영업";
  const closed = clinic ? "휴진" : kind === "library" ? "휴관" : "휴무";
  const days = Array.from({length:10},(_,i) => {
    const date = new Date(now.getTime()+i*DAY_MS);
    const d = seoulDay(date);
    const plan = site && siteSchedule(site,date);
    const hours = plan ? plan.hours : library ? libraryDay(library,date) : place?.hours?.[d.day];
    const off = plan ? plan.closed : hours===null;
    return { ...d, at:date, hours, off, reason:off?(plan?.reason || closed):"",
      pause:hours && (library ? libraryBreak(library) : site?.breakHours ?? place?.breaks?.[d.day]) };
  });
  const day = days[offset];
  const live = site ? siteActivity(site,now)
    : library ? activity(openState({[today.day]:days[0].hours},now,{[today.day]:libraryBreak(library)}),kind) : place?.hours
    ? activity(openState(place.hours,now,place.breaks),kind) : place?.activity;
  const siteChecked = checkedDay(site?.checkedAt);
  const basis = siteChecked ? verb + "시간 확인일 " + siteChecked : place?.hours ? hoursBasis(place.checked_at) : "";
  const next = site && kind!=="vet" && nextClosure(site,now);
  const nextDay = next ? seoulDay(new Date(next.date+"T12:00:00+09:00")) : null;
  if (!days.some(d => d.hours || d.off) && !live?.text) {
    return place?.hours_text ? <p className="small">{place.hours_text}</p> : null;
  }
  return <section className="opening" aria-label={verb+"시간"}>
    {live?.text && offset===0 && <strong className="opening-state" data-tone={live.tone}>{live.text}</strong>}
    {next && nextDay && <span className="next-closure">다음 휴점{next.confirmed ? "" : " 예정"} · {nextDay.month}/{nextDay.dayOfMonth}({nextDay.name})</span>}
    <div className="opening-days" role="group" aria-label={verb+" 날짜 선택"}>
      {days.map((d,i) => <button type="button" key={d.date} aria-pressed={offset===i}
        className={d.off?"day-off":d.holiday?"holiday":""}
        aria-label={[d.month+"월",d.dayOfMonth+"일",d.name+"요일",d.holiday,d.reason].filter(Boolean).join(" ")}
        onClick={()=>choose({date:today.date,offset:i})}>
        <span>{i===0?"오늘":d.name}</span><b>{d.dayOfMonth}</b>
      </button>)}
    </div>
    <div aria-live="polite" className="opening-plan">
      <time dateTime={day.date}>{day.month}월 {day.dayOfMonth}일 ({day.name}){day.holiday && " · "+day.holiday}</time>
      {day.off ? <b>{day.reason}</b> : day.hours ? <b>{site?.hoursCaution && "참고 시간 "}{hourText(day.hours)}</b> : null}
      {!day.hours && !day.off && (place?.tel || site?.phone) && <small>이날 {verb}시간은 방문 전에 전화로 문의해 주세요.</small>}
      {day.pause && <small>휴게 {hourText(day.pause)}</small>}
    </div>
    {basis && <small>{basis}</small>}
    {site?.hoursCaution && <small>{site.hoursCaution}</small>}
    {kind === "market" && <small>점포마다 영업시간과 쉬는 날이 달라요.</small>}
    {clinic && day.hours && <small>접수는 진료 종료 전에 마감될 수 있어요.</small>}
    {library && <div className="library-notes">
      {day.hours && !libraryBreak(library) && <small>{library.includes("햇살마루") ? "어린이자료실" : "자료실"} 기준</small>}
      {libraryNotes(library,day.at).map(line => <div key={line}><small>{line}</small></div>)}
    </div>}
    {course && <details>
      <summary>겨울독서문화교실 · {course.start} 접수 시작</summary>
      <p>{course.program}</p>
      <p>오산시 교육포털 오늘e에서 선착순으로 접수해요. 반별 학년과 남은 자리는 아래 강좌 공지와 신청 페이지에서 확인하세요.</p>
    </details>}
  </section>;
}
