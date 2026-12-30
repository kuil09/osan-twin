import { AskTalk } from "./AskTalk";
type Content = {
  id: string;
  title: string;
  summary: string;
  category?: string;
  place?: string;
  audience?: string;
  benefit?: string;
  contact?: string;
  start?: string | null;
  end?: string | null;
  deadline?: string | null;
  url?: string | null;
};

function addSchedule(item: Content, day: string, deadline: boolean) {
  const escapeText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const end = new Date((deadline ? day : item.end || day).slice(0, 10) + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 1);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Osan Twin//Local events//KO",
    "BEGIN:VEVENT",
    "UID:" + item.id + "-" + day + "@osan-twin.vercel.app",
    "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z",
    "DTSTART;VALUE=DATE:" + day.slice(0, 10).replaceAll("-", ""),
    "DTEND;VALUE=DATE:" + end.toISOString().slice(0, 10).replaceAll("-", ""),
    "SUMMARY:" + escapeText(item.title + (deadline ? " 마감" : "")),
    "LOCATION:" + escapeText(item.place || ""),
    "DESCRIPTION:" + escapeText(item.summary),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  const link = document.createElement("a");
  link.download = item.id + ".ics";
  link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function LifeContent({ item }: { item: Content }) {
  const school = item.category?.includes("학사일정");
  const show = item.category?.includes("공연");
  const date = school || show ? item.start : item.deadline;
  const phone = item.contact?.match(/0?\d{2,4}-\d{3,4}-\d{4}|\d{4}-\d{4}/)?.[0];
  const notice = !school && item.url && item.id.startsWith("ev-") ? item.url : null;
  return (
    <div className="life-content">
      {item.summary && <p>{item.summary}</p>}
      {item.audience && (
        <p>
          <strong>{show ? "관람 연령" : "참여 대상"}</strong>
          {item.audience}
        </p>
      )}
      {item.benefit && (
        <p>
          <strong>비용과 혜택</strong>
          {item.benefit}
        </p>
      )}
      {item.contact && (
        <p>
          <strong>문의</strong>
          {item.contact}
        </p>
      )}
      {date && (
        <button type="button" onClick={() => addSchedule(item, date, !school && !show)}>
          {school || show ? "일정 저장" : "마감일 저장"}
        </button>
      )}
      {phone && <a href={`tel:${phone}`}>전화 문의</a>}
      <AskTalk question={`오산시 ‘${item.title}’에 대해 ${school ? "행사 시각과 참석 전 확인할 점" : "참여 대상, 일정과 신청 방법"}을 알려 주세요. 공식 안내에 없는 내용은 추측하지 마세요.`} />
      {notice && (
        <a href={notice} target="_blank" rel="noreferrer">
          {show ? "예매 안내" : item.id === "ev-008" ? "설문 참여 안내" : "자세한 안내"}
        </a>
      )}
    </div>
  );
}
