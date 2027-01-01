"use client";

import { useEffect, useState } from "react";
import directory from "@/lib/school-directory.json";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { useLocalClock } from "@/lib/use-local-clock";
import { seoulDay } from "@/lib/service-day";
import { plusDays, type MealSchool } from "@/lib/school-meals";
import {
  schoolDayPlan, schoolWeek, schoolYear, type SchoolClass, type SchoolClassResult, type SchoolTimetable,
} from "@/lib/school-classes";
import styles from "./school-classes.module.css";

function programId(row: SchoolClass) {
  return JSON.stringify([row.year, row.course, row.track, row.major]);
}

function classId(row: SchoolClass) {
  return JSON.stringify([programId(row), row.grade, row.className, row.room]);
}

function programLabel(row: SchoolClass, showYear: boolean) {
  return [showYear && `${row.year}학년도`, row.course, row.track, row.major].filter(Boolean).join(" · ");
}

function gradeLabel(row: SchoolClass) {
  return row.grade === "0" ? row.course || "학년 구분 없음" : row.grade + "학년";
}

function roomLabel({ className, room }: SchoolClass) {
  const group = className && (/^\d+$/.test(className) ? className + "반" : className);
  return [group, room && room !== className && "교실 " + room].filter(Boolean).join(" · ") || "반 구분 없음";
}

// Metadata and weekly teaching groups are independent. Do not copy a
// classroom's timetable onto an identically numbered homeroom.
function ClassInfo({ data }: { data: SchoolClassResult }) {
  const groups = new Map<string, { label: string; rooms: Set<string> }>();
  const showYear = schoolYear(data.from) !== schoolYear(data.to);
  for (const row of data.classes ?? []) {
    const key = JSON.stringify([programId(row), row.grade]);
    const program = programLabel(row, showYear);
    const label = [program, gradeLabel(row)].filter((s, i, a) => s && a.indexOf(s) === i).join(" · ");
    if (!groups.has(key)) groups.set(key, { label, rooms: new Set() });
    groups.get(key)!.rooms.add(roomLabel(row));
  }
  if (!groups.size && !data.majors?.length) return null;
  return <details className={styles.info}>
    <summary>{groups.size ? data.majors?.length ? "학급과 학과" : "학급 현황" : "개설 학과"}</summary>
    {!!data.majors?.length && <p>{data.majors.join(" · ")}</p>}
    {[...groups].map(([id, group]) => <p key={id}>
      <b>{group.label}</b>{[...group.rooms].join(", ")}
    </p>)}
  </details>;
}

function Picker({ name, options, index, change }: {
  name: string; options: string[]; index: number; change: (i: number) => void;
}) {
  return <div className={styles.picker}>
    <span>{name}</span>
    {options.length === 1 ? <b>{options[0]}</b> :
      <div className={styles.control}>
        {/* Let long names wrap while keeping the native keyboard and touch picker. */}
        <span aria-hidden="true">{options[index]}</span>
        <select aria-label={name} autoComplete="off" value={index}
          onChange={event => change(Number(event.currentTarget.value))}>
          {options.map((text, i) => <option key={i} value={i}>{text}</option>)}
        </select>
      </div>}
  </div>;
}

