"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { duringTerm, type Feed } from "@/lib/civic-feed";
import { publication } from "@/lib/civic-publication";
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

function personalEntries(member:Person,feed:Feed,today:string):Reading[] {
  const posts=member.role==="국회의원" ? [...feed.items,...(feed.mpBlog ?? [])] : feed.items;
  return posts.flatMap(item=>{
    const source=publication(item);
    if (!source || source.owner.profile!==member.profile || item.date>today) return [];
    const title=member.role==="국회의원" && source.channel==="블로그" ?
      item.title.replace(/\s*-\s*(?:\d{2}\.\d{2}\.\d{2}\.\s*)?경기 오산시 국회의원 차지호\s*$/,"").trim() : item.title;
    return [{...item,title:title||item.title,kind:source.channel,action:"원문"}];
  }).sort((a,b)=>(b.date+(b.time??"")).localeCompare(a.date+(a.time??"")));
}

function ReadingList({member,today,feed,failed}:{member:Person;today:string;feed:Feed;failed:boolean}) {
  const [count,setCount]=useState(3);
  const isCouncil=member.role==="시의회";
  const entries=isCouncil ? councilRecords(member.name,member.profile,today) : personalEntries(member,feed,today);
  const more=Math.min(5,entries.length-count);
  const heading=isCouncil ? "오산시의회 의정 기록" : "개인 게시물";
  return <section className="civic-reading" aria-label={identity(member)+" "+heading}>
    {!!entries.length && <h3 className="civic-reading-title">{heading}</h3>}
    {!entries.length && !isCouncil && !failed && <p role="status">
      {!feed.checkedAt ? "블로그 글을 불러오는 중이에요." : "위의 블로그에서 공개 글을 볼 수 있어요."}
    </p>}
    {entries.slice(0,count).map((entry:Reading)=>
      <article key={entry.url}>
        <header>
          <b>{entry.kind}</b>
          <time dateTime={entry.date}>{entry.date.replaceAll("-",".")}{entry.time && " "+entry.time}</time>
          <a href={entry.url} target="_blank" rel="noopener noreferrer"
            aria-label={entry.kind+" "+entry.title+" "+entry.action+" (새 창)"}>{entry.action} ↗</a>
        </header>
        <h4>{entry.title}</h4>
        {entry.quote && <blockquote cite={entry.url}>“{entry.quote}”</blockquote>}
        {entry.summary && <p>{entry.summary}</p>}
      </article>)}
    {more>0 && <button type="button" className="civic-more" onClick={()=>setCount(count+more)}>
      이전 글 {more}건 더 보기
    </button>}
  </section>;
}

const channelOrder=["페이스북","인스타그램","유튜브","블로그"];

function Channels({member}:{member?:Person}) {
  const owner=member ? identity(member) : "오산시의회";
  const channels=(member?.channels.filter(c=>c.label!=="페이스북") ?? [...institution]).sort((a,b)=>
    channelOrder.indexOf(a.label)-channelOrder.indexOf(b.label));
  const profile=!member ? "의원 명단" : member.role==="시의회" ? "공식 소개·활동사진" : "공식 소개";
  const facebook=member?.channels.find(c=>c.label==="페이스북");
  return <div className="civic-channels" role="group" aria-label={owner+" 소개와 SNS"}>
    <header>
      <strong>{member ? "개인 SNS" : "오산시의회 공식 SNS"}</strong>
      <a href={member?.profile ?? council[0].source} aria-label={owner+" "+profile}
        target="_blank" rel="noopener noreferrer">{profile} ↗</a>
    </header>
    {member && facebook && <CivicFacebook name={member.name} url={facebook.url}
      timeline={"timeline" in facebook && facebook.timeline===true}/>}
    {!!channels.length && <div className="civic-outlets">
      {channels.map(channel=><a key={channel.url} href={channel.url} target="_blank"
        rel="noopener noreferrer" aria-label={owner+" "+channel.label}>{channel.label} ↗</a>)}
    </div>}
  </div>;
}

export function CivicPeople({role,today,feed,children,preferList,feedback}:{
  role:string;today:string;feed?:Feed;children?:ReactNode;preferList?:boolean;feedback?:ReactNode;
}) {
  const available=people.filter(p=>duringTerm(p.role,today) && (role==="전체" || role===p.role));
  const [name,setName]=useState(()=>available.length===1 && !preferList ? available[0].name : "");
  const picker=useRef<HTMLSelectElement>(null);
  const member=available.find(p=>p.name===name);
  useLayoutEffect(()=>{
    // On short screens the role tabs can occupy the whole visible sheet.
    // Keep the picker and channels together without scrolling the map.
    const row=picker.current?.closest<HTMLElement>(".civic-picker");
    const sheet=row?.closest<HTMLElement>(".civic-sheet");
    if (!row || !sheet) return;
    const bar=sheet.querySelector<HTMLElement>(".panel-actions");
    sheet.scrollTop=member && sheet.clientHeight<480 ? row.offsetTop-(bar?.offsetHeight ?? 0)-6 : 0;
  },[member]);
  if (!available.length) return children ?? null;
  return <>
    <section className="civic-people" aria-label="인물별 소개와 SNS">
      <div className="civic-picker">
        {member ? <button type="button" onClick={()=>{
          setName("");
          picker.current?.focus({preventScroll:true});
        }}>‹ 활동 목록</button> : <b>인물별 SNS</b>}
        <select aria-label="인물별 SNS" value={member?.name ?? ""} ref={picker} onChange={e=>setName(e.target.value)}>
          <option value="">{member ? "활동 목록" : available.length===1 ? "이름 선택" : "이름 선택 · "+available.length+"명"}</option>
          {available.map(p=><option key={p.name} value={p.name}>{identity(p)}</option>)}
        </select>
      </div>
      {member ? <div key={member.name} className="civic-person">
        <Channels member={member}/>
        {member.role!=="시의회" && feedback}
        {feed && <ReadingList member={member} today={today} feed={feed} failed={Boolean(feedback)}/>}
      </div> : role==="시의회" && <Channels/>}
    </section>
    {!member && feedback}
    {!member && children}
  </>;
}
