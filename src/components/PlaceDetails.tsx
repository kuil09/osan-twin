import Image from "next/image";
import { distanceText, paragraphs, priceRows, roadAddress, type Price } from "@/lib/place-format";
import type { NearbyPlace } from "./HomeApp";
import { FacilityDetails, hasFacilityDetails } from "./FacilityDetails";
import { OpeningHours, useLocalClock } from "./OpeningHours";
import { seoulDay, DAY_MS } from "@/lib/service-day";
import { isDining } from "@/lib/public-exposure";
import "./places.css";

export function PriceTable({offers, unit, asOf}: {offers:Price[]; unit?:string; asOf?:string}) {
  return <div className="price-table">
    <dl className="detail-facts" aria-label={unit ? unit + " 요금" : "가격표"}>
      {offers.map(({service,price},i)=><div key={service+i}><dt>{service}</dt><dd>{price}</dd></div>)}
    </dl>
    {asOf && <small>{unit && unit + " 요금 · "}{asOf.replaceAll("-",".")} 기준</small>}
  </div>;
}

export function CatalogPrice({text,date}:{text:string;date?:string}) {
  const [category,address,...offers] = text.split(" · ");
  const prices = priceRows(offers.join(" · "));
  return <>
    <span className="small muted">{category} · {roadAddress(address)}</span>
    {prices.length ? <PriceTable offers={prices} asOf={date}/> : <>
      {offers.map((s,i)=><span key={i}>{s}</span>)}
      {date && <small>{date} 기준</small>}
    </>}
  </>;
}

export function VisitLink({name,lat,lon,children="길찾기"}:{
  name:string;lat:number|null;lon:number|null;children?:string;
}) {
  if (lat == null || lon == null) return null;
  return <a target="_blank" rel="noopener noreferrer" href={"https://map.kakao.com/link/to/" + encodeURIComponent(name) + "," + lat + "," + lon}>{children} ↗</a>;
}

export function MarketDays() {
  const now = useLocalClock();
  const opening = Array.from({length:8},(_,i) => seoulDay(new Date(now.getTime()+i*DAY_MS)))
    .find(d => [3,8,13,18,23,28].includes(d.dayOfMonth))!;
  return <section className="market-days">
    <h3>{opening.date === seoulDay(now).date ? "오늘은 오일장이 열려요" :
      "다음 장날은 " + opening.month+"월 "+opening.dayOfMonth+"일("+opening.name+")이에요"}</h3>
    <p>매월 3·8·13·18·23·28일에 오일장이 열립니다. 상설 점포는 장날이 아닌 날에도 이용할 수 있어요.</p>
    <div className="visit-actions">
      <VisitLink name="오산오색시장 고객지원센터" lat={37.15095} lon={127.07083}>고객지원센터 길찾기</VisitLink>
      <a href="https://pf.kakao.com/_xfqIxlG" target="_blank" rel="noopener noreferrer">오색시장 소식 ↗</a>
    </div>
  </section>;
}

export function PlaceDetails({place,icon}:{place:NearbyPlace;icon:string}) {
  const {profile} = place;
  const city = hasFacilityDetails(place.name);
  const bits = [profile?.category, profile?.designation, place.child_ok && "아이 동반 가능"].filter(Boolean);
  const description = profile?.description ?? paragraphs(place.summary);
  return <section className="place-details" aria-label={place.name}>
    <div className="place-head">
      <Image src={icon} width={44} height={44} alt="" unoptimized />
      <div>
        <h2>{place.name}</h2>
        {place.dist_m != null && <small>집에서 직선 {distanceText(place.dist_m)}</small>}
      </div>
    </div>
    {bits.length>0 && <p className="place-bits">{bits.join(" · ")}</p>}
    <OpeningHours key={place.id} place={place} />
    {!!profile?.prices.length && <PriceTable offers={profile.prices} asOf={profile.asOf} unit={profile.priceUnit}/>}
    {description.map((line,i)=><p key={i}>{line}</p>)}
    {place.addr && <address>{roadAddress(place.addr)}</address>}
    <div className="visit-actions">
      {place.tel && !city && <a href={"tel:"+place.tel}>전화 {place.tel}</a>}
      <VisitLink name={place.name} lat={place.lat} lon={place.lon}/>
    </div>
    {city && <FacilityDetails name={place.name}/>}
  </section>;
}

export function ShopList({items, onOpen}:{items:NearbyPlace[];onOpen:(place:NearbyPlace)=>void}) {
  if (!items.length) return null;
  return <details className="shop-list">
    <summary>동네 가게와 음식점</summary>
    {[false,true].map(food => {
      const group = items.filter(item=>isDining(item)===food);
      if (!group.length) return null;
      return <section key={Number(food)}>
        <h3>{food ? "음식점" : "생활 서비스"} <small>집에서 가까운 순</small></h3>
        {group.map(item=><button type="button" className="health-row" key={item.id} onClick={()=>onOpen(item)}>
          <span><b>{item.name}</b><small>{item.activity?.text || item.profile?.category || item.hours_text}</small></span>
          <span>{distanceText(item.dist_m)}</span>
        </button>)}
      </section>;
    })}
  </details>;
}
