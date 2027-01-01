"use client";

import { useEffect, useMemo, useState } from "react";
import { cachedJson } from "@/lib/live/client-cache";
import { addressGroup, catalogFacet, catalogSections, groupedFees, type CatalogId, type CatalogSection } from "@/lib/catalog-sections";
import { haversineM } from "@/lib/format";
import { roadAddress, distanceText } from "@/lib/place-format";
import { CatalogPrice, VisitLink } from "./PlaceDetails";
import "./osan-catalog.css";

const order = new Intl.Collator("ko", {numeric:true, sensitivity:"base"});
type Location = {dong:string; lat:number; lon:number};

export function OsanCatalog({home}:{home:Location}) {
  const [open, setOpen] = useState(false);
  const [category, selectCategory] = useState<CatalogId>("bag-stores");
  const [section, setSection] = useState<CatalogSection>();
  const [failed, fail] = useState(false);
  const [tried, retry] = useState(0);
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    cachedJson<CatalogSection>("/api/osan-catalog/" + category, 3600000).then(data => {
      if (!ignore) {
        if (data.id !== category || !Array.isArray(data.rows)) throw Error("Invalid section");
        setSection(data);
      }
    }).catch(() => {if (!ignore) fail(true)});
    return () => { ignore = true };
  }, [open,category,tried]);

  return <details className="city-list catalog" onToggle={e=>{setOpen(e.currentTarget.open); fail(false)}}>
    <summary>생활정보 · 종량제봉투, 폐기물 요금, 헌옷통</summary>
    <div className="catalog-menu" role="group" aria-label="생활정보 종류">
      {catalogSections.map(([id,label]) =>
        <button key={id} type="button" aria-pressed={category === id} onClick={() => {
          if (category !== id) { selectCategory(id); fail(false); }
        }}>{label}</button>)}
    </div>
    {section?.id === category ? (
      category === "15097803" ? <WasteFees item={section}/> : <Results key={category} item={section} home={home}/>
    ) :
      failed ? <div className="nearby-outage" role="status">
        <span>목록을 불러오지 못했어요.</span>
        <button className="nearby-retry" type="button" onClick={()=>{fail(false);retry(n=>n+1)}}>다시 시도</button>
      </div> : <p role="status">목록을 불러오는 중이에요.</p>}
  </details>;
}