function DayLessons({ table, from, today }: { table: SchoolTimetable; from: string; today: string }) {
  const [selected, choose] = useState("");
  const days = Array.from({ length: 7 }, (_, i) => plusDays(from, i));
  const published = new Set(table.periods.filter(p => p.subject).map(p => p.date));
  if (!published.size) return <p role="status">{table.periods.length
    ? "이 학급은 교시만 등록되어 있고 과목명은 아직 없어요."
    : "이 주에는 선택한 학급의 시간표가 등록되지 않았어요."}</p>;

  const date = selected || days.find(d => d >= today && published.has(d)) || days.filter(d => published.has(d)).at(-1)!;
  const day = seoulDay(new Date(date));
  const relative = date === today ? "오늘" : date < today ? "지난 날짜"
    : date === plusDays(today, 1) ? "내일" : "예정";
  const { events, lessons: periods } = schoolDayPlan(table.periods, date);
  const subjectsAvailable = [...periods.values()].some(subjects => subjects.some(Boolean));
  return <>
    <div role="group" aria-label="수업 날짜" className={styles.days}>
      {days.map(d => {
        const { month, dayOfMonth, name } = seoulDay(new Date(d));
        const when = d === today ? "오늘 " : d < today ? "지난 " : "";
        return <button key={d} type="button" aria-pressed={date === d} aria-current={d === today ? "date" : undefined}
          aria-label={`${when}${month}월 ${dayOfMonth}일 ${name}요일${published.has(d) ? ", 시간표 있음" : ""}`}
          data-available={published.has(d)} onClick={() => choose(d)}>
          <span>{name}</span>{dayOfMonth}
        </button>;
      })}
    </div>
    <div aria-live="polite">
      <div className={styles.heading}>
        <time dateTime={date}>{day.month}월 {day.dayOfMonth}일 ({day.name})</time>
        <span data-past={date < today}>{relative}</span>
      </div>
      {!!events.length && <p className={styles.dayEvent}>학사일정 · {events.join(" · ")}</p>}
      {!subjectsAvailable && !events.length && <p>{periods.size
        ? "교시만 등록되어 있고 과목명이 없어요." : "이 날짜에 등록된 시간표가 없어요."}</p>}
      {subjectsAvailable && <dl className={styles.lessons}>
          {[...periods].map(([period, subjects]) => <div key={period}>
            <dt>{period}교시</dt>
            <dd>{subjects.map((subject, i) => subject
              ? <span key={i}>{subject}</span>
              : <span key={i} className={styles.blank}>과목 미기재</span>)}</dd>
          </div>)}
        </dl>}
    </div>
  </>;
}

function preferred(rows: SchoolTimetable[]) {
  return rows.find(row => row.periods.some(p => p.subject)) ?? rows[0];
}

function Timetables({ rows, today, from, selected, pick }: {
  rows: SchoolTimetable[]; today: string; from: string;
  selected?: SchoolClass; pick: (table: SchoolClass) => void;
}) {
  // Retain the explicit choice across weeks. If it is missing, never
  // substitute another class or carry forward last week's subjects.
  const previous = selected && !rows.some(row => classId(row) === classId(selected))
    ? { ...selected, periods: [] } : null;
  const tables = previous ? [previous, ...rows] : rows;
  const active = (selected && tables.find(t => classId(t) === classId(selected))) || preferred(tables);
  const programs = [...new Map(tables.map(t => [programId(t), t])).values()];
  const current = tables.filter(t => programId(t) === programId(active));
  const grades = [...new Map(current.map(t => [t.grade, t])).values()];
  const rooms = current.filter(t => t.grade === active.grade);
  const showYear = programs.some(p => p.year !== active.year);
  const course = programLabel(active, showYear);

  return <>
    {programs.length > 1
      ? <Picker name="과정·학과" options={programs.map(p => programLabel(p, showYear) || "과정 구분 없음")}
        index={programs.findIndex(p => programId(p) === programId(active))}
        change={i => pick(preferred(tables.filter(t => programId(t) === programId(programs[i]))))}/>
      : course && course !== gradeLabel(active) && <p>{course}</p>}
    <div className={styles.fields} data-long={rooms.some(room => roomLabel(room).length > 5)}>
      <Picker name="학년" options={grades.map(gradeLabel)}
        index={grades.findIndex(t => t.grade === active.grade)}
        change={i => pick(preferred(current.filter(t => t.grade === grades[i].grade)))}/>
      <Picker name="학급" options={rooms.map(roomLabel)} index={rooms.indexOf(active)}
        change={i => pick(rooms[i])}/>
    </div>
    <DayLessons today={today} table={active} from={from}/>
  </>;
}

type Week = 0 | 1;
type View = { school: MealSchool; today: string };

