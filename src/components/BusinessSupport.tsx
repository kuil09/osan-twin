"use client";

import { useSyncExternalStore } from "react";
import "./business-support.css";

// KST. The insurance cutoff retires the 2027 notice, not a promised funding period.
const factory = [Date.parse("2026-12-07T00:00:00+09:00"), Date.parse("2027-01-06T17:00:00+09:00")];
const voucher = [Date.parse("2026-12-30T00:00:00+09:00"), Date.parse("2027-01-15T17:00:00+09:00")];
const insurance = [Date.parse("2027-01-01T00:00:00+09:00"), Date.parse("2028-01-01T00:00:00+09:00")];
const boundaries = [...factory, ...voucher, ...insurance].sort((a,b) => a-b);

function period() {
  const now = Date.now();
  return boundaries.reduce((last,at) => at <= now ? at : last, 0);
}

function visible([start,end]:number[], at:number) {
  return start <= at && at < end;
}

function subscribe(notify: () => void) {
  let timer: number | undefined;
  function update() {
    window.clearTimeout(timer);
    notify();
    const now = Date.now();
    const next = boundaries.find(at => at > now);
    if (next !== undefined) timer = window.setTimeout(update, Math.min(next - now, 2_147_483_647));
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

function SmartFactory() {
  return <details>
    <summary>스마트공장 구축 지원 · 정부일반형 <small>2027년 1월 6일 17시 마감</small></summary>
    <p>국내 중소·중견 제조기업의 생산 공정 고도화를 지원하는 전국 사업입니다. 주관기관별 업종 요건과 기업 부담금, 공급기업 등록 조건을 수정 공고에서 확인하세요.</p>
    <p><b>2026년 12월 7일~2027년 1월 6일 17시</b>에 사업관리시스템에서 로그인한 뒤 ‘과제신청’에서 분야와 주관기관, 사업을 선택하세요.</p>
    <p>사업계획서와 증빙을 내고 마이페이지의 ‘나의 담당과제 현황’에 <b>제출완료</b>가 뜨는지 확인하세요. 마감 뒤에는 제출·수정할 수 없어요.</p>
    <div>
      <Web href="https://www.smart-factory.kr/">스마트공장 사업관리시스템</Web>
      <Web href="https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128526">중기부 제조혁신과 수정 공고·제출 서류</Web>
      <a href="tel:044-998-0418">시스템 문의 044-998-0418</a>
    </div>
  </details>;
}

function EmploymentInsurance() {
  return <details>
    <summary>소상공인 고용보험료 지원 <small>2027년 1월 1일부터 예산 소진 시까지</small></summary>
    <p>자영업자 고용보험에 가입한 소상공인 사업주가 대상입니다. 전국 사업으로 납부한 보험료의 50~80%를 최대 5년간 환급해요.</p>
    <p><b>예산이 소진되면 접수가 끝나요.</b> 신청 전에 아래 기관에서 접수 여부를 확인하세요.</p>
    <div className="insurance-routes">
      <div>
        <b>고용보험에 새로 가입할 때</b>
        <Web href="https://total.comwel.or.kr/">고용·산재보험 토탈서비스</Web>
        <a href="tel:1588-0075">근로복지공단 1588-0075</a>
      </div>
      <div>
        <b>이미 가입했다면</b>
        <Web href="https://www.sbiz24.kr/">소상공인24</Web>
        <a href="tel:1533-0100">소상공인24 문의 1533-0100</a>
      </div>
    </div>
    <div>
      <Web href="https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=310&bcIdx=1073854">중소벤처기업부 2027년 공고문</Web>
      <Web href="https://bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128605">기업마당 지원 조건·신청 방법</Web>
      <a href="tel:1357">중소기업 통합상담 1357</a>
    </div>
  </details>;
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
  const at = useSyncExternalStore(subscribe, period, period);
  return <section className="business-support" aria-label="기업·협동조합 지원">
    <h3>기업·협동조합 지원</h3>
    {visible(factory, at) && <SmartFactory />}
    {visible(voucher, at) && <ExportVoucher />}
    {visible(insurance, at) && <EmploymentInsurance />}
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
