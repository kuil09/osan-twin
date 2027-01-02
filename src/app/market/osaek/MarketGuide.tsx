"use client";

import { SharePlace } from "@/components/SharePlace";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";
import { useMarketView } from "./useMarketView";
import { destinationHref } from "@/lib/format";
import parking from "../../../lib/map/parking.json";
import { areas, asOf, buildings, facilities, streetHint, shopCount, shopGroups, type Building, type Facility, type Location, type Shop } from "./guide";
import { MarketMap } from "./MarketMap";
import s from "./market.module.css";

const tabs = [["lanes", "골목별"],["shops","전체 점포"],["visit","주차·편의시설"]];
const total = shopCount(buildings);
const OsaekPay = dynamic(() => import("@/components/OsaekPay"), { ssr: false });

function ViewIcon({list}:{list:boolean}) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    {list ? <path d="M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13"/> :
      <path d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3V5Zm7-3v17m6-14v17"/>}
  </svg>;
}

function Directions({ name, point, building }: {name:string;point:Location & {address:string};building?:boolean}) {
  return <a className={s.directions} data-directions="" aria-haspopup="dialog" data-address={"경기도 오산시 "+point.address}
    data-precision={building ? "건물 위치" : undefined} href={destinationHref(name,point.lat,point.lon)}
    target="_blank" rel="noopener noreferrer">길찾기 ↗</a>;
}

function visitCard(place: Facility) {
  const access = {label:"찾는 길",value:place.access};
  const lot = parking.rows.find(row=>row.name==="오색시장 "+place.name);
  if (lot) return {category:"오색시장 공영주차장",asOf:lot.referenceDate,facts:[
    access,
    {label:"규모",value:lot.spaces+"면 · "+lot.hours+" 운영"},
    {label:"요금",value:lot.free},
  ]};
  if (place.id==="center") return {category:"오색시장 이용 안내",facts:[
    access,
    {label:"편의시설",value:"수유실 · 쉼터"},
    {label:"대여",value:"카트 · 휠체어는 센터에 문의"},
  ]};
  const route = place.id==="bus-south" ? "오산역 방면 승차 · 행선지 확인" :
    place.id==="bus-north" ? "오산역에서 출발해 중원사거리 지나 하차" : "";
  return {category:"오색시장 교통",facts:[access,...(route ? [{label:"33번",value:route}] : [])]};
}

function VisitDetails({ place }: { place:Facility }) {
  return <>
    <div className={s.heading}>
      <div>
        <h2>{place.name}</h2>
        <span>{place.address}</span>
      </div>
      <Directions name={place.name} point={place}/>
    </div>
    <p>{place.access}</p>
    <SharePlace kind="visit" id={place.id} name={place.name} address={place.address} {...visitCard(place)}/>
    <p>{place.description}</p>
    {place.toilet && <p className={s.wc}><b>화장실</b>{place.toilet}</p>}
    {place.phone && <a className={s.phone} href={"tel:"+place.phone}>센터에 전화하기 · {place.phone}</a>}
  </>;
}

type ChooseShop = (id:string, name:string)=>void;

function ShopRow({ building, shop, choose, tenant }: { building:Building; shop:Shop; choose:ChooseShop; tenant?:boolean }) {
  return <button data-return-key={building.id+"/"+shop.name} className={s.shop} type="button"
    onClick={()=>choose(building.id,shop.name)}>
    <span><strong>{shop.name}</strong><small>{shop.item}{tenant && shop.unit && " · "+shop.unit}</small></span>
    {!tenant && <span>{building.address}</span>}
    <span className={s.arrow} aria-hidden="true">›</span>
  </button>;
}

