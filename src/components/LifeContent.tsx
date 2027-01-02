import { useState } from "react";
import { centerOffice, centerRows, centerVisit, coursePortal, timetables, type Timetable } from "@/lib/center-visit";
import { addSchedule } from "@/lib/schedule-file";
import { exhibitionToday, periodVisit, isCourse, applicationTiming, currentApplication, eventSessions, milestoneLabel, milestoneTime, isApplication, referenceLabel, type DatedNotice, type ApplicationDates } from "@/lib/life-timing";
import { safeHttpUrl, destinationHref } from "@/lib/format";
import { checkedDay, seoulDay } from "@/lib/service-day";
import { paragraphs } from "@/lib/place-format";
type Content = ApplicationDates & DatedNotice & {
  id: string;
  title: string;
  summary: string;
  category?: string;
  kind?: string;
  how_to_apply?: string;
  payments?: import("@/lib/local-data").LifeRecord["payments"];
  extra_label?: string;
  extra_url?: string | null;
  checked_at?: string;
  reference_date?: string;
  source?: string;
  place?: string;
  lat?: number | null;
  lon?: number | null;
  audience?: string;
  benefit?: string;
  contact?: string;
  highlights?:{day:string;label:string}[];
  published_at?:string;
  start?: string | null;
  end?: string | null;
  url?: string | null;
};

function shortDay(date: string) {
  return Number(date.slice(5, 7)) + "월 " + Number(date.slice(8, 10)) + "일";
}


function LessonDates({days,session}:{days:string[];session?:number}) {
  const months=new Map<string,string[]>();
  for (const day of days) {
    const month=day.slice(0,7);
    if (!months.has(month)) months.set(month,[]);
    months.get(month)!.push(day);
  }
  return <details className="course-dates">
    <summary>{session ? "강의계획 "+session+"회차 · 전체 일정" : "회차별 수업 계획 · "+days.length+"회"}</summary>
    <div>
      {Array.from(months,([month,dates])=><div key={month}>
        <b>{Number(month.slice(-2))}월</b>
        <span>{dates.map(day=><time key={day} dateTime={day} aria-current={session && days[session-1]===day ? "date" : undefined}>
          {Number(day.slice(-2))}일
        </time>)}</span>
      </div>)}
    </div>
  </details>;
}

function CenterCourses({ table, item, visit }:{table:Timetable;item:Content;visit?:string}) {
  const day=centerVisit(item,visit);
  const office=centerOffice(item);
  const [choice,setChoice]=useState(day ? "선택일" : "전체");
  const rows=centerRows(table,choice,day);
  const selected=choice==="선택일" && day;
  const contact=table.courseContact;
  const showContact=contact && rows.some(row=>row.code && contact.codes.includes(row.code));
  const offsite=table.rows.some(row=>row.venue);
  const first=table.samples && table.rows.every(row=>row.first) ? table.rows.map(row=>row.first!).sort()[0] : null;
  const status=selected
    ? !selected.inTerm ? "운영 기간에 포함되지 않는 날이에요."
      : first && selected.date<first ? "대표 강좌는 "+shortDay(first)+"부터 시작해요."
      : rows.length ? (table.samples ? "대표 강좌 중 " : "")+selected.weekday+"요일 시간표 · "+rows.length+"개 반"
      : centerRows(table,selected.weekday).length ? "수록한 강좌 중 이날 예정된 수업이 없어요."
      : (table.samples ? "대표 강좌 중 " : "공고 시간표에 ")+selected.weekday+"요일 수업이 없어요."
    : (table.samples ? "대표 강좌 · " : "")+(choice==="전체" ? "전체" : choice+"요일")+" "+rows.length+"개 반";
  const filters=!table.samples || table.rows.length>3;
  const allFees=table.rows.every(r=>r.price===table.rows[0].price) && table.rows[0].price;
  return <section className="center-timetable" aria-label="강좌 시간표" style={{overflowWrap:"anywhere"}}>
    <div className="course-head">
      <h3>{table.samples ? "대표 강좌" : "공고 기준 시간표"}</h3>
      {allFees && <span>한 반 {allFees/10000}만 원</span>}
    </div>
    {office && <div className="small">
      <small>주관 센터 · {office.name}<br/>{office.address}</small>
      <div><a target="_blank" rel="noreferrer" aria-label={office.name+" 길찾기"}
        data-directions="" aria-haspopup="dialog" data-address={office.address} href={destinationHref(office.name,office.lat,office.lon)}>센터 길찾기 ↗</a></div>
    </div>}
    {offsite && <p className="small muted">하모니카와 노래교실은 외부 교육장에서 열려요. 각 반의 길찾기를 확인하세요.</p>}
    {day && <button type="button" aria-pressed={!!selected} onClick={()=>setChoice("선택일")}
      style={{width:"100%"}}>{day.label} 기준</button>}
    {(filters || day) && <>
      <div role="group" aria-label="수업 요일" style={!filters ? {gridTemplateColumns:"1fr"} : undefined}>
        {(!filters ? ["전체"] : ["전체","월","화","수","목","금"]).map(filter=>
          <button type="button" key={filter} aria-pressed={choice===filter} onClick={()=>setChoice(filter)}>{filter}</button>)}
      </div>
      <div role="status" className="small muted">{status}
        {selected && selected.inTerm && selected.holiday && <strong> · {selected.holiday} · 공휴일 수업 여부는 센터에 확인하세요.</strong>}
        {selected && selected.inTerm && !selected.holiday && rows.some(row=>!row.lessons) && <small> · 회차가 표시되지 않은 반은 요일표 기준이에요.</small>}
      </div>
    </>}
    {showContact && <a href={"tel:"+contact.phone} className="course-phone">{contact.label} {contact.phone}</a>}
    {!!rows.length && <ul>
      {rows.map(row=><li key={row.name}>
        <div className="course-head"><b>{row.name}</b>{!allFees && row.price && <span>{row.price/10000}만 원</span>}</div>
        {row.slots.map(slot=><span key={slot} className="course-time">{slot}</span>)}
        <small>{[row.room || "강의실은 센터에 문의하세요.",row.first && row.last && shortDay(row.first)+" – "+shortDay(row.last)].filter(Boolean).join(" · ")}</small>
        {row.venue && <>
          <small>{row.venue.address}</small>
          <a target="_blank" rel="noreferrer" aria-label={row.name+" · "+row.room+" 길찾기"}
            data-directions="" aria-haspopup="dialog" data-address={row.venue.address} href={destinationHref(row.room,row.venue.lat,row.venue.lon)}>{row.room} 길찾기 ↗</a>
        </>}
        {row.tip && <small>{row.tip}</small>}
        {row.lessons && <LessonDates days={row.lessons} session={row.session}/>}
        {row.code && <a target="_blank" rel="noreferrer" aria-label={row.name+" 교육포털 시간표"}
          href={coursePortal(row.code)}>교육포털 시간표 ↗</a>}
      </li>)}
    </ul>}
    {!selected && <p className="small muted">공휴일 휴강이나 보강 일정은 센터에 문의하세요.</p>}
  </section>;
}

