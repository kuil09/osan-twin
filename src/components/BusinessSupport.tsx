"use client";

import { useSyncExternalStore } from "react";
import "./business-support.css";

// 중소벤처기업부 공고 제2026-700호, 4. 신청기간 및 신청방법
const opens = Date.parse("2026-12-30T00:00:00+09:00");
const closes = Date.parse("2027-01-15T17:00:00+09:00");

function accepting() {
  const now = Date.now();
  return now >= opens && now < closes;
}

function subscribe(notify: () => void) {
  let timer: number | undefined;
  function update() {
    window.clearTimeout(timer);
    notify();
    const now = Date.now();
    const next = now < opens ? opens : closes;
    if (now < next) timer = window.setTimeout(update, Math.min(next - now, 2_147_483_647));
  }
  update();
  window.addEventListener("pageshow", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("pageshow", update);
  };
}

function Web({href,children}:{href:string;children:string}) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children} <span aria-hidden>↗</span></a>;
}

function ExportVoucher() {
  return <details>
    <summary>전국 중소기업 수출바우처 <small>2027년 1월 15일 17시 마감</small></summary>
    <p>중소벤처기업부의 2027년 수출성장패키지 1차 모집입니다. 오산에 있는 내수기업도 중소기업기본법상 중소기업이면 신청할 수 있어요.</p>
    <p>선정되면 디자인 개발, 해외 홍보, 전시회 참가, 해외 인증 등에 바우처를 쓸 수 있어요. 일반 지원 한도는 수출 실적에 따라 연 5천만~1억 2천만 원이며 국고보조율은 40~80%입니다. 나머지는 기업이 부담해요.</p>
    <p>휴·폐업, 국세·지방세 체납, 다른 수출바우처 협약이 2027년 2월 1일에도 계속되는 기업 등은 제외됩니다. 단순 유통기업·무역상사는 제조 활동을 확인할 수 있어야 해요. 세부 예외와 제외 업종은 공고문 별첨 1에서 확인하세요.</p>
    <p><b>2026년 12월 30일~2027년 1월 15일 17시</b>에 고비즈코리아에서 기업 공동인증서나 금융인증서로 신청하세요. 개인인증서는 사용할 수 없어요. 선정 후 서비스 이용과 정산은 수출바우처 누리집에서 진행합니다.</p>
    <div>
      <Web href="https://gobizkorea.kr/">고비즈코리아에서 신청</Web>
      <Web href="https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128582">자격·제출서류와 공고문</Web>
      <a href="tel:055-752-8580">중소벤처기업진흥공단 055-752-8580</a>
    </div>
  </details>;
}

const resource = "https://www.osansesc.or.kr/board/resource/boardView.do?boardNo=";

export function BusinessSupport() {
  const open = useSyncExternalStore(subscribe, accepting, accepting);
  return <section className="business-support" aria-label="기업·협동조합 지원">
    <h3>기업·협동조합 지원</h3>
    {open && <ExportVoucher />}
    <details>
      <summary>오산시 협동조합 설립·변경 신고 서식</summary>
      <p>처음 설립한다면 정관 사본, 창립총회 공고문·의사록, 사업계획서 등 9종의 준비 서류를 확인하세요. 이사장 외에 다른 사람이 신고할 때는 위임장이 필요해요.</p>
      <Web href={resource+"1606"}>설립 준비 서류 9종 · 2026.08.25</Web>
      <p>오산시 사회적경제지원센터가 2026년 10월 27일에 올린 서식입니다. 각 게시글의 첨부파일에서 받으세요.</p>
      <div>
        <Web href={resource+"1632"}>설립신고서 · 별지 제2호</Web>
        <Web href={resource+"1633"}>변경신고서 · 별지 제7호</Web>
      </div>
      <div>
        <a href="tel:031-8036-7564">교육·컨설팅 031-8036-7564</a>
        <a href="tel:031-8036-7563">홍보·판로 지원 031-8036-7563</a>
        <Web href="https://www.osansesc.or.kr/board/notice.do">사회적경제 교육·지원 공지</Web>
      </div>
    </details>
    <div>
      <Web href="https://osancci.korcham.net/front/board/boardContentsListPage.do?boardId=10795&menuId=5224">오산상공회의소 기업 지원 공고</Web>
      <a href="tel:031-373-7441">상공회의소 문의 031-373-7441</a>
    </div>
    <small>공고·서식 확인일 2026.12.31</small>
  </section>;
}
