import { bagPrices, stickerValues, wasteCheckedAt, wasteContacts, wasteSources as links } from "@/lib/waste";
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

export function WasteGuide({ address, expanded = false }: { address?: string; expanded?: boolean }) {
  const { dong, companies } = wasteContacts(address);
  return (
    <details className={styles.guide} open={expanded}>
      <summary>
        <strong>생활쓰레기와 재활용</strong>
        <span>일몰 후 배출 · 봉투 가격 · {dong || "동별"} 수거 문의</span>
      </summary>
      <div className={styles.body}>
        <section>
          <h4>해가 진 뒤 집이나 건물 앞에 내놓으세요</h4>
          <p>일반쓰레기와 음식물은 각각 전용 봉투에 담아 입구를 묶으세요. 공동주택에서는 단지 내 분리수거장 안내를 따라 주세요.</p>
          <p><b>생수·음료 투명 페트병</b><br />내용물을 비우고 라벨을 떼세요. 납작하게 눌러 뚜껑을 닫고 일반 플라스틱과 따로 배출하세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.disposal}>오산시 배출 방법</LinkOut>
            <LinkOut href={links.recycling}>페트병 분리배출</LinkOut>
          </div>
        </section>
        <section>
          <h4>가구와 가전은 따로 신청하세요</h4>
          <p>가구는 ‘빼기’에서 품목과 규격을 골라 결제한 뒤 예약번호를 붙이세요. 판매소에서 금액에 맞는 스티커를 사서 붙여도 됩니다.</p>
          <p>폐가전은 무상 방문수거 대상인지 먼저 확인하세요.</p>
          <div className={styles.links}>
            <LinkOut href={links.bulky}>대형폐기물 신고</LinkOut>
            <LinkOut href={links.appliances}>폐가전 수거 예약</LinkOut>
          </div>
        </section>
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
          <p>소량 폐기물 마대는 구매 전 동 행정복지센터에 가격과 재고를 확인하세요.</p>
          <p><b>대형폐기물 스티커</b><br />{stickerValues.map(price => won(price) + "원").join(" · ")}</p>
          <div className={styles.links}>
            <LinkOut href={links.fees}>품목별 수수료</LinkOut>
            <LinkOut href={links.sellers}>봉투 판매소</LinkOut>
          </div>
        </details>
        <details open={Boolean(dong) || expanded}>
          <summary>{dong ? dong + " 수거 문의와 다른 동 연락처" : "법정동별 수거업체 5곳"}</summary>
          <ul>
            {companies.map(({ name, phone, areas }, i) => (
              <li key={phone} className={dong && i === 0 ? styles.near : undefined}>
                <strong>{name}</strong>
                <a aria-label={name + " 전화 걸기 " + phone} href={"tel:" + phone.replaceAll("-", "")}>{phone}</a>
                <small>{areas.join(" · ")}</small>
              </li>
            ))}
          </ul>
          <LinkOut href={links.collectors}>오산시 수거업체 현황</LinkOut>
        </details>
        <small>오산시·오산도시공사 자료 기준 · {wasteCheckedAt} 확인</small>
      </div>
    </details>
  );
}
