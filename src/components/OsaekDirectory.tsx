"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { clayIcon } from "@/lib/clay-icons";
import { destinationHref, haversineM } from "@/lib/format";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { PAY_REVIEW_DAYS, type PayFeed, type RegisteredStore } from "@/lib/live/osaek-directory";
import { findOsaekPay, osaekPayDirectory, osaekPayUrl } from "@/lib/osaek-pay";
import {
  chooseStore, filterStores, indexStores, industryLabel, initialFilter, pageSize,
  payCategories, payCategory, payIcon, payKey, type IndexedStore, type PayChoice, type PayFilter,
} from "@/lib/osaek-search";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { canShareRow, sharedStreet } from "@/lib/share-eligibility";
import { SharePlace } from "./SharePlace";
import pay from "./osaek-pay.module.css";
import styles from "./osaek-directory.module.css";

type Directory = PayFeed & {validUntil?:number;stale:boolean;archived?:boolean;shareThrough?:string};
type Props = {
  home:{lat:number;lon:number}|null;
  choice?:PayChoice;
  refreshChoice:(value:PayChoice)=>void;
  sharedId?:string;
  view:{load:()=>PayFilter|undefined;save:(filter:PayFilter)=>void};
  linked?:{visit:()=>void; label:string};
  choose:(choice:PayChoice,matcher:typeof findOsaekPay)=>void;
};
const endpoint="/api/osaek-pay";
const refreshedBy=(feed:Directory)=>Date.parse(feed.asOf+"T00:00:00+09:00")+DAY_MS;
const displayDate=(day:string)=>day.replaceAll("-",".");
let lastFeed:Directory|undefined;

function usable(feed?:Directory|null):feed is Directory {
  if (!feed || !Array.isArray(feed.items) || !feed.items.length) return false;
  if (feed.validUntil!=null && feed.validUntil<=Date.now()) return false;
  const age=(Date.parse(seoulDay(new Date()).date)-Date.parse(feed.asOf))/DAY_MS;
  return age>=0 && age<=PAY_REVIEW_DAYS;
}

function useDirectory() {
  // Keep the last public response in memory so Back can restore both scroll
  // and keyboard focus before first paint. Never store home, terms or filters.
  const [feed,setFeed]=useState(()=>usable(lastFeed) ? lastFeed : undefined);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>pollJson<Directory>(endpoint,6*60*60_000,data=>{
    const valid=usable(data);
    setFailed(!valid);
    if (valid) lastFeed=data;
    setFeed(usable(lastFeed) ? lastFeed : undefined);
  },300_000, data=>!usable(data) || data.stale,refreshedBy,12_000,()=>setFeed(undefined)),[attempt]);
  const retry=()=>{
    invalidateJson(endpoint);
    setFailed(false);
    setAttempt(n=>n+1);
  };
  return {feed,failed,retry};
}

function distanceLabel(metres?:number) {
  if (metres==null) return "";
  return metres<10 ? "10m 이내" : metres<995 ? Math.round(metres/10)*10+"m" : (metres/1000).toFixed(1)+"km";
}

function StoreRow({row,open}:{row:IndexedStore;open:(row:IndexedStore)=>void}) {
  const {shop,category,distance}=row;
  const type=industryLabel(shop.industry);
  return <li>
    <button type="button" className={styles.row} data-entry={payKey(shop)}
      onClick={event=>{event.currentTarget.focus({preventScroll:true});open(row)}}>
      <Image unoptimized alt="" width={36} height={36} src={clayIcon(payIcon(category,shop.industry))}/>
      <span className={styles.identity}>
        <strong>{shop.name}</strong>
        <span>{[type,shop.legal].filter(Boolean).join(" · ")}</span>
        <span>{shop.address}</span>
      </span>
      <span className={styles.distance}>{shop.point ? (shop.point.complex && distance!=null ? "약 " : "")+distanceLabel(distance) : "주소만"}</span>
      <span className={styles.arrow} aria-hidden="true">›</span>
    </button>
  </li>;
}

function Official({shop}:{shop?:RegisteredStore}) {
  return <a href={shop ? osaekPayUrl(shop) : osaekPayDirectory} target="_blank" rel="noreferrer">
    {shop ? "시청에서 가맹 확인" : "시청 조회"} <span aria-hidden="true">↗</span>
  </a>;
}

