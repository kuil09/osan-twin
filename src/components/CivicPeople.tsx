"use client";

import { useRef, useState, type ReactNode } from "react";
import { duringTerm, type Entry, type Feed } from "@/lib/civic-feed";
import { councilRecords } from "@/lib/civic-records";
import council from "@/lib/live/civic-council.json";
import leaders from "@/lib/live/civic-leaders.json";
import { CivicFacebook } from "./CivicFacebook";

const people=[...leaders,...council];
type Person=typeof people[number];
const institution=[
  {label:"유튜브",url:"https://www.youtube.com/@osancouncil"},
  {label:"페이스북",url:"https://www.facebook.com/osancouncil0415/"},
  {label:"인스타그램",url:"https://www.instagram.com/osan_council/"},
];

function identity(person:Person) {
  return person.name+" "+(person.role==="시의회" ? "시의원" : person.role);
}

type Reading = {
  kind:string; date:string; time?:string; title:string; summary:string;
  quote?:string; url:string; action:string;
};

// Match the actual publisher and canonical permalink, not a mention,
// participation or a shared role on a council press release.
function personalEntries(member:Person,feed:Feed,today:string):Reading[] {
  const blog=member.channels.find(c=>c.label==="블로그")?.url;
  if (!blog) return [];
  const mp=member.role==="국회의원";
  const posts:Entry[]=mp ? feed.mpBlog ?? [] : feed.items;
  const articles=posts.filter(p=>p.role===member.role && p.date<=today && duringTerm(member.role,p.date) &&
    p.url.startsWith(blog+"/") && /^[1-9]\d{0,14}$/.test(p.url.slice(blog.length+1)))
    .map(p=>({...p,kind:"개인 블로그",action:"원문",
      title:mp ? p.title.replace(/\s*-\s*(?:\d{2}\.\d{2}\.\d{2}\.\s*)?경기 오산시 국회의원 차지호\s*$/,"").trim() || p.title : p.title}));
  // The existing feed verifies the MP's channel. Cut off promotional or
  // unrelated YouTube URLs, even if a different story mentions the MP.
  const clip=mp && feed.items.find(p=>p.role===member.role && p.date<=today && duringTerm(member.role,p.date) &&
    p.source==="차지호 의원 공식 유튜브" && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(p.url));
  if (clip) articles.push({...clip,kind:"YouTube · 의원 채널",action:"영상"});
  return articles.sort((a,b)=>(b.date+(b.time??"")).localeCompare(a.date+(a.time??"")));
}

function ReadingList({member,today,feed,failed}:{member:Person;today:string;feed:Feed;failed:boolean}) {
  const [count,setCount]=useState(3);
  const isCouncil=member.role==="시의회";
  const entries=isCouncil ? councilRecords(member.name,member.profile,today) : personalEntries(member,feed,today);
  const more=Math.min(5,entries.length-count);
  return <div className="civic-reading">
    {isCouncil && <p className="civic-reading-note">오산시의회가 공개한 {member.name} 의원의 발언과 발의안입니다.</p>}
    {!entries.length && !isCouncil && !failed && <p role="status">
      {!feed.checkedAt ? "블로그 글을 불러오는 중이에요." : "아래 블로그에서 공개 글을 볼 수 있어요."}
    </p>}
    {entries.slice(0,count).map((entry:Reading)=>
      <article key={entry.url}>
        <header>
          <b>{entry.kind}</b>
          <time dateTime={entry.date}>{entry.date.replaceAll("-",".")}{entry.time && " "+entry.time}</time>
          <a href={entry.url} target="_blank" rel="noopener noreferrer"
            aria-label={entry.title+" "+entry.action+" (새 창)"}>{entry.action} ↗</a>
        </header>
        <h3>{entry.title}</h3>
        {entry.quote && <blockquote cite={entry.url}>“{entry.quote}”</blockquote>}
        {entry.summary && <p>{entry.summary}</p>}
      </article>)}
    {more>0 && <button type="button" className="civic-more" onClick={()=>setCount(count+more)}>
      이전 글 {more}건 더 보기
    </button>}
  </div>;
}

function Channels({member}:{member?:Person}) {
  const owner=member ? identity(member) : "오산시의회";
  return <div className="civic-channels" role="group" aria-label={owner+" 소개와 SNS"}>
    <a href={member?.profile ?? council[0].source} aria-label={owner+(member ? " 공식 소개" : " 의원 명단")}
      target="_blank" rel="noopener noreferrer">{member ? "소개" : "의원 명단"} ↗</a>
    {(member?.channels ?? institution).filter(channel=>!member || channel.label!=="페이스북").map(channel=><a key={channel.url} href={channel.url} target="_blank"
      rel="noopener noreferrer" aria-label={owner+" "+channel.label}>{channel.label} ↗</a>)}
  </div>;
}

export function CivicPeople({role,today,feed,children,preferList,feedback}:{
  role:string;today:string;feed?:Feed;children?:ReactNode;preferList?:boolean;feedback?:ReactNode;
}) {
  const available=people.filter(p=>duringTerm(p.role,today) && (role==="전체" || role===p.role));
  const single=available.length===1;
  const [name,setName]=useState(()=>single && !preferList ? available[0].name : "");
  const picker=useRef<HTMLDivElement>(null);
  function toggle(next:string) {
    setName(next);
    requestAnimationFrame(()=>picker.current?.querySelector<HTMLElement>("select,button")?.focus({preventScroll:true}));
  }
  if (!available.length) return children ?? null;
  const member=available.find(p=>p.name===name);
  const councilView=role==="시의회";
  const label=councilView ? "시의원 SNS" : "인물별 SNS";
  const facebook=member?.channels.find(c=>c.label==="페이스북");
  return <>
    <section className="civic-people" aria-label="인물별 소개와 SNS">
      <div className="civic-picker" ref={picker}>
        {member && <button type="button" onClick={()=>toggle("")}>‹ 활동 목록</button>}
        {single ? member ? <b>{identity(member)} SNS</b> :
          <button type="button" className="civic-reopen" onClick={()=>toggle(available[0].name)}>
            {identity(available[0])} SNS 보기 ›
          </button>
        : <>
          {!member && <b>{label}</b>}
          <select aria-label={label} value={member?.name ?? ""} onChange={e=>setName(e.target.value)}>
            <option value="">{member ? "활동 목록으로" : councilView ? "시의회 공식 채널" : "선택하기 · "+available.length+"명"}</option>
            {available.map(p=><option key={p.name} value={p.name}>{identity(p)}</option>)}
          </select>
        </>}
      </div>
      {member && <div key={member.name} className="civic-person">
        {facebook && ("timeline" in facebook && facebook.timeline ?
          <CivicFacebook name={member.name} url={facebook.url}/> :
          <a className="civic-facebook-link" href={facebook.url} target="_blank" rel="noopener noreferrer">
            {member.name} 의원 페이스북에서 글 보기 ↗
          </a>)}
        {member.role!=="시의회" && feedback}
        {feed && <ReadingList member={member} today={today} feed={feed} failed={Boolean(feedback)}/>}
        <Channels member={member}/>
      </div>}
      {!member && councilView && <Channels/>}
    </section>
    {!member && feedback}
    {!member && children}
  </>;
}
