"use client";

import { useEffect, useState } from "react";
import { regularWindows, wasteReferenceDate, wasteSchedule, bagPrices, bagPriceReferenceDate, stickerValues, wasteCheckedAt, wasteContacts, wastePhones, wasteSources as links } from "@/lib/waste";
import styles from "./WasteGuide.module.css";

const bags = [
  ["일반", "분홍", bagPrices.일반용_분홍색],
  ["재사용", "연그린", bagPrices.재사용용_연그린색],
  ["음식물", "노랑", bagPrices.음식물_황색],
  ["마대", "소량 폐기물", bagPrices.소량폐기물마대_동행정복지센터판매],
] as const;
const sizes = [...new Set(bags.flatMap(([, , prices]) => Object.keys(prices)))].sort((a, b) => parseInt(a) - parseInt(b));
const won = (price: number) => price.toLocaleString("ko-KR");

function LinkOut({ href, children }: { href: string; children: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<span aria-hidden> ↗</span></a>;
}

function Phone({ label, number }: { label: string; number: string }) {
  return <a href={"tel:" + number.replaceAll("-", "")}>{label} {number}</a>;
}

function DoorstepHours() {
  const [schedule, setSchedule] = useState<ReturnType<typeof wasteSchedule> | null>(null);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const next = wasteSchedule(new Date());
      setSchedule(next);
      timer = window.setTimeout(update, Math.max(1, next.refreshAt - Date.now()));
    }
    timer = window.setTimeout(update, 0);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <div className={styles.hours}>
      <b>오산시 문전 배출 · 일반·음식물·재활용</b>
      <p>{regularWindows}</p>
      <div role="status">
        {schedule && <strong>{schedule.prefix}<br />{schedule.label}</strong>}
        <p>{schedule?.notice || "설날·추석 당일은 수거하지 않아요."}</p>
      </div>
      <small>공동주택은 단지별 배출 시간과 장소가 우선이에요.</small>
    </div>
  );
}

export function WasteGuide({ address, expanded = false }: { address?: string; expanded?: boolean }) {
  const { dong, companies } = wasteContacts(address);
  return (
    <details className={styles.guide} open={expanded}>
      <summary>
        <strong>생활쓰레기와 재활용</strong>
        <span>{dong || "동별"} 수거 문의 · 배출 방법 · 봉투 가격</span>
      </summary>
      <div className={styles.body}>
        <section>
          <DoorstepHours />
          <p>일몰 후 집이나 점포 앞에 내놓으세요. 가로수·전신주 아래는 피하세요.</p>
          {dong && <div className={styles.near}>
            <strong>{dong} 수거 문의</strong>
            <Phone label={companies[0].name} number={companies[0].phone} />
          </div>}
          <details open={expanded}>
            <summary>{dong ? "전체 수거 권역과 연락처" : "주소로 수거업체 찾기"}</summary>
            <p>지번 주소나 도로명 주소의 괄호 안에 있는 동을 찾으세요. 수거일은 담당 업체에 문의하세요.</p>
            <ul>
              {companies.map(({ name, phone, areas }) => (
                <li key={phone}>
                  <strong>{name}</strong>
                  <Phone label="전화" number={phone} />
                  <small>{areas.join(" · ")}</small>
                </li>
              ))}
            </ul>
            <div className={styles.links}>
              <LinkOut href={links.collectors}>오산시 수거 권역</LinkOut>
              <LinkOut href={links.disposal}>오산시 배출 방법</LinkOut>
              <Phone label="배출 일정 · 자원순환과" number={wastePhones.schedule} />
            </div>
          </details>
        </section>
        <section>
          <h4>일반쓰레기와 음식물</h4>
          <p>일반쓰레기는 종량제봉투에 담아 입구를 묶으세요. 음식물은 물기와 이물질을 제거하세요.</p>
          <p><b>단독주택</b>은 음식물 전용봉투에 담아 묶고, <b>아파트 RFID 수거기</b>에는 봉투 없이 음식물만 넣으세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.food}>음식물 배출 안내</LinkOut>
            <Phone label="청소행정팀" number={wastePhones.food} />
          </div>
        </section>
        <details>
          <summary>재활용품 · 투명봉투나 끈으로 분리</summary>
          <p>종류별로 투명봉투에 담거나 끈으로 묶으세요. 종이팩은 헹궈서 펼친 뒤 묶고 플라스틱은 이물질을 씻어 내세요.</p>
          <p><b>생수·음료 투명 페트병</b>은 내용물을 비우고 라벨을 떼세요. 납작하게 눌러 뚜껑을 닫고 일반 플라스틱과 따로 배출하세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.sorting}>재활용품 배출 안내</LinkOut>
            <LinkOut href={links.recycling}>페트병 분리배출</LinkOut>
          </div>
        </details>
        <details>
          <summary>대형폐기물 신고 · 폐가전 무상수거</summary>
          <p>가구 등은 종량제봉투 판매소에서 품목에 맞는 스티커를 사서 붙이세요. ‘빼기’로 신청하면 품목·날짜·시간을 선택해 결제한 뒤 예약번호를 붙여 신청 장소에 내놓으세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.bulky}>빼기 신청</LinkOut>
            <LinkOut href={links.bulkyGuide}>오산시 신청 안내</LinkOut>
            <Phone label="취소 문의 · 자원순환과" number={wastePhones.cancel} />
          </div>
          <p>대형 폐가전이나 중소형 폐가전 5개 이상은 무상 방문수거 대상인지 확인하세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.appliances}>폐가전 수거 예약</LinkOut>
            <Phone label="폐가전 문의" number={wastePhones.appliances} />
          </div>
        </details>
        <details>
          <summary>종량제봉투와 스티커 가격</summary>
          <table>
            <caption>한 장 가격(원) · — 표기된 규격은 가격 정보 없음</caption>
            <thead><tr>
              <th scope="col">용량</th>
              {bags.map(([name, info]) => <th key={name} scope="col">{name}<small>{info}</small></th>)}
            </tr></thead>
            <tbody>
              {sizes.map(size => (
                <tr key={size}>
                  <th scope="row">{size}</th>
                  {bags.map(([name, , prices]) => <td key={name}>{prices[size] ? won(prices[size]) : "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <small><LinkOut href={links.bagPrices}>오산시 봉투·마대 가격표</LinkOut> · {bagPriceReferenceDate} 기준</small>
          <p>마대는 동 행정복지센터에 규격과 재고를 확인하고 방문하세요.</p>
          <p><b>대형폐기물 스티커</b><br />{stickerValues.map(price => won(price) + "원").join(" · ")}</p>
          <div className={styles.links}>
            <LinkOut href={links.fees}>품목별 수수료</LinkOut>
            <LinkOut href={links.sellers}>봉투 판매소</LinkOut>
          </div>
        </details>
        <small>문전 배출 시간은 <LinkOut href={links.standard}>행정안전부 생활쓰레기배출정보</LinkOut> 오산시 자료({wasteReferenceDate}) 기준이에요.</small>
        <small>오산시·오산도시공사 안내와 함께 {wasteCheckedAt} 확인</small>
      </div>
    </details>
  );
}
