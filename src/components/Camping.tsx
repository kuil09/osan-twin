"use client";

import { useEffect, useState } from "react";
import { campingNight } from "@/lib/map/camping";
import { seoulDay } from "@/lib/service-day";
import "./camping.css";

const guide = "https://www.osan.go.kr/camping/contents.do?mId=";
const links = [
  ["부대시설", "0202000000"], ["이용 수칙", "0203000000"],
  ["취소·환불", "0303000000"], ["오시는 길", "0103000000"],
];
const won = (price: number) => price.toLocaleString("ko-KR") + "원";

export function Camping() {
  const [today, setToday] = useState(() => seoulDay(new Date()).date);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setToday(seoulDay(new Date()).date);
    const timer = window.setTimeout(update, Date.parse(today + "T15:00:00Z") - Date.now() + 50);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [today]);
  const date = chosen ?? today;
  const night = campingNight(date);
  return (
    <section className="camping" aria-label="캠핑장 예약과 숙박 요금">
      <div className="camping-actions">
        <a href="https://forest.maketicket.co.kr/ticket/GD82" target="_blank" rel="noreferrer">예약 신청·조회 ↗</a>
        <a href={guide + "0302000000"} target="_blank" rel="noreferrer">시청 요금 안내 ↗</a>
      </div>
      <p><b>매월 1~4일</b> 추첨 신청 · <b>5일</b> 발표 · <b>6일</b> 잔여분 선착순</p>
      <p className="camping-note">일정은 변경될 수 있어요. 실제 잔여분은 예약처에서 확인하고 당첨 발표나 예약 후 24시간 안에 결제해 주세요.</p>
      <div className="camping-prices">
        <div className="camping-date">
          <label>숙박일 <input type="date" value={date} onChange={e => setChosen(e.target.value)} /></label>
          {date !== today && <button type="button" onClick={() => setChosen(null)}>오늘</button>}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {night ? (
            <table>
              <caption>{night.weekday}요일 · {night.label} · 1박 예상 요금</caption>
              <thead><tr><th scope="col">시설</th><th scope="col">기본 요금</th><th scope="col">시민 30% 할인</th></tr></thead>
              <tbody>{night.rates.map(({ facility, price, resident }) => (
                <tr key={facility}>
                  <th scope="row">{facility}</th><td>{won(price)}</td><td>{won(resident)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p>{date ? "공휴일 요금 적용 여부를 시청 안내에서 확인해 주세요." : "숙박일을 선택해 주세요."}</p>}
        </div>
        <p className="camping-note">주민등록상 오산시민인 예약자 본인만 할인받을 수 있어요. 신분증과 증빙서류를 지참하세요. 중복 할인은 안 돼요.</p>
      </div>
      <p><b>입실 14:00 · 퇴실 다음 날 11:00</b> · 1박 또는 2박</p>
      <p>차량은 주차타워에 세워 주세요. 캠핑장 안에는 차량과 반려동물이 들어갈 수 없어요.</p>
      <details>
        <summary>요금 기준과 준비물</summary>
        <p>7~8월은 성수기예요. 그 외에는 금·토요일과 공휴일, 공휴일 전날에 주말 요금이 적용돼요.</p>
        <p>사이트는 기준 인원을 넘으면 초등학생 이상 1인당 3,000원이 추가돼요. 샤워실과 취사장은 무료이고 비누와 세제는 직접 준비해 주세요.</p>
      </details>
      <div className="camping-links">
        {links.map(([name, id]) => <a key={id} href={guide + id} target="_blank" rel="noreferrer">{name}</a>)}
      </div>
    </section>
  );
}
