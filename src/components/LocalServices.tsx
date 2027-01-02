"use client";

import {useLocalClock} from "@/lib/use-local-clock";
import {distanceText,roadAddress} from "@/lib/place-format";
import {serviceInfo,type GuideView,type Service} from "@/lib/local-services/guide";
import {visitDays,hoursFor,type Hours,type ServiceGroup,type ServiceRow,type VisitDay,type Catalog} from "@/lib/local-services/catalog";
import {kioskHelpPhone,serviceShareFacts} from "@/lib/local-services/share-facts";
import {SharePlace} from "./SharePlace";
import {OsaekPay,VisitLink} from "./PlaceDetails";
import {ServiceIcon} from "./ServiceLinks";
import type {ServiceResult} from "./useServices";
import s from "./services.module.css";

const dayNames={weekday:"평일",saturday:"토요일",sunday:"일요일",holiday:"공휴일"};
const governmentCare="https://www.gov.kr/portal/onestopSvc/alltowncare";
const target={target:"_blank",rel:"noopener noreferrer"};
const filters={
  kiosk:["registry","등기사항증명서 발급"],
  charger:["air","타이어 공기 주입"],
  inspection:["taxi","택시미터 검사"],
} as const;
const note:Partial<Record<Service,string>>={
  kiosk:"등기 서류가 필요하다면 발급 가능한 기기만 골라 보세요.",
  shelter:"민방위 대피소는 지진 옥외대피장소와 달라요. 재난문자의 대피 지시와 현장 안내를 따라 주세요.",
  charger:"충전기는 실내나 역 안에 있을 수 있어요. 방문 전 설치 위치와 출입 시간을 살펴보세요.",
  care:"방과 후 돌봄이 필요하면 지역아동센터에 이용 대상과 빈자리를 문의하세요.",
  inspection:"차량 안내문에서 검사 종류를 먼저 보세요. 종합검사와 차종별 검사 가능 여부는 업체에 문의하세요.",
  yellow:"초등학교 이름으로 검색하면 해당 학교에서 직선 400m 이내에 등록된 곳을 볼 수 있어요.",
  ice:"과거에 자주 얼었던 구간이에요. 현재 결빙·통제 여부는 교통 안내를 따르세요.",
  grit:"같은 위치의 제설함은 한곳에 모았어요. 제설제 잔량은 현장에서 확인해 주세요.",
};

function Call({phone,label}:{phone?:string;label?:string}) {
  if(!phone)return null;
  return <a className={s.call} href={"tel:"+phone}>{label || "전화"} {phone}</a>;
}

function Mobility({item}:{item:NonNullable<Catalog["mobility"]>}) {
  return <details className={s.mobility}>
    <summary>교통약자 이동지원 · 차량 이용과 예약</summary>
    <p>{item.detail}</p>
    {item.services.map(v=><section key={v.name}>
      <h3>{v.name}</h3>
      <b>{v.hours}</b>
      <p>{v.eligibility}</p><p>{v.detail}</p><p>{v.booking}</p>
      <Call phone={v.phone} label="신청"/>
    </section>)}
    <p>{item.fare}</p>
    <div className={s.actions}>
      <a href={item.bookingUrl} {...target}>경기도 이동지원 신청 ↗</a>
      <a href={item.guideUrl} {...target}>오산시 이용 안내 ↗</a>
    </div>
  </details>;
}

function TimeTable({hours,day}:{hours:Hours;day:VisitDay}) {
  return <dl className={s.table}>
    {(Object.keys(dayNames) as (keyof Hours)[]).map(key=>{
      const time=hours[key];
      if (!time)return null;
      return <div key={key} data-day={day.slot===key}>
        <dt>{dayNames[key]}</dt><dd>{time==="00:00–24:00"?"24시간":time}</dd>
      </div>;
    })}
  </dl>;
}