function AddressDetails({ building, shop, choose }: { building:Building; shop?:string; choose:ChooseShop }) {
  const chosen = building.shops.find(u=>u.name===shop);
  const others = building.shops.filter(u=>u!==chosen);
  return <>
    <div className={s.heading}>
      <div>
        <h2>{chosen?.name ?? building.address}</h2>
        {chosen ?
          <span><b>{building.address}</b>{chosen.unit && " · "+chosen.unit} · {chosen.item}</span> :
          <span>온누리 가맹점 {others.length}곳 · 건물 위치 기준</span>}
      </div>
      <Directions name={chosen?.name ?? "오산시 "+building.address} point={building} building/>
    </div>
    <p className={s.blockHint}>{streetHint(building)}</p>
    {chosen && <SharePlace kind="market" id={building.id+"/"+chosen.name} name={chosen.name} address={["오산오색시장",building.address,chosen.unit].filter(Boolean).join(" · ")}
      category="오색시장 점포" asOf={asOf.replaceAll(".", "-")} facts={[
        {label:"품목",value:chosen.item},
        {label:"골목",value:streetHint(building)},
        {label:"등록",value:"온누리상품권 가맹점"},
      ]}/>}
    {chosen && <OsaekPay name={chosen.name} address={[building.address, chosen.unit].filter(Boolean).join(", ")}/>}
    {chosen && others.length>0 && <h3 className={s.others}>같은 건물의 다른 가게 {others.length}곳</h3>}
    {others.length>0 && <ul className={s.tenants}>
      {others.map(u=><li key={u.name}>
        <ShopRow tenant building={building} shop={u} choose={choose}/>
      </li>)}
    </ul>}
    <small className={s.info}>온누리 가맹점 · {asOf} 기준<br/>
      {chosen && "길찾기는 건물 위치를 안내해요. "}가게마다 영업시간과 쉬는 날이 달라요.</small>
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

export function MarketGuide({shared}:{shared?:string}) {
  const {view,group,setGroup,large,setLarge,toggleMap,list,navigate,back,backTitle} = useMarketView(shared);
  const {area,building,facility,tab,shop} = view;
  const catalog = !building && !facility && (!!area || tab==="shops");
  const matching = useMemo(()=>{
    const local = area ? buildings.filter(b=>b.lane===area.id) : buildings;
    return !group ? local : local.map(b=>({...b, shops:b.shops.filter(u=>u.group===group)})).filter(b=>b.shops.length);
  }, [area,group]);
  const count = shopCount(matching);
  return <main className={s.guide} data-large={large || undefined} data-catalog={catalog || undefined}
    data-detail={!!(building || facility) || undefined}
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
        visit={tab==="visit"} expanded={large} matching={matching} choose={navigate}/>
      <section className={s.directory} aria-label="오색시장 가게와 방문 안내">
        <div className={s.tabs}>
          {tabs.map(([id,title])=>
            <button key={id} type="button" aria-pressed={id===tab}
              onClick={()=>navigate(id)}>{title}</button>)}
          {!catalog && <button type="button" className={s.expand} aria-label={large?"목록 크게 보기":"지도 크게 보기"}
            aria-expanded={large} onClick={toggleMap}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M5 15L12 8L19 15" stroke="currentColor" strokeWidth="2.5" fill="none"
                strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>}
        </div>
        {catalog ? <>
          <div className={s.catalogBar}>
            {backTitle && <button type="button" className={s.previous} aria-label={"‹ "+backTitle} onClick={back}>
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
                strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7"/></svg>
            </button>}
            <div className={s.catalogTitle} aria-live="polite" aria-atomic="true">
              {area ? <>
                <h2 style={{color:area.tone}}>{area.name}</h2>
                <span>{area.id!=="edge" && area.road+" · "}{group || "온누리"} {count}곳</span>
              </> : <h2>{group || "온누리 가맹점"} {count}곳</h2>}
            </div>
            <button type="button" className={s.viewToggle} aria-expanded={large}
              onClick={toggleMap}>
              <ViewIcon list={large}/>{large?"가게 목록":"지도 보기"}
            </button>
          </div>
          {area && <p className={s.laneNote}>{area.note}</p>}
        </> : backTitle && <button type="button" className={s.back} onClick={back}>
          ‹ {backTitle}
        </button>}
        <div className={s.list} tabIndex={-1} ref={list} aria-label="선택한 구역 안내">
          {facility ? <VisitDetails place={facility}/> : building ? <AddressDetails building={building} shop={shop} choose={navigate}/> :
           tab==="visit" ? <VisitList choose={navigate}/> :
           catalog ? <>
            <div className={s.filters} role="group" aria-label="품목 선택">
              {["",...shopGroups].map(g=>
                <button key={g} aria-pressed={group===g} type="button" onClick={()=>{setGroup(g);list.current?.scrollTo(0,0);}}>{g || "전체"}</button>)}
            </div>
            {!matching.length && <p>이 골목에 등록된 {group} 점포가 없어요. 다른 품목을 골라 보세요.</p>}
            {matching.map(b=>b.shops.map(u=>
              <ShopRow key={b.id+u.name} building={b} shop={u} choose={navigate}/>))}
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
