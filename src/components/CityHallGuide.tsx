"use client";

import { useEffect, useState } from "react";
import { cachedJson } from "@/lib/live/client-cache";
import type { PortalList } from "@/lib/live/portal-board";
import { budgetMinutes as minutes } from "@/lib/municipal-minutes";
import "./city-hall-guide.css";

// National procedures, independent of the city's quarterly handbook. The
// dates are 정부24 '최근 내용 확인일', not local effective dates.
const procedures = [
  {
    title: "전입신고",
    code: "13100000016",
    reviewed: "2025-12-09",
    text: "이사한 날부터 14일 안에 새 주소지 관할 동 행정복지센터나 정부24에서 신고하세요. 수수료는 없어요.",
    prepare: "방문할 땐 신고자와 전입하는 사람의 신분증을 준비하세요. 배우자·직계혈족 관계라면 신고자 신분증만 있으면 돼요. 사전동의서와 세대별 신고 서식은 아래에서 확인하세요.",
    extra: "대리 신고는 방문만 가능해요. 위임장과 양쪽 신분증을 준비하세요. 재외국민·해외체류자는 방문이 필요해요.",
  },
  {
    title: "주민등록표 등본·초본",
    code: "13100000015",
    reviewed: "2026-09-02",
    text: "세대 구성원을 확인할 땐 등본, 개인 기록을 확인할 땐 초본을 선택하세요. 본인 발급은 인터넷 무료, 일반 창구는 1통 400원이에요.",
    prepare: "방문할 때는 유효한 신분증을 준비하세요. 대리 발급은 창구에서 위임장과 위임인·대리인 신분증을 제시하세요.",
  },
  {
    title: "지방세 납세증명서",
    code: "13100000056",
    reviewed: "2026-03-30",
    text: "온라인으로 본인이 신청하거나 창구를 방문하세요. 수수료는 없어요.",
    prepare: "개인이 방문할 땐 신분증을 준비하세요. 일반 대리 신청에는 위임장과 양쪽 신분증이 필요해요. 법인·상속인 등은 아래에서 해당 유형의 서류를 확인하세요.",
  },
  {
    title: "건축물대장 발급·열람",
    code: "15000000098",
    reviewed: "2025-10-29",
    text: "일반 건축물대장 발급·열람에는 따로 제출할 서류가 없어요. 인터넷은 무료이고 창구에서는 건당 발급 500원, 열람 300원이에요.",
    prepare: "아파트 등 집합건물은 표제부와 전유부 중 필요한 서류를 먼저 확인하세요. 평면도 등 건축물현황도는 세움터에서 별도로 신청하세요.",
  },
];