function WasteFees({item}:{item:CatalogSection}) {
  const [selected, select] = useState("");
  const [limit, setLimit] = useState(8);
  const { groups, date } = useMemo(() => groupedFees(item.rows), [item]);
  const visible = selected ? groups.filter(group => group.name === selected) : groups.slice(0, limit);
  return <section className="catalog-body" aria-label={item.name}>
    <h3>{item.name}</h3>
    <div className="catalog-sort">
      <label>품목
        <select value={selected} onChange={e => { select(e.target.value); setLimit(8); }}>
          <option value="">전체 {groups.length}개 품목</option>
          {groups.map(({name}) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
    </div>
    <p className="small" aria-live="polite">
      {selected ? visible[0].fees.length+"개 규격" : item.rows.length+"개 규격"}
      {date && " · "+date+" 기준"}
    </p>
    {visible.map(({name, fees}) =>
      <article className="catalog-fee" key={name} aria-label={name}>
        {!selected && <h4>{name}</h4>}
        <dl>
          {fees.map(({spec, amount, asOf}, index) =>
            <div key={index}>
              <dt>{spec}{!date && asOf && <small>{asOf} 기준</small>}</dt>
              <dd>{amount}</dd>
            </div>)}
        </dl>
      </article>)}
    {!selected && groups.length > limit && <button type="button" className="catalog-more"
      onClick={() => setLimit(n => n + 8)}>다음 {Math.min(8, groups.length - limit)}개 품목 보기</button>}
  </section>;
}

function Results({item,home}:{item:CatalogSection; home:Location}) {
  const id=item.id;
  const isBag=id==="bag-stores";
  const isParking=id==="parking";
  // A seller's registered district can differ from the map district at its own address.
  const [district, setDistrict]=useState("");
  const [facet, setFacet]=useState("");
  const [sort, setSort]=useState("distance");
  const [limit,setLimit]=useState(10);
  const districts=useMemo(()=>isBag ? [...new Set(item.rows.map(row=>row[3]))].sort(order.compare) : [],[item,isBag]);
  const chosen=districts.includes(district)?district:"";
  const {choices,entries}=useMemo(()=>{
    const all = new Set<string>();
    const entries=item.rows.filter(row=>!chosen||row[3]===chosen).map(row=>{
      const group=catalogFacet(id,row);
      const road=isBag && row[4] ? addressGroup(row[4]) : "";
      if(group)all.add(group);
      if(road)all.add(road);
      const distance=isBag && row[5] && row[6] ? haversineM(home.lat,home.lon,Number(row[5]),Number(row[6])) : Infinity;
      return {row,group,road,distance};
    });
    return {choices:[...all].sort(order.compare),entries};
  },[id,item,chosen,home.lat,home.lon,isBag]);
  const rows=useMemo(()=>{
    const visible=entries.filter(e=>!facet||e.group===facet||e.road===facet);
    if(isBag)visible.sort((a,b)=>(sort==="distance" ? a.distance-b.distance : 0) ||
      order.compare(a.row[0],b.row[0]) || order.compare(a.row[1],b.row[1]));
    return visible;
  },[entries,facet,isBag,sort]);
  const label=isBag||id==="15127124"?"도로명·지번":"종류";
  return <section className="catalog-body" aria-label={item.name}>
    <h3>{item.name} · {item.rows.length}건</h3>
    {isBag && <>
      <div className="district-menu" role="group" aria-label="판매소 지역">
        {["",...districts].map(name=><button key={name} type="button" aria-pressed={chosen===name}
          onClick={()=>{setDistrict(name);setFacet("");setLimit(10)}}>{name||"모든 동"}</button>)}
      </div>
      <small>판매소 등록 기준으로 동을 나눴어요. 대원1·2동은 대원동, 신장1·2동은 신장동에 함께 있어요.</small>
    </>}
    {choices.length>1 && <div className="catalog-sort">
      <label>{label}
        <select value={facet} onChange={e=>{setFacet(e.target.value);setLimit(10)}}>
          <option value="">모두 보기</option>
          {choices.map(value=><option key={value}>{value}</option>)}
        </select>
      </label>
      {isBag && <label>정렬
        <select value={sort} onChange={e=>{setSort(e.target.value);setLimit(10)}}>
          <option value="distance">가까운 순</option><option value="name">상호순</option>
        </select>
      </label>}
    </div>}
    {isBag ? <p className="small" aria-live="polite">
      {chosen||"오산시"} 등록 내역 {rows.length}건 · {item.updated} 수집<br/>
      {sort==="distance" && <>{rows.some(e=>Number.isFinite(e.distance)) ?
        "집에서 건물까지 직선거리순이에요. 거리 없는 매장은 뒤에 모았어요." :
        "주소 기준으로 상호만 정리했어요."}<br/></>}
      방문 전 매장에 봉투 종류와 재고를 문의하세요.
    </p> : <small>{facet && rows.length+"건 · "}{item.updated} {isParking?"수집":"자료 수정"}</small>}
    {isParking && <>
      <p className="small">전체 주차면수입니다. 현재 빈자리는 현장에서 확인하세요.</p>
      <details><summary>차량 검사일 알림 받기</summary>
        <p className="small">자동차와 이륜차의 검사 기간을 알림톡이나 문자로 받을 수 있어요. 차량번호와 휴대전화 번호는 한국교통안전공단에서 입력하세요.</p>
        <a className="today-row" href="https://main.kotsa.or.kr/portal/contents.do?menuCode=04050200" target="_blank" rel="noreferrer">한국교통안전공단에서 신청하기 ↗</a>
      </details>
    </>}
    {id==="3082153" && <FoodLinks />}
    {rows.slice(0,limit).map(({row,distance},index)=>{
      const [title,detail,date]=row;
      const [,,,free,fee,hours,spaces]=isParking?row:[];
      const [,,,,road,lat,lon]=isBag?row:[];
      const address=roadAddress(detail);
      return <div key={title+detail+index} className="today-row">
        <strong>{title}</strong>
        {isParking && <>
          <b className="parking-free">{free}</b>
          <span className="small">{fee}</span>
          <span className="small">운영 {hours} · 총 {spaces}면</span>
        </>}
        {id==="3082153" ? <CatalogPrice text={detail} date={date}/> :
          <span className="small">{isBag?address:detail}</span>}
        {isBag && (Number.isFinite(distance) ?
          <>
            {road && !address.includes(road.replace(/^경기도 오산시 /,"")) && <small>{road}</small>}
            <VisitLink name={title} lat={Number(lat)} lon={Number(lon)}>{distanceText(distance)+" · 길찾기"}</VisitLink>
          </> :
          <a href={"https://map.kakao.com/link/search/"+encodeURIComponent(/오산시/.test(detail)?detail:"오산시 "+detail)} target="_blank" rel="noopener noreferrer">주소로 지도 보기 ↗</a>)}
        {date && id!=="3082153" && <small>{date} 기준</small>}
      </div>;
    })}
    {rows.length>limit && <button type="button" className="catalog-more" onClick={()=>setLimit(limit+10)}>
      다음 {Math.min(10,rows.length-limit)}건 더 보기
    </button>}
  </section>;
}

function FoodLinks(){
  return <details className="food-links">
    <summary>오색전 가맹점·음식점 위생등급 확인</summary>
    <a href="https://www.osan.go.kr/money/front/main.do" target="_blank" rel="noreferrer">오색전 충전·사용처 안내 ↗</a>
    <p className="small">같은 상호의 다른 지점이 있을 수 있어요. 식품안전나라에서 업소명과 주소를 함께 확인하세요.</p>
    <a href="https://www.foodsafetykorea.go.kr/portal/fooddanger/foodSafetyInfo.do?menu_grp=MENU_NEW04&menu_no=2828&s_opt1=Y" target="_blank" rel="noreferrer">음식점 위생등급 지도 ↗</a>
    <a href="https://www.foodsafetykorea.go.kr/portal/specialinfo/searchInfoCompany.do?menu_grp=MENU_NEW04&menu_no=2813" target="_blank" rel="noreferrer">식품업체 등록 정보 ↗</a>
    <a href="https://www.foodsafetykorea.go.kr/portal/fooddanger/suspension.do?menu_grp=MENU_NEW02&menu_no=4408" target="_blank" rel="noreferrer">전국 회수·판매중지 식품 ↗</a>
  </details>;
}