function Details({choice,rows,open,linked,through}:{choice:PayChoice;through?:string;linked?:Props["linked"];rows:IndexedStore[];open:(row:IndexedStore)=>void}) {
  const {shop,distance}=choice.focus;
  const {point}=shop;
  const current=rows.find(row=>row.shop.name===shop.name && row.shop.address===shop.address);
  const shareAddress=current && canShareRow(through,current.shop) && sharedStreet(current.shop.address);
  const [copied,copyState]=useState<"done"|"manual">();
  const [all,showAll]=useState(false);
  const street="경기도 오산시 "+shop.address;
  const same=rows.filter(row=>row.shop.address===shop.address && payKey(row.shop)!==payKey(shop));
  const copy=async()=>{
    try {
      await navigator.clipboard.writeText(street);
      copyState("done");
    } catch {copyState("manual")}
  };
  const group=payCategory(shop.industry);
  const industry=industryLabel(shop.industry);
  return <article className={styles.detail} aria-label="오색전 사용처">
    <header className={styles.head}>
      <Image unoptimized alt="" width={48} height={48} src={clayIcon(payIcon(group,shop.industry))}/>
      <div>
        <div className={styles.kicker}>
          <span className={pay.card} aria-hidden="true"/>
          {["오색전 가맹점",industry].filter(Boolean).join(" · ")}
        </div>
        <h2>{shop.name}</h2>
      </div>
    </header>
    <div className={styles.address}>{street}{shop.legal && " ("+shop.legal+")"}</div>
    {(distance!=null || !point || point.complex) && <div className={styles.notes}>
      {[point?.complex && point.complex+" 단지 대표 위치",distance!=null && "집에서 직선 "+(point?.complex ? "약 " : "")+distanceLabel(distance),
        !point && "위치는 주소로만 안내해요."].filter(Boolean).join(" · ")}
    </div>}
    <div className={styles.actions}>
      {point && <a data-directions="" aria-haspopup="dialog" data-address={street}
        data-precision={point.complex ? "단지 대표 위치" : "건물 위치"} href={destinationHref(point.complex ?? shop.name,point.lat,point.lon)} target="_blank" rel="noreferrer">
        {point.complex ? "단지까지 길찾기" : "길찾기"} <span aria-hidden="true">↗</span>
      </a>}
      <button type="button" onClick={copy}>{copied==="done" ? "주소 복사 완료" : "주소 복사"}</button>
    </div>
    {shareAddress && <SharePlace kind="pay" id={payKey(shop)} name={shop.name} address={shareAddress}
      category="오색전 가맹점" asOf={choice.day} facts={[
        ...(industry ? [{label:"업종",value:industry}] : []),
        ...(!point || point.complex ? [{label:"위치",value:point ? "단지 대표 위치 기준" : "주소로만 안내"}] : []),
        {label:"결제",value:"방문 전 오색전 사용 가능 여부 확인"},
      ]}/>}
    {linked && <button type="button" className={styles.linked} onClick={linked.visit}>{linked.label} ›</button>}
    {copied==="manual" && <label className={styles.manual}>길게 누르거나 선택해서 복사하세요.
      <input aria-label="복사할 주소" readOnly value={street} onFocus={e=>e.target.select()}/>
    </label>}
    <div className={styles.source}>
      <time dateTime={choice.day}>경기도 {displayDate(choice.day)} 조회</time>
      <Official shop={shop}/>
    </div>
    <p className={styles.notes}>방문 전 이 지점에서 오색전으로 결제할 수 있는지 확인하세요.</p>
    {shop.multiple && <p className={styles.notes}>이 주소의 같은 상호로 등록된 가맹점을 묶었어요.</p>}
    {!!same.length && <section aria-label="같은 주소의 가맹점">
      <h3>같은 주소의 다른 가맹점 <span>{same.length}</span></h3>
      <ul>{same.slice(0,all ? undefined : 4).map(row=><StoreRow key={payKey(row.shop)} row={row} open={open}/>)}</ul>
      {!all && same.length>4 && <button className={styles.more} type="button" onClick={()=>showAll(true)}>
        이 주소의 가맹점 {same.length-4}곳 더 보기
      </button>}
    </section>}
  </article>;
}