export function LifeContent({ item:source, visit }: { item: Content; visit?:string }) {
  const now=new Date();
  const checked=checkedDay(source.checked_at);
  const basis=checkedDay(source.reference_date);
  const published=source.kind==="event" && (source.start || source.end || source.deadline || source.highlights?.length)
    ? checkedDay(source.published_at) : "";
  const availability=periodVisit(source,visit);
  const gallery=source.id==="art-5926" && exhibitionToday(source,now,visit);
  const item=currentApplication(source,now);
  const sessions=eventSessions(item);
  const upcomingSessions=sessions.filter(slot=>slot.start>now.getTime());
  const school = item.category?.includes("학사일정");
  const show = item.category?.includes("공연");
  const program = item.kind === "program";
  const today = seoulDay(now).date;
  const deadline = item.deadline;
  const { expired, time, upcoming, opening } = applicationTiming(item,now);
  const instant=milestoneTime(item);
  const date = (instant==null || instant>now.getTime()) && !item.sessions?.length && (school || show || item.event_label) && (item.end || item.start || "") >= today ? item.start : null;
  const url = safeHttpUrl(item.url);
  const extra = safeHttpUrl(item.extra_url);
  const accepting = isApplication(item,now);
  const table=item.community_term ? timetables[item.id] : undefined;
  const label = item.category==="전시" ? "전시 안내" : table ? "전체 강좌 공고" : school ? (url?.includes("selectNttInfo.do") ? item.source?.includes("계획안") ? "학교 학사일정안" : "학교 가정통신문" : "학교 홈페이지") : show ? expired || (sessions.length>0 && !upcomingSessions.length) ? "공연 안내" : "예매 안내"
    : program ? "지원 사업 안내" : item.kind === "road" || item.kind === "change" ? referenceLabel(url)
    : item.waiting && accepting ? "대기 신청 안내"
    : upcoming && accepting ? "모집 공고"
    : item.kind === "business" ? "공고 읽기" : item.id === "ev-008" ? "설문 참여 안내"
    : accepting ? "신청 안내" : "공지 읽기";
  const lines=paragraphs(item.summary).filter(line=>!item.published_at || line!==item.source+" · "+item.published_at.replaceAll("-",".")+" 게시");
  if (item.enrollment && item.start && today<item.start) lines.push(...paragraphs(item.enrollment));
  if (show && item.start!==item.end && sessions.length) {
    const days=Array.from(new Set(sessions.map(slot=>slot.day)));
    lines.unshift(...days.map(day=>shortDay(day)+" 공연은 "+sessions.filter(slot=>slot.day===day)
      .map(slot=>slot.time).join(", ")+"에 시작해요."));
  }
  const inquiry=isCourse(item) && accepting && !upcoming && !deadline;
  const centerPhone=table && item.contact?.match(/0\d{1,3}-\d{3,4}-\d{4}/)?.[0];
  const contact=item.contact && <p className="life-contact"><strong>{inquiry ? "강좌 문의" : "문의"}</strong>
    {item.contact.replace(/^(?:전시 )?문의\s+/,"").replace(/(\d{4}), /g,"$1\n").split(/(0\d{1,3}-\d{3,4}-\d{4}|\d{4}-\d{4})/).map((part, i) =>
      i % 2 ? <a key={i} href={"tel:" + part} aria-label={part + " 전화 문의"}>{part}</a> : part)}
  </p>;
  const structured = program && (item.audience || item.benefit || item.how_to_apply);
  return (
    <div className="life-content">
      {availability && <strong className="exhibit-today" data-closed={availability.closed}>
        {availability.when} · {availability.text}
      </strong>}
      {gallery && <strong className="exhibit-today" data-closed={/휴관|종료/.test(gallery)}>{gallery}</strong>}
      {table && <>
        <div className="center-actions">
          {centerPhone && <a href={"tel:"+centerPhone}>{table.courseContact ? "모집공고 문의" : "문의"} {centerPhone}</a>}
          {url && <a href={url} target="_blank" rel="noreferrer">{label} ↗</a>}
        </div>
        <CenterCourses key={item.id+":"+visit} table={table} item={item} visit={visit}/>
        <h3>수강 안내</h3>
      </>}
      {inquiry && contact}
      {!structured && lines.map((line,i) => <p key={i}>{line}</p>)}
      {item.audience && <p><strong>{show ? "관람 연령" : program ? "지원 대상" : "참여 대상"}</strong>{item.audience}</p>}
      {item.payments?.length ? <dl className="support-payments" aria-label="자녀 순서별 지원액">
        {item.payments.map(({ child, annual, years }) => (
          <div key={child}>
            <dt>{child}</dt>
            <dd>{annual * years}만 원{years > 1 && <small>매년 {annual}만 원씩 {years}년</small>}</dd>
          </div>
        ))}
      </dl> : item.benefit && <p><strong>{program ? "지원 내용" : "비용과 혜택"}</strong>{item.benefit}</p>}
      {item.how_to_apply && <p><strong>이용 방법</strong>{item.how_to_apply}</p>}
      {!inquiry && !centerPhone && contact}
      {item.apply_from && accepting && upcoming && (
        <button type="button" onClick={() => addSchedule(item, item.apply_from!, "opening")}>
          {shortDay(item.apply_from)}{opening && " " + opening} {item.waiting ? "대기 시작 저장" : "신청 시작 저장"}
        </button>
      )}
      {deadline && !expired && (
        <button type="button" onClick={() => addSchedule(item, deadline, "deadline")}>
          {shortDay(deadline)}{time && " " + time} {show ? "예매 마감 저장" : item.waiting ? "대기 마감 저장" : "마감일 저장"}
        </button>
      )}
      {upcomingSessions.length>1 && <strong>{show ? "관람할 회차를 달력에 저장하세요" : "필요한 시간을 달력에 저장하세요"}</strong>}
      {upcomingSessions.map(slot=>
        <button className="session-save" key={slot.start} type="button" onClick={()=>addSchedule(item,slot.day,"schedule",slot)}>
          {shortDay(slot.day)} {slot.time} {slot.label ? slot.label+" 저장" : show ? "공연 일정 저장" : "일정 저장"}
        </button>
      )}
      {date && (
        <button type="button" onClick={() => addSchedule(item, date, "schedule")}>
          {shortDay(date)}{item.end && item.end!==date ? " ~ "+shortDay(item.end) : ""} {show ? "공연 일정 저장" :
            item.event_at ? milestoneLabel(item)+" 일정 저장" :
            item.end ? "일정 저장" : "시작일 저장"}
        </button>
      )}
      {!table && url && <a href={url} target="_blank" rel="noreferrer">{label} ↗</a>}
      {extra && extra !== url && <a href={extra} target="_blank" rel="noreferrer">{school || item.category==="가정통신문" ? "학사일정" : item.extra_label || (program ? "지원 기준" : referenceLabel(extra))} ↗</a>}
      {published && <p className="small muted published-day">{published} 게시</p>}
      {(checked || basis) && <p className="small muted">
        {school ? item.source?.includes("계획안") ? item.source : "나이스 학사일정" : program ? (item.payments ? "오산시 조례 · 아이사랑" : "오산시청") : item.source?.split(" (file.")[0]}{basis && " · "+basis+" 자료 기준"}{checked && " · "+checked+" 확인"}
      </p>}
    </div>
  );
}
