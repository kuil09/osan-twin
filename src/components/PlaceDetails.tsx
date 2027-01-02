import { AroundFacility,type ShowService } from "./ServiceLinks";
import { SharePlace } from "./SharePlace";
import { nearbyShare } from "@/lib/share-visit";
import type { PlaceVideo } from "@/lib/map/post-label";
import { VenueVideos } from "./PlaceVideos";
import { destinationHref } from "@/lib/format";
import dynamic from "next/dynamic";
import Image from "next/image";
import { distanceText, paragraphs, priceRows, roadAddress, type Price } from "@/lib/place-format";
import type { NearbyPlace } from "./HomeApp";
import { FacilityDetails, hasFacilityDetails } from "./FacilityDetails";
import { OpeningHours, useLocalClock, useOpeningSchedule } from "./OpeningHours";
import { seoulDay, DAY_MS } from "@/lib/service-day";
import { isDining, isLocalShop } from "@/lib/public-exposure";
import "./places.css";

export const OsaekPay = dynamic(() => import("./OsaekPay"), { ssr: false });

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

export function VisitLink({name,lat,lon,address,precision,children="길찾기"}:{
  name:string;lat:number|null;lon:number|null;address?:string;precision?:string;children?:string;
}) {
  if (lat == null || lon == null) return null;
  return <a data-directions="" aria-haspopup="dialog" data-address={address} data-precision={precision}
    target="_blank" rel="noopener noreferrer" href={destinationHref(name,lat,lon)}>{children} ↗</a>;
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

export function PlaceDetails({showService,place,icon,initialDate,pinControl,videos,news}:{
  videos?:PlaceVideo[]|null;showService:ShowService;pinControl?:React.ReactNode;place:NearbyPlace;icon:string;initialDate?:string;
  news?:{items:{title:string;url?:string|null}[];content:React.ReactNode};
}) {
  const {profile} = place;
  const schedule=useOpeningSchedule({place,initialDate});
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
      {pinControl}
    </div>
    {bits.length>0 && <p className="place-bits">{bits.join(" · ")}</p>}
    <OpeningHours schedule={schedule}
      showClass={!news?.items.some(item=>item.title.replace(/\s/g,"").includes("겨울독서문화교실"))} />
    <div className="visit-actions place-actions">
      {place.tel && !city && <a href={"tel:"+place.tel}>전화 {place.tel}</a>}
      <VisitLink name={place.name} lat={place.lat} lon={place.lon} address={roadAddress(place.addr)}/>
      {place.shareable!==false && <SharePlace kind={place.kind} id={place.id} name={place.name} address={roadAddress(place.addr)} {...nearbyShare(place,schedule.day)}/>}
    </div>
    {place.kind==="library" && place.lat!=null && place.lon!=null &&
      <AroundFacility open={showService} point={{name:place.name,lat:place.lat,lon:place.lon}} kinds={["charger"]}/>}
    {place.addr && <address>{roadAddress(place.addr)}</address>}
    {!city && place.kind!=="library" && place.addr && isLocalShop({title:place.name, category:profile?.category}) &&
      <OsaekPay name={place.name} address={place.addr}/>}
    {!!profile?.prices.length && <PriceTable offers={profile.prices} asOf={profile.asOf} unit={profile.priceUnit}/>}
    {description.map((line,i)=><p key={i}>{line}</p>)}
    {city ? <FacilityDetails name={place.name} excludeNotices={news?.items} featured={news?.content}/> : news?.content}
    {place.kind==="library" && <VenueVideos name={place.name} videos={videos}/>}
  </section>;
}

export function shopCategory(item:NearbyPlace) {
  const category = item.profile?.category ?? item.traits?.[0];
  if (isDining(item)) return "음식점";
  if (category==="이미용업" || category==="미용실" || category==="이발소") return "미용실·이발소";
  if (category?.includes("실내놀이")) return "실내 놀이시설";
  if (category==="세탁소" || category==="셀프 빨래방") return "세탁소·빨래방";
  return !category || category==="기타비요식업" ? "기타" : category;
}

export function ShopList({items,onOpen,onLoad,loading,loaded,selected,onSelect}:{
  items:NearbyPlace[];onOpen:(place:NearbyPlace)=>void;onLoad:()=>void;
  loading:"ready"|"loading"|"error";loaded:boolean;selected:string;onSelect:(name:string)=>void;
}) {
  const categories = [...new Set(items.map(shopCategory))].sort((a,b)=>a.localeCompare(b,"ko"));
  const filter=categories.includes(selected) ? selected : "";
  const shown = filter ? items.filter(item=>shopCategory(item)===filter) : items;
  return <details className="shop-list" onToggle={e=>{if(e.currentTarget.open)onLoad()}}>
    <summary>동네 가게와 음식점</summary>
    <p className="small muted">집에서 직선 2km 안에 있는 가게 중 공공자료로 소개할 수 있는 곳을 가까운 순으로 보여드려요.</p>
    {loading==="error" && <button type="button" className="nearby-retry" onClick={onLoad}>추가 가게 목록을 불러오지 못했어요. 다시 시도</button>}
    {!loaded && loading!=="error" && <p role="status" className="small">가게 목록을 불러오고 있어요.</p>}
    {items.length>0 && <label className="shop-filter">업종
      <select value={filter} onChange={e=>onSelect(e.target.value)}>
        <option value="">전체</option>
        {categories.map(c=><option key={c} value={c}>{c}</option>)}
      </select>
      <span aria-live="polite">{shown.length}곳</span>
    </label>}
    {loaded && !items.length && <p className="small">이 범위에서 소개할 가게가 아직 없어요.</p>}
    {shown.map(item=>{
      const details = [item.activity?.text || item.profile?.category || item.hours_text, item.profile?.designation]
        .filter(Boolean).join(" · ");
      return <button type="button" className="health-row" key={item.id} onClick={()=>onOpen(item)}>
        <span><b>{item.name}</b>{details && <small>{details}</small>}</span>
        <span>{distanceText(item.dist_m)}</span>
      </button>;
    })}
  </details>;
}
