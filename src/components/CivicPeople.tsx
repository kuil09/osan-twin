"use client";

import { useState } from "react";
import { duringTerm } from "@/lib/civic-feed";
import council from "@/lib/live/civic-council.json";
import leaders from "@/lib/live/civic-leaders.json";

const people=[...leaders,...council];
const institution=[
  {label:"유튜브",url:"https://www.youtube.com/@osancouncil"},
  {label:"페이스북",url:"https://www.facebook.com/osancouncil0415/"},
  {label:"인스타그램",url:"https://www.instagram.com/osan_council/"},
];

function identity(person:typeof people[number]) {
  return person.name+" "+(person.role==="시의회" ? "시의원" : person.role);
}

// Choosing a member selects that person's channels only. The council's
// press releases and minutes do not establish that an individual spoke.
export function CivicPeople({role,today}:{role:string;today:string}) {
  const [name,setName]=useState("");
  const available=people.filter(p=>duringTerm(p.role,today) && (role==="전체" || role===p.role));
  if (!available.length) return null;
  const member=available.length===1 ? available[0] : available.find(p=>p.name===name);
  const councilView=role==="시의회";
  const owner=member ? identity(member) : "오산시의회";
  const channels=member?.channels ?? (councilView ? institution : []);
  const profile=member?.profile ?? (councilView ? council[0].source : null);
  return <section className="civic-people" aria-label="인물별 소개와 SNS">
    {available.length>1 ? <label>
      <b>{councilView ? "시의원 SNS" : "인물별 SNS"}</b>
      <select value={member?.name ?? ""} onChange={e=>setName(e.target.value)}>
        <option value="">{councilView ? "시의회 공식 채널" : "선택하기 · "+available.length+"명"}</option>
        {available.map(p=><option key={p.name} value={p.name}>{identity(p)}</option>)}
      </select>
    </label> : <b>{owner} SNS</b>}
    {profile && <div className="civic-channels" role="group" aria-label={owner+" 소개와 SNS"}>
      <a href={profile} aria-label={owner+(member ? " 공식 소개" : " 의원 명단")} target="_blank" rel="noopener noreferrer">
        {member ? "소개" : "의원 명단"} ↗
      </a>
      {channels.map(channel=><a key={channel.url} href={channel.url} target="_blank" rel="noopener noreferrer"
        aria-label={owner+" "+channel.label}>{channel.label} ↗</a>)}
    </div>}
  </section>;
}