function rowText(row:ServiceRow,day:VisitDay) {
  switch(row.service) {
    case "kiosk":return [hoursFor(row,day),row.documents.registry && "등기사항증명서"].filter(Boolean).join(" · ");
    case "charger":return [hoursFor(row,day),row.air && "공기 주입"].filter(Boolean).join(" · ");
    case "shelter":return row.detail || row.location;
    case "inspection":return row.services.includes("정기검사") ? "민간 · 정기검사" : row.kind;
    case "ice":return distanceText(row.lengthM)+" 구간";
    case "grit":return "제설함 "+row.count+"개";
    case "care":return row.phone;
    case "yellow":return row.nearbySchools.map(school=>school.name+"에서 직선 "+school.meters+"m").join(" · ");
  }
}

function concise(address:string) {
  return roadAddress(address).replace(/^경기도 오산시 /,"").split(/[,(]/)[0].trim();
}
function caption(group:ServiceGroup,day:VisitDay) {
  const badges=new Set(group.items.map(row=>rowText(row,day)).filter(Boolean));
  if(group.items.length===1) return [...badges][0];
  return group.items.length+"대"+(badges.size===1?" · "+[...badges][0]:"");
}

function RowDetails({row,day,point,choose,anchorName}:{row:ServiceRow;anchorName?:string;day:VisitDay;point?:string;choose:(id:string)=>void}) {
  switch(row.service) {
    case "kiosk":
    case "charger": {
      const hours=hoursFor(row,day);
      const closed=hours?.includes("휴무");
      return <>
        {row.service==="kiosk" && <p className={s.chips}>
          <strong>{row.documents.registry ? "등기사항증명서 발급 가능" : "등기사항증명서 발급 불가"}</strong>
        </p>}
        {row.service==="charger" && <p className={s.chips}>
          {!!row.capacity && <strong>동시 충전 {row.capacity}대</strong>}
          {row.air && <strong>타이어 공기 주입</strong>}
          {row.mobile && <strong>휴대전화 충전</strong>}
        </p>}
        <div className={s.time} data-closed={!!closed}>
          <span>{day.month}월 {day.dayOfMonth}일 ({day.name}) {day.holiday}</span>
          <b>{hours || "방문 전 운영시간을 문의하세요"}</b>
        </div>
        {row.service==="kiosk" && row.hoursNote && !closed && <p>{row.hoursNote.includes("수요일") ? "매월 둘째·넷째 수요일 휴무" : row.hoursNote}</p>}
        <TimeTable hours={row.hours} day={day}/>
        {row.service==="kiosk" ? <>
          <p>건물 출입과 서류별 발급 시간은 다를 수 있어요.</p>
          <Call phone={kioskHelpPhone} label="오산시 대표"/>
          {row.accessibility.length>0 && <details><summary>이용 편의 기능</summary>
            <p>{row.accessibility.join(" · ")}</p></details>}
        </> : <p>실내에 있다면 건물 출입 시간을 먼저 확인하세요.</p>}
      </>;
    }
    case "shelter":return <>
      <p>{note.shelter}</p>
      <p>표시 지점은 등록된 시설의 위치예요. 현장의 출입구와 개방 여부는 <strong>민방위 대피소</strong> 안내 표지를 확인하세요.</p>
      <a className={s.out} {...target} href={row.lookupUrl}>국민안전24 대피시설 지도 ↗</a>
    </>;
    case "care":return <>
      <h3>방과 후 돌봄 신청</h3>
      <p>센터나 동 행정복지센터에 아이의 학년과 돌봄이 필요한 시간을 알려 주세요. 신청 후 오산시에서 이용 대상과 승인 여부를 안내해요.</p>
      <a className={s.out} {...target} href={governmentCare}>정부24 온동네돌봄 ↗</a>
    </>;
    case "inspection":return <>
      <h3>{row.kind} 검사소</h3>
      <p className={s.chips}>{row.services.map(v=><strong key={v}>{v}</strong>)}</p>
      {row.hoursText && <p>{row.hoursText}</p>}
      <p>{note.inspection}</p>
      <a className={s.out} {...target} href={row.guideUrl}>자동차365 · 검사기간과 민간 검사소 ↗</a>
      <OsaekPay name={row.name} address={row.address}/>
    </>;
    case "ice":return <>
      <h3>{distanceText(row.lengthM)} 구간의 등록 지점</h3>
      <div role="group" aria-label="도로 기점과 종점" className={s.split}>
        {row.points.map(v=><button type="button" key={v.id} aria-pressed={v.id===point} onClick={()=>choose(v.id)}>{v.label}</button>)}
      </div>
      <p>{note.ice}</p><a className={s.out} href="#traffic">도로 상황·CCTV 열기</a>
    </>;
    case "grit":return <><h3>제설함 {row.count}개</h3><p>{row.detail}</p></>;
    case "yellow":return <>
      {row.nearbySchools.some(school=>school.name!==anchorName) &&
        <p className={s.baseline}>{row.nearbySchools.filter(school=>school.name!==anchorName)
          .map(school=>school.name+"에서 직선 "+school.meters+"m").join(" · ")}</p>}
      <p>{row.detail}</p>
      <p>{row.crossingCoincident ? row.roads.join("·")+" 횡단보도와 같은 위치에 등록돼 있어요." :
        row.roads.length ? row.roads.join("·")+" 횡단보도 근처예요." : "지도에는 등록 지점을 표시했어요."} 길을 건널 때는 현장의 신호를 확인하세요.</p>
    </>;
  }
}

type Props={
  view:GuideView;
  result:ServiceResult;
  change:(patch:Partial<GuideView>)=>void;
  choose:(id:string)=>void;
  list:()=>void;
  menu?:()=>void;
};

function ServiceDetail({view,result,change,day}:Props & {day:VisitDay}) {
  const group=result.selected!;
  const row=group.items.find(r=>r.id===view.point) ?? group.items[0];
  const isKiosk=row.service==="kiosk";
  const mapped=!!group.markers.length;
  const address=group.items.length>1 ? concise(row.address) : roadAddress(row.address);
  const location=row.service==="shelter" ? row.detail || row.location : isKiosk || row.service==="charger" ? row.detail : undefined;
  const marker=result.point?.id;
  const endpoint=row.service==="ice" ? row.points.find(p=>p.id===marker) : undefined;
  return <article className={s.details} data-facility={row.id} aria-label={group.title}>
    <header className={s.heading}><ServiceIcon kind={view.kind} size={52}/>
      <div><small>{serviceInfo[view.kind][0]}</small><h2>{group.title}</h2></div>
    </header>
    <address>{address}</address>
    {result.anchor && group.distance!=null && <p className={s.baseline}>
      {result.anchor.name}에서 {row.service==="ice" ? "가까운 등록 지점까지 " : ""}직선 {distanceText(group.distance)}
    </p>}
    {group.items.length>1 && <div role="group" aria-label="같은 건물의 설치 위치" className={s.split}>
      {group.items.map(item=><button key={item.id} type="button" aria-pressed={item.id===row.id}
        onClick={()=>change({point:item.id})}>
        {item.service==="kiosk" ? item.name.slice(group.title.length).replace(/[()]/g,"").trim() : item.detail}
      </button>)}
    </div>}
    {location && <p className={s.location}>{location}</p>}
    {isKiosk && <p className={s.baseline}>{mapped ?
      (row.coordinateBasis==="facility"?"기관의 대표 위치예요.":"건물의 주소를 기준으로 표시해요.") :
      "주소와 설치 위치를 참고하세요. 지도에 기기 위치는 표시하지 않았어요."}</p>}
    <div className={s.actions}>
      <Call phone={row.phone} label={row.service==="charger" ? "관리 문의" : "전화"}/>
      {mapped && !["ice","grit","yellow","shelter"].includes(view.kind) &&
        <VisitLink name={group.title} address={roadAddress(row.address)} precision={isKiosk ? "건물 대표 위치" : undefined} lat={row.lat} lon={row.lon}>{isKiosk ? "건물 길찾기" : "길찾기"}</VisitLink>}
      <SharePlace kind={row.service} id={endpoint?.id ?? row.id}
        name={endpoint ? row.name+" · "+endpoint.label : row.name}
        address={[address,location].filter(Boolean).join(" · ")} {...serviceShareFacts(row)}/>
    </div>
    <RowDetails anchorName={result.anchor?.name} row={row} day={day} point={marker} choose={point=>change({point})}/>
    {result.data?.mobility && <Mobility item={result.data.mobility}/>}
    <footer><time dateTime={row.asOf}>{row.asOf.replaceAll("-",".")}</time> {isKiosk || row.service==="shelter" ? "등록 정보 수정일" : "자료 기준"}</footer>
  </article>;
}

export default function LocalServices(props:Props) {
  const {view,result,change,choose,menu,list}=props;
  const {kind}=view;
  const {data,error,groups,markers,anchor}=result;
  const days=visitDays(useLocalClock());
  const day=days.find(d=>d.date===view.day) ?? days[0];
  const title=serviceInfo[kind][0];
  const timed=kind==="kiosk" || kind==="charger";
  const filter=filters[kind as keyof typeof filters];
  const winter=kind==="ice" || kind==="grit";
  if(error)return <div className={s.guide} role="alert">
    <h2>{title}</h2><p>시설 목록을 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.</p>
    <button className={s.action} type="button" onClick={result.retry}>다시 시도</button>
  </div>;
  if(!data)return <p role="status">{title} 안내를 불러오고 있어요.</p>;
  if(view.point && !result.selected)return <div className={s.guide}>
    <p>이 장소는 현재 목록에 없어요.</p><button type="button" onClick={list}>시설 목록</button>
  </div>;
  if(result.selected)return <ServiceDetail {...props} day={day}/>;
  const hourCount=timed ? groups.filter(g=>g.items.some(row=>hoursFor(row,day))).length : 0;
  const subhead=anchor ? anchor.name+"에서 가까운 순 · 직선거리" : "오산시 전체 · 이름순";
  // A home anchor also sorts by distance. Only the school shortcut passes from.
  const school=kind==="yellow" ? view.from : undefined;
  const nearbyPads=school ? groups.filter(g=>g.distance!=null && g.distance<=400).length : 0;
  const narrowed=!!(view.query?.trim() || view.filter);
  const units=groups.reduce((n,g)=>n+g.items.length,0);
  return <div className={s.guide} data-kind={kind} data-map={!!view.map}>
    <header className={s.heading}>
      <ServiceIcon kind={kind}/>
      <div><h2>{title}</h2><small>{subhead}</small></div>
      {markers.length>0 && <button type="button" className={s.action}
        aria-pressed={!!view.map} onClick={()=>change({map:!view.map})}>{view.map ? "목록 보기" : "지도 보기"}</button>}
    </header>
    {winter && <div className={s.split} role="group" aria-label="겨울철 도로">
      {(["ice","grit"] as const).map(k=><button key={k} aria-pressed={k===kind} type="button" onClick={()=>{
        if(k!==kind)change({kind:k,query:"",filter:""});
      }}>{k==="ice" ? "결빙 이력" : "제설함"}</button>)}
    </div>}
    {view.map ? <p className={s.mapTip}>{kind==="ice"?"과거 결빙 구간의 등록 지점이에요. ":""}총 {new Set(markers.map(m=>m.lat+","+m.lon)).size}개 지점 · 지도에서 장소 이름을 누르세요.</p> : <>
      {data.mobility && <Mobility item={data.mobility}/>}
      {timed && <>
        <div role="group" aria-label="방문일" className={s.days}>
          {days.map((d,i)=><button key={d.date} type="button" aria-pressed={d.date===day.date} data-holiday={!!d.holiday}
            aria-label={[i===0 && "오늘",d.month+"월 "+d.dayOfMonth+"일",d.name+"요일",d.holiday].filter(Boolean).join(" ")}
            onClick={()=>change({day:d.date})}>
            <small>{i===0?"오늘":d.name}</small><strong>{d.dayOfMonth}</strong>
          </button>)}
        </div>
        <p className={s.hoursTitle}>{day.month}월 {day.dayOfMonth}일 · {day.holiday || dayNames[day.slot]}
          {hourCount===0 && groups.length>0 ? " 운영시간은 방문 전 확인하세요." :
            hourCount>0 && hourCount<groups.length ? " · "+hourCount+"곳의 운영시간을 볼 수 있어요." : ""}</p>
      </>}
      {filter && <div className={s.split} role="group" aria-label={title+" 조건"}>
        <button type="button" aria-pressed={!view.filter} onClick={()=>change({filter:""})}>전체</button>
        <button type="button" aria-pressed={view.filter===filter[0]} onClick={()=>change({filter:filter[0]})}>{filter[1]}</button>
      </div>}
      {data.rows.length>8 && <input type="search" maxLength={60} autoComplete="off" aria-label={title+" 목록에서 찾기"}
        value={view.query || ""} onChange={e=>change({query:e.target.value})} placeholder={kind==="yellow" ? "초등학교 이름, 도로명, 동 이름" : winter ? "도로명이나 동 이름" : "시설 이름이나 도로명"}/>}
      <p className={s.note}>{!school ? note[kind] : <>
        {narrowed ? "검색 결과 중 "+school.name : "이 학교"}에서 직선 400m 이내에 등록된 옐로카펫은{" "}
        <strong>{nearbyPads ? nearbyPads+"곳이에요." : "없어요."}</strong>
      </>}</p>
      {kind==="kiosk" && hourCount===0 && groups.length>0 && <Call phone={kioskHelpPhone} label="오산시 대표"/>}
      {kind==="shelter" && data.rows[0]?.service==="shelter" && <a className={s.out} {...target} href={data.rows[0].lookupUrl}>국민안전24 대피시설 지도 ↗</a>}
      {kind==="care" && <a className={s.out} {...target} href={governmentCare}>정부24 온동네돌봄 ↗</a>}
      <div className={s.count}>
        <strong aria-live="polite">
          {school && (narrowed ? "검색 결과 " : "오산시 전체 ")}
          {groups.length}{kind==="ice"?"구간":"곳"}
          {timed && units>groups.length && " · "+units+"대"}
          {kind==="grit" && " · 제설함 "+groups.reduce((n,g)=>n+(g.items[0].service==="grit"?g.items[0].count:0),0)+"개"}</strong>
        {(view.query || view.filter) && <button type="button" onClick={()=>change({filter:"",query:""})}>조건 지우기</button>}
      </div>
      {groups.length===0 && <p role="status">조건에 맞는 장소가 없어요. 다른 이름이나 도로명으로 찾아보세요.</p>}
      <ul className={s.results}>
        {groups.map(group=>{
          const first=group.items[0],info=caption(group,day);
          return <li key={first.id}><button type="button" data-entry={first.id}
            onClick={e=>{e.currentTarget.focus({preventScroll:true});choose(group.markers[0]?.id ?? first.id)}}>
            <strong>{group.title}</strong>
            <span className={s.distance}>{group.distance!=null && distanceText(group.distance)} <b aria-hidden="true">›</b></span>
            <span className={s.address}>{concise(first.address)}</span>
            {info && <span className={s.fact}>{info}</span>}
          </button></li>;
        })}
      </ul>
      {menu && <button type="button" className={s.action} onClick={menu}>다른 생활시설 보기</button>}
    </>}
  </div>;
}
