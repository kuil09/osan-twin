"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";
import { useMarketView } from "./useMarketView";
import { destinationHref } from "@/lib/format";
import { areas, asOf, buildings, facilities, streetHint, shopCount, shopGroups, type Building, type Facility, type Location } from "./guide";
import { MarketMap } from "./MarketMap";
import s from "./market.module.css";

const tabs = [["lanes", "골목별"],["shops","전체 점포"],["visit","주차·편의시설"]];
const total = shopCount(buildings);
function Directions({ name, point }: {name:string;point:Location}) {
  return <a className={s.directions} href={destinationHref(name,point.lat,point.lon)}
    target="_blank" rel="noopener noreferrer">길찾기 ↗</a>;
}

function VisitDetails({ place }: { place:Facility }) {
  return <>
    <div className={s.heading}>
      <div>
        <h2>{place.name}</h2>
        <span>{place.address}</span>
      </div>
      <Directions name={place.name+" "+place.address} point={place}/>
    </div>
    <p>{place.access}</p>
    <p>{place.description}</p>
    {place.toilet && <p className={s.wc}><b>화장실</b>{place.toilet}</p>}
    {place.phone && <a className={s.phone} href={"tel:"+place.phone}>센터에 전화하기 · {place.phone}</a>}
  </>;
}

function AddressDetails({ building, shop }: { building:Building; shop?:string }) {
  const list = [...building.shops].sort((a,b)=>Number(b.name===shop)-Number(a.name===shop));
  return <>
    <div className={s.heading}>
      <div>
        <h2>{building.address}</h2>
        <span>온누리 가맹점 {list.length}곳 · 건물 위치 기준</span>
      </div>
      <Directions name={"오산시 "+building.address} point={building}/>
    </div>
    <p className={s.blockHint}>{streetHint(building)}</p>
    <ul className={s.tenants}>
      {list.map(u=><li key={u.name} data-current={shop===u.name || undefined}>
        <strong>{u.name}</strong>
        <span>{u.item}{u.unit && " · "+u.unit}</span>
      </li>)}
    </ul>
    <small className={s.info}>{asOf} 기준 · 가게마다 영업시간과 쉬는 날이 달라요.</small>
  </>;
}

function VisitList({ choose }: { choose:(id:string)=>void }) {
  return <>
    {facilities.map(f=>
      <button key={f.id} data-return-key={f.id} className={s.row} type="button" onClick={()=>choose(f.id)}>
        <span className={s.placeCode}>{f.symbol}</span>
        <span><strong>{f.name}{f.toilet && <em>화장실</em>}</strong>
          <small>{f.id.startsWith("bus") ? f.address.split(" · ")[1]+" · "+f.access : f.access}</small></span>
        <span className={s.arrow} aria-hidden="true">›</span>
      </button>
    )}
    <p className={s.info}>오산역 1번 출구에서 중원사거리 쪽으로 걸으면 시장까지 약 10~15분 걸려요.</p>
  </>;
}

export function MarketGuide() {
  const {view,group,setGroup,large,setLarge,list,navigate,back,backTitle} = useMarketView();
  const {area,building,facility,tab,shop} = view;
  const matching = useMemo(()=>{
    const local = area ? buildings.filter(b=>b.lane===area.id) : buildings;
    return !group ? local : local.map(b=>({...b, shops:b.shops.filter(u=>u.group===group)})).filter(b=>b.shops.length);
  }, [area,group]);
  return <main className={s.guide} data-large={large || undefined}
    onKeyDown={e=>{
      if (e.key==="Escape") {
        if (large) setLarge(false);
        else if (backTitle) back();
      }
    }}>
    <header className={s.header}>
      <Image src="/clay/market.png" width={48} height={48} alt="" priority/>
      <h1>오산오색시장 <span>골목 지도</span></h1>
      <Link prefetch={false} href="/#site-osaek-market" aria-label="장날·영업시간 · 오색시장 상세로 돌아가기">장날·영업시간 ›</Link>
    </header>
    <div className={s.layout}>
      <MarketMap lane={area?.id} facility={facility} building={building}
        visit={tab==="visit"} matching={matching} choose={navigate}/>
      <section className={s.directory} aria-label="오색시장 가게와 방문 안내">
        <div className={s.tabs}>
          {tabs.map(([id,title])=>
            <button key={id} type="button" aria-pressed={id===tab}
              onClick={()=>navigate(id)}>{title}</button>)}
          <button type="button" className={s.expand} aria-label={large?"목록 크게 보기":"지도 크게 보기"}
            aria-expanded={large} onClick={()=>setLarge(v=>!v)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M5 15L12 8L19 15" stroke="currentColor" strokeWidth="2.5" fill="none"
                strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>
        {backTitle && <button type="button" className={s.back} onClick={back}>
          ‹ {backTitle}
        </button>}
        <div className={s.list} tabIndex={-1} ref={list} aria-label="선택한 구역 안내">
          {facility ? <VisitDetails place={facility}/> : building ? <AddressDetails building={building} shop={shop}/> :
           tab==="visit" ? <VisitList choose={navigate}/> :
           area || tab==="shops" ? <>
            <div className={s.heading}>
              <h2 style={{ color:area?.tone }}>{area?.name || "전체 점포"}</h2>
              <span>{area && area.id!=="edge" && area.road+" · "}온누리 {shopCount(matching)}곳</span>
            </div>
            {area && <p className={s.note}>{area.note}</p>}
            <div className={s.filters} role="group" aria-label="품목 선택">
              {["",...shopGroups].map(g=>
                <button key={g} aria-pressed={group===g} type="button" onClick={()=>setGroup(g)}>{g || "전체"}</button>)}
            </div>
            {!matching.length && <p>이 골목에 등록된 {group} 점포가 없어요. 다른 품목을 골라 보세요.</p>}
            {matching.map(b=>b.shops.map(u=>
              <button key={b.id+u.name} data-return-key={b.id+"/"+u.name} className={s.shop} type="button" onClick={()=>navigate(b.id,u.name)}>
                <span><strong>{u.name}</strong><small>{u.item}</small></span>
                <span>{b.address}</span><span className={s.arrow} aria-hidden="true">›</span>
              </button>))}
            <small className={s.info}>온누리 가맹점 · {asOf} 기준</small>
          </> : <>
            <div className={s.intro}><h2>다섯 골목 둘러보기</h2><span>온누리 {total}곳</span></div>
            {areas.map(a=><button key={a.id} data-return-key={a.id} className={s.row} type="button" onClick={()=>navigate(a.id)}>
              <span className={s.swatch} style={{background:a.tone}}/>
              <span><strong>{a.name}</strong><small>{a.theme}</small></span>
              <span className={s.count}>{shopCount(buildings.filter(b=>b.lane===a.id))}곳</span>
              <span className={s.arrow} aria-hidden="true">›</span>
            </button>)}
            <small className={s.info}>온누리 가맹점 · {asOf} 기준<br/>도로명에 따라 골목을 나눴어요. 지도를 확대하면 건물번호가 보여요.</small>
          </>}
        </div>
      </section>
    </div>
  </main>;
}