function Criteria({home,filter,update,rows}:{home:boolean;filter:PayFilter;update:(data:Partial<PayFilter>)=>void;rows:IndexedStore[]}) {
  const areas=useMemo(()=>{
    const names=(labels:(string|undefined)[])=>[...new Set(labels.filter((s):s is string=>!!s))].sort((a,b)=>a.localeCompare(b,"ko"));
    return {district:names(rows.map(row=>row.shop.point?.dong)),legal:names(rows.map(row=>row.shop.legal))};
  },[rows]);
  return <div role="search" aria-label="오색전 가맹점 찾기" className={styles.filters}>
    <div className={styles.search}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.3" aria-hidden="true">
        <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6" strokeLinecap="round"/>
      </svg>
      <input type="search" value={filter.text} maxLength={72} aria-label="가게 이름, 업종, 도로명" placeholder="가게 이름, 업종, 도로명"
        autoComplete="off" spellCheck={false} enterKeyHint="search"
        onChange={e=>update({text:e.target.value})} onKeyDown={e=>{
          if (e.nativeEvent.isComposing) return;
          if (e.key==="Enter") e.currentTarget.blur();
          if (e.key==="Escape" && filter.text) {e.preventDefault();update({text:""})}
        }}/>
      {filter.text && <button type="button" aria-label="입력 지우기" onClick={e=>{
        e.currentTarget.parentElement?.querySelector("input")?.focus();
        update({text:""});
      }}>×</button>}
    </div>
    <div className={styles.selects}>
      <select value={filter.area} aria-label="동네 선택" onChange={e=>update({area:e.target.value})}>
        <option value="">동네 전체</option>
        <optgroup label="행정동">{areas.district.map(a=><option value={a} key={a}>{a}</option>)}</optgroup>
        <optgroup label="주소의 동">{areas.legal.map(a=><option value={"legal:"+a} key={a}>{a}</option>)}</optgroup>
      </select>
      <select value={filter.category} aria-label="업종 선택" onChange={e=>update({category:e.target.value})}>
        <option value="">업종 전체</option>
        {payCategories.map(c=><option key={c}>{c}</option>)}
      </select>
      {home && <button type="button" aria-pressed={filter.near} aria-label="우리집 반경 1km" onClick={()=>update({near:!filter.near})}>
        집 1km
      </button>}
    </div>
  </div>;
}

