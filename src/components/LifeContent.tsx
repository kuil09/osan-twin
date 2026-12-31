import { addSchedule } from "@/lib/schedule-file";
import { isCourse, applicationTiming, currentApplication, eventSessions, milestoneLabel, milestoneTime, isApplication, referenceLabel, type DatedNotice, type ApplicationDates } from "@/lib/life-timing";
import { safeHttpUrl } from "@/lib/format";
import { seoulDay } from "@/lib/service-day";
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
  source?: string;
  place?: string;
  audience?: string;
  benefit?: string;
  contact?: string;
  published_at?:string;
  start?: string | null;
  end?: string | null;
  url?: string | null;
};

function shortDay(date: string) {
  return Number(date.slice(5, 7)) + "월 " + Number(date.slice(8, 10)) + "일";
}

export function LifeContent({ item:source }: { item: Content }) {
  const now=new Date();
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
  const label = school ? (url?.includes("selectNttInfo.do") ? item.source?.includes("계획안") ? "학교 학사일정안" : "학교 가정통신문" : "학교 홈페이지") : show ? expired || (sessions.length>0 && !upcomingSessions.length) ? "공연 안내" : "예매 안내"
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
  const contact=item.contact && <p className="life-contact"><strong>{inquiry ? "강좌 문의" : "문의"}</strong>
    {item.contact.replace(/(\d{4}), /g,"$1\n").split(/(0\d{1,3}-\d{3,4}-\d{4}|\d{4}-\d{4})/).map((part, i) =>
      i % 2 ? <a key={i} href={"tel:" + part} aria-label={part + " 전화 문의"}>{part}</a> : part)}
  </p>;
  const structured = program && (item.audience || item.benefit || item.how_to_apply);
  return (
    <div className="life-content">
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
      {!inquiry && contact}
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
      {url && <a href={url} target="_blank" rel="noreferrer">{label} ↗</a>}
      {extra && extra !== url && <a href={extra} target="_blank" rel="noreferrer">{school || item.category==="가정통신문" ? "학사일정" : item.extra_label || (program ? "지원 기준" : referenceLabel(extra))} ↗</a>}
      {item.checked_at && <p className="small muted">
        {school ? item.source?.includes("계획안") ? item.source : "나이스 학사일정" : program ? (item.payments ? "오산시 조례 · 아이사랑" : "오산시청") : item.source?.split(" (file.")[0]} · {item.checked_at.slice(0, 10).replaceAll("-", ".")} 확인
      </p>}
    </div>
  );
}