function GuideLink({ url, label }: { url: string; label: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer">{label}<span aria-hidden="true"> ↗</span></a>;
}

type Listing = "manual" | "minutes";

function PublishedDocuments({kind}:{kind:Listing}) {
  const [data,setData]=useState<PortalList|null>();
  useEffect(()=>{
    let active=true;
    cachedJson<PortalList>("/api/municipal-documents?kind="+kind,300_000)
      .then(list=>{if(active)setData(list.items?.length ? list : null)})
      .catch(()=>{if(active)setData(null)});
    return ()=>{active=false};
  },[kind]);
  if(data===undefined)return <p role="status">게시물을 불러오고 있어요.</p>;
  if(!data)return <p className="small">아래 시청 게시판에서 {kind==="manual"?"신청일에 맞는 편람":"위원회별 원문"}을 확인하세요.</p>;
  return <div className="portal-publications">
    <h4>{kind==="manual"?"분기별 민원사무편람":"최근 회의록"}</h4>
    {data.stale && <small>지난 조회 자료예요. 최신 글은 아래 시청 게시판에서 확인하세요.</small>}
    {data.items.map(row=><a key={row.url} href={row.url} target="_blank" rel="noreferrer">
      <small>{row.date.replaceAll("-",".")} 게시{row.department && " · "+row.department}</small>
      <span>{row.title} <span aria-hidden="true">↗</span></span>
    </a>)}
  </div>;
}

export function CityHallGuide() {
  const [opened,setOpened]=useState<Partial<Record<Listing,boolean>>>({});
  const reveal=(kind:Listing,open:boolean)=>{
    if(open && !opened[kind])setOpened(last=>({...last,[kind]:true}));
  };
  return <section className="city-hall-guide" aria-label="시청 민원 준비와 회의록">
    <details onToggle={e=>reveal("manual",e.currentTarget.open)}>
      <summary>민원 준비물과 분기별 편람</summary>
      <p>방문할 업무를 고르면 정부24의 준비물과 신청 경로를 볼 수 있어요.</p>
      {procedures.map(p => <details key={p.code}>
        <summary>{p.title}</summary>
        <p>{p.text}</p>
        <p>{p.prepare}</p>
        {p.extra && <p>{p.extra}</p>}
        <GuideLink url={"https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=" + p.code} label="정부24 안내·신청" />
        <small>정부24 내용 확인일 · {p.reviewed}</small>
      </details>)}
      {opened.manual && <PublishedDocuments kind="manual"/>}
      <GuideLink url="https://www.osan.go.kr/portal/bbs/list.do?mId=0112010000&ptIdx=341" label="오산시 분기별 민원사무편람" />
      <p>시청 게시판에서 신청할 때 적용되는 편람을 열고 민원명으로 검색하세요. 본인 신청과 대리 신청의 구비서류가 다를 수 있어요.</p>
      <p>게시일과 정부24 내용 확인일은 서류 기준이 바뀐 날짜와 다를 수 있어요. 적용일이 적혀 있지 않다면 편람의 담당 부서에 민원명과 쪽수를 알려 주고 확인하세요.</p>
      <p>파일이 열리지 않으면 아래 시청 대표번호로 민원 이름을 말하고 접수 창구와 서류를 확인하세요.</p>
    </details>
    <details onToggle={e=>reveal("minutes",e.currentTarget.open)}>
      <summary>위원회별 회의록 찾기</summary>
      {opened.minutes && <PublishedDocuments kind="minutes"/>}
      <GuideLink url="https://www.osan.go.kr/portal/bbs/list.do?mId=0201060000&ptIdx=169" label="오산시 위원회 회의록" />
      <p>동 이름과 ‘지역사회보장협의체’ 또는 ‘지방세심의위원회’로 찾아보세요. 게시일과 실제 회의일이 다를 수 있어요.</p>
      <p>발언은 개인 의견이고, 논의한 안건도 최종 결정과 다를 수 있어요. 첨부 회의록에서 의결 결과를 따로 확인하세요.</p>
      <details>
        <summary>2025년 주민참여예산위원회 회의록</summary>
        <p><time dateTime={minutes.meeting}>2025년 9월 19일 오후 2시</time> 오산시청 물향기실에서 열린 회의예요.</p>
        <small>{minutes.department} · {minutes.posted} 등록</small>
        <p><strong>논의한 내용</strong> · 6~10쪽</p>
        <p>주민 제안 {minutes.review.received}건 가운데 담당 부서가 {minutes.review.examined}건을 검토했어요. 위원들은 추진 가능한 {minutes.review.feasible}건의 우선순위를 논의했어요.</p>
        <p>회의 중에는 사업의 시급성과 예산 대비 효과 등을 고려해 달라는 요청이 나왔어요.</p>
        <p><strong>위원회가 선정한 사업</strong> · 11·13쪽</p>
        <ul>
          {minutes.selected.map(project => <li key={project.label}>
            {project.label}
            <small>찬성 {project.votes}표 · 사업비 {project.thousandWon % 100000 === 0
              ? project.thousandWon / 100000 + "억 원"
              : (project.thousandWon / 10).toLocaleString("ko-KR") + "만 원"}</small>
          </li>)}
        </ul>
        <p>2026년 예산 편성을 위해 선정한 사업이에요. 표에 적힌 사업비는 시의회 심의나 실제 집행 과정에서 달라질 수 있어요.</p>
        <p>별도 추첨으로 {minutes.rewardRecipients}명을 뽑았어요. 참여포상금 대상자 선정 절차는 11~12쪽에서 확인하세요.</p>
        <GuideLink url={minutes.attachment} label="회의록 내려받기 (PDF 14쪽)" />
        <small>PDF 첫 장부터 세어 2쪽에 회의 개요, 4쪽에 안건이 있어요.</small>
        <p>파일이 열리지 않으면 아래 게시판 조회기간에 2025년 10월 16일을 포함하고 ‘{minutes.title}’를 선택하세요.</p>
      </details>
      <GuideLink url={minutes.board} label="주민참여예산위원회 게시판" />
      <GuideLink url="https://www.osancouncil.go.kr/council/assembly/minutes/committee.do" label="오산시의회 회의별 검색" />
    </details>
  </section>;
}