export default function OsaekDirectory({home,choice,refreshChoice,view,choose,linked,sharedId}:Props) {
  const {feed,retry,failed}=useDirectory();
  const [filter,setFilter]=useState<PayFilter>(()=>view.load() ?? initialFilter);
  useEffect(()=>view.save(filter),[view,filter]);
  const lat=home?.lat,lon=home?.lon;
  const rows=useMemo(()=>indexStores(feed?.items ?? [],lat!=null && lon!=null ?
    point=>haversineM(lat,lon,point.lat,point.lon) : undefined),[feed,lat,lon]);
  const matches=useMemo(()=>filterStores(rows,filter),[rows,filter]);
  const [dismissed,dismiss]=useState<string>();
  const incoming=sharedId && sharedId!==dismissed && !choice;
  // A shared store may be outside a saved filter or beyond the current page.
  const target=incoming && feed ? rows.find(row=>
    payKey(row.shop)===sharedId && canShareRow(feed.shareThrough,row.shop)) : undefined;
  useEffect(()=>{
    if (!sharedId || !target || !feed) return;
    // Consume the link once, even if Back restores the original pay panel.
    // A discarded Strict Mode mount must not create a second history entry.
    let active=true;
    queueMicrotask(()=>{
      if (!active) return;
      dismiss(sharedId);
      choose(chooseStore(target,rows,feed.asOf,haversineM),findOsaekPay);
    });
    return ()=>{active=false};
  },[sharedId,target,feed,rows,choose]);
  // A selection restored with Back can still refer to a previous directory.
  // Replace the map labels and the detail in place, without a history push.
  const selected=choice && rows.find(row=>payKey(row.shop)===payKey(choice.focus.shop));
  useEffect(()=>{
    if (!choice) return;
    if (!feed || !selected) {
      if (!choice.awaitingCheck) refreshChoice({...choice,labels:[],awaitingCheck:true});
    } else if (choice.awaitingCheck || choice.day!==feed.asOf || selected.shop!==choice.focus.shop) {
      refreshChoice(chooseStore(selected,matches,feed.asOf,haversineM));
    }
  },[choice,feed,selected,matches,refreshChoice]);
  const open=(row:IndexedStore)=>{
    if (feed) choose(chooseStore(row,matches,feed.asOf,haversineM),findOsaekPay);
  };
  if (choice && (!feed || !selected || choice.awaitingCheck || selected.shop!==choice.focus.shop)) {
    return <section className={styles.directory} aria-label="오색전 가맹점">
      <h2>{choice.focus.shop.name}</h2>
      <p role="status">{feed && !selected ? "현재 명부에 같은 상호와 주소가 없어요. 결제 전 매장에 확인하세요." :
        failed ? "가맹 여부를 다시 확인하지 못했어요." : "가맹점 명부를 확인하고 있어요."}</p>
      {failed && <button type="button" className={styles.more} onClick={retry}>다시 시도</button>}
      <Official/>
    </section>;
  }
  if (choice) return <Details key={payKey(choice.focus.shop)} linked={linked} choice={choice} rows={rows} open={open} through={feed?.shareThrough}/>;
  if (incoming && feed) return <section className={styles.directory} aria-label="오색전 가맹점">
    <h2>오색전 가맹점</h2>
    <p role="status">{target ? "공유받은 가맹점을 여는 중이에요." : "공유받은 가맹점을 현재 명부에서 확인할 수 없어요."}</p>
    <button type="button" className={styles.more} onClick={()=>dismiss(sharedId)}>오색전 가맹점 목록으로</button>
  </section>;
  const narrowed=!!(filter.area || filter.category || filter.text || filter.near);
  const update=(change:Partial<PayFilter>)=>setFilter(prev=>({...prev,...change,limit:pageSize}));
  const ordering=filter.text.trim() ? "이름 일치순" : home ? "집에서 가까운 순 · 직선" : "가나다순";
  return <section className={styles.directory} aria-label="오색전 가맹점">
    <header className={styles.head}>
      <span className={pay.card} aria-hidden="true"/>
      <h2>오색전 가맹점</h2>
      <Official/>
    </header>
    {failed && !feed ? <div className={styles.empty} role="alert">
      <strong>가맹점 목록을 열 수 없어요.</strong>
      <p>다시 시도하거나 오산시청에서 가맹점을 찾아보세요.</p>
      <button type="button" onClick={retry}>다시 시도</button>
    </div> : !feed ? <p className={styles.wait} role="status">오산시 가맹점을 불러오고 있어요.</p> :
      <>
        <div className={styles.stamp} role="note">
          <time dateTime={feed.asOf}>경기도 {displayDate(feed.asOf)} 조회</time>
          {feed.stale || failed || feed.asOf!==seoulDay(new Date()).date ?
            <span>새 목록을 받지 못해 이전 조회 결과를 보여드려요.</span> :
            <span>결제 전 매장에 확인하세요.</span>}
        </div>
        <Criteria home={!!home} filter={filter} update={update} rows={rows}/>
        <div className={styles.count}>
          <span role="status" aria-atomic="true"><b>{matches.length.toLocaleString("ko-KR")}곳</b>
            {!!matches.length && <span>{ordering}</span>}
          </span>
          {narrowed && <button type="button" onClick={()=>setFilter(initialFilter)}>초기화</button>}
        </div>
        {!matches.length ? <div className={styles.empty}>
          <strong>조건에 맞는 가맹점이 없어요.</strong>
          <p>{filter.near ? "1km 조건을 풀고 조금 더 멀리 찾아보세요." : "상호의 일부나 도로명으로 다시 찾아보세요."}</p>
          {filter.near && <button type="button" onClick={()=>update({near:false})}>1km 조건 해제</button>}
        </div> : <>
          <ul>{matches.slice(0,filter.limit).map(row=><StoreRow key={payKey(row.shop)} row={row} open={open}/>)}</ul>
          {matches.length>filter.limit && <button className={styles.more} type="button" onClick={()=>{
            setFilter({...filter,limit:filter.limit+pageSize});
          }}>{Math.min(matches.length-filter.limit,pageSize)}곳 더 보기</button>}
        </>}
      </>}
    <footer className={styles.footer}>
      <p>가맹 등록 정보로, 영업시간과 온누리상품권 사용 여부는 별개예요.</p>
      <a href="https://www.osan.go.kr/money/front/main.do" target="_blank" rel="noreferrer">오색전 충전·이용 안내 ↗</a>
    </footer>
  </section>;
}
