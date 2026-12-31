import { applicationTiming, isApplication, referenceLabel, type DatedNotice, type ApplicationDates } from "@/lib/life-timing";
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

function addSchedule(item: Content, day: string, purpose: 'schedule'|'deadline'|'opening') {
  const deadline = purpose === 'deadline';
  const escapeText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const end = new Date((purpose === 'schedule' ? item.end || day : day).slice(0, 10) + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 1);
  const timed = deadline ? applicationTiming(item).at : purpose === "opening" ? applicationTiming(item).opens :
    item.event_at && Number.isFinite(Date.parse(item.event_at)) && seoulDay(new Date(item.event_at)).date===day ? Date.parse(item.event_at) : null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Osan Twin//Local events//KO",
    "BEGIN:VEVENT",
    "UID:" + item.id + "-" + purpose + "-" + day + "@osan-twin.vercel.app",
    "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z",
    ...(timed == null ? [
      "DTSTART;VALUE=DATE:" + day.slice(0, 10).replaceAll("-", ""),
      "DTEND;VALUE=DATE:" + end.toISOString().slice(0, 10).replaceAll("-", ""),
    ] : ["DTSTART:" + new Date(timed).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z"]),
    "SUMMARY:" + escapeText(item.title + (purpose === "opening" ? " 신청 시작" : deadline ? (item.category?.includes("공연") ? " 예매 마감" : " 마감") : "")),
    "LOCATION:" + escapeText(item.place || ""),
    "DESCRIPTION:" + escapeText(item.summary),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  const link = document.createElement("a");
  link.download = item.id + "-" + purpose + ".ics";
  link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function shortDay(date: string) {
  return Number(date.slice(5, 7)) + "월 " + Number(date.slice(8, 10)) + "일";
}

export function LifeContent({ item }: { item: Content }) {
  const school = item.category?.includes("학사일정");
  const show = item.category?.includes("공연");
  const program = item.kind === "program";
  const today = seoulDay(new Date()).date;
  const deadline = item.deadline;
  const { expired, time, upcoming, opening } = applicationTiming(item);
  const date = (school || show || item.event_label) && (item.end || item.start || "") >= today ? item.start : null;
  const url = safeHttpUrl(item.url);
  const extra = safeHttpUrl(item.extra_url);
  const accepting = isApplication(item);
  const label = school ? (url?.includes("selectNttInfo.do") ? item.source?.includes("계획안") ? "학교 학사일정안" : "학교 가정통신문" : "학교 홈페이지") : show ? expired ? "공연 안내" : "예매 안내"
    : program ? "지원 사업 안내" : item.kind === "road" || item.kind === "change" ? referenceLabel(url)
    : upcoming && accepting ? "모집 공고"
    : item.kind === "business" ? "공고 읽기" : item.id === "ev-008" ? "설문 참여 안내"
    : accepting ? "신청 안내" : "공지 읽기";
  const structured = program && (item.audience || item.benefit || item.how_to_apply);
  return (
    <div className="life-content">
      {!structured && paragraphs(item.summary).filter(line=>!item.published_at || line!==item.source+" · "+item.published_at.replaceAll("-",".")+" 게시").map((line,i) => <p key={i}>{line}</p>)}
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
      {item.contact && <p className="life-contact"><strong>문의</strong>
        {item.contact.split(/(0\d{1,3}-\d{3,4}-\d{4}|\d{4}-\d{4})/).map((part, i) =>
          i % 2 ? <a key={i} href={"tel:" + part} aria-label={part + " 전화 문의"}>{part}</a> : part)}
      </p>}
      {deadline && !expired && (
        <button type="button" onClick={() => addSchedule(item, deadline, "deadline")}>
          {shortDay(deadline)}{time && " " + time} {show ? "예매 마감 저장" : "마감일 저장"}
        </button>
      )}
      {item.apply_from && accepting && upcoming && (
        <button type="button" onClick={() => addSchedule(item, item.apply_from!, "opening")}>
          {shortDay(item.apply_from)}{opening && " " + opening} 신청 시작 저장
        </button>
      )}
      {date && (
        <button type="button" onClick={() => addSchedule(item, date, "schedule")}>
          {shortDay(date)} {show ? "공연 일정 저장" : "일정 저장"}
        </button>
      )}
      {url && <a href={url} target="_blank" rel="noreferrer">{label} ↗</a>}
      {extra && extra !== url && <a href={extra} target="_blank" rel="noreferrer">{school || item.category==="가정통신문" ? "학사일정" : program ? item.extra_label || "지원 기준" : referenceLabel(extra)} ↗</a>}
      {item.checked_at && <p className="small muted">
        {school ? item.source?.includes("계획안") ? item.source : "나이스 학사일정" : program ? (item.payments ? "오산시 조례 · 아이사랑" : "오산시청") : item.source?.split(" (file.")[0]} · {item.checked_at.slice(0, 10).replaceAll("-", ".")} 확인
      </p>}
    </div>
  );
}