function Schedule({ school, today, week, selected, pick }: View & {
  week: Week; selected?: SchoolClass; pick: (table: SchoolClass) => void;
}) {
  const { from, to } = schoolWeek(today, week);
  const [data, setData] = useState<SchoolClassResult | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const url = `/api/school-classes?school=${school.code}&week=${week}`;
    if (attempt) invalidateJson(url);
    const wrongWeek = (value: SchoolClassResult) => value.from !== from || value.to !== to;
    return pollJson<SchoolClassResult>(url, 5 * 60_000, result => {
      // At Monday midnight the same URL now denotes a different week.
      if (result && wrongWeek(result) && !attempt) {
        retry(1);
        return;
      }
      setData(result && !wrongWeek(result) ? result : null);
    }, 30_000, result => wrongWeek(result) || (result.source === "neis" &&
        (!result.timetables || !result.classes || (school.name.endsWith("고등학교") && !result.majors))),
      () => Date.parse(plusDays(to, 1)+"T00:00:00+09:00"));
  }, [school.code, school.name, week, from, to, attempt]);

  if (data === undefined) return <p role="status">시간표를 불러오고 있어요.</p>;
  if (data?.source === "school-link") return <p role="status">학교 홈페이지에서 시간표를 확인해 주세요.</p>;
  const unavailable = !data?.timetables ? "시간표를 불러오지 못했어요."
    : !data.classes ? "학급 현황을 불러오지 못했어요."
      : school.name.endsWith("고등학교") && !data.majors ? "학과 목록을 불러오지 못했어요." : "";
  return <>
    {data?.timetables && (!data.timetables.length
      ? <p role="status">{week ? "다음 주" : "이번 주"} 시간표가 아직 등록되지 않았어요.</p>
      : !data.timetables.some(t => t.periods.some(p => p.subject))
        ? <p role="status">{week ? "다음 주" : "이번 주"}는 모든 학급에 교시만 등록되어 있고 과목명이 없어요.</p>
      : <Timetables rows={data.timetables} today={today} from={from} selected={selected} pick={pick}/>)}
    {unavailable && <div className={styles.retry} role="status">{unavailable}
      <button type="button" onClick={() => { setData(undefined); retry(n => n + 1); }}>다시 시도</button>
    </div>}
    {data && <ClassInfo data={data}/>}
  </>;
}

function RoomInfo({ code, from }: { code: string; from: string }) {
  const rows = directory.schools.find(s=>s.code===code)?.rooms;
  const [sem, choose] = useState(0);
  if (!rows?.length || (schoolYear(from) !== directory.year &&
      schoolYear(plusDays(from,6)) !== directory.year)) return null;
  const semesters = [...new Set(rows.map(row=>row.sem))];
  const selected = semesters.includes(sem) ? sem : semesters[semesters.length-1];
  return <details className={styles.info}>
    <summary>{directory.year}학년도 시간표 강의실</summary>
    <p>학교에서 시간표에 쓰는 강의실 이름이에요. 학급 번호와 다를 수 있어요.</p>
    <div className={styles.weeks} role="group" aria-label="강의실 학기">
      {semesters.map(value=><button key={value} type="button" aria-pressed={selected===value}
        onClick={()=>choose(value)}>{value}학기</button>)}
    </div>
    {rows.filter(row=>row.sem===selected).map((row,index)=><p key={index}>
      <b>{[row.course, row.grade!=="0" && row.grade+"학년",
        row.major && row.major!=="일반학과" && row.major].filter(Boolean).join(" · ")}</b>
      {row.rooms.join(", ")}
    </p>)}
  </details>;
}

function ClassView({ school, today }: View) {
  const [week, choose] = useState<Week>(0);
  const [selected, pick] = useState<SchoolClass>();
  const { from } = schoolWeek(today, week);
  return <section className={styles.panel} aria-label={school.name + " 시간표"}>
    <div className={styles.weeks} role="group" aria-label="시간표 주간 선택">
      {([0, 1] as const).map(i => {
        const range = schoolWeek(today, i);
        const start = seoulDay(new Date(range.from));
        const end = seoulDay(new Date(range.to));
        return <button key={i} type="button" aria-pressed={i === week} onClick={() => choose(i)}>
          {i ? "다음 주" : "이번 주"}
          <span>{start.month}.{start.dayOfMonth} – {end.month}.{end.dayOfMonth}</span>
        </button>;
      })}
    </div>
    <Schedule key={from} school={school} today={today} week={week} selected={selected} pick={pick} />
    <RoomInfo code={school.code} from={from}/>
  </section>;
}

export function SchoolClasses({ school }: { school: MealSchool }) {
  const today = seoulDay(useLocalClock()).date;
  return <ClassView key={school.code + schoolWeek(today, 0).from} school={school} today={today}/>;
}
