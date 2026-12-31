"use client";
import { CatalogPrice } from "./PlaceDetails";
import { useEffect, useState } from "react";
type Catalog=typeof import("@/lib/osan-catalog.json");
const shortcuts = [
  ["bag-stores","종량제봉투"], ["15097803","폐기물 요금"], ["15127124","헌옷통"],
  ["parking","주차장"], ["3082153","착한가격업소"], ["15142404","반려견"], ["","전체"],
] as const;
export function OsanCatalog({dong=""}:{dong?:string}){
  const [open,setOpen]=useState(false);
  const [catalog,setCatalog]=useState<Catalog>();
  const [category,selectCategory]=useState("");
  const [district,selectDistrict]=useState(dong.replace(/([신대][장원])[12]동/,"$1동"));
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!open||catalog)return;
    const controller=new AbortController();
    fetch("/api/osan-catalog",{signal:controller.signal}).then(r=>{
      if(!r.ok)throw Error();
      return r.json();
    }).then(setCatalog).catch(()=>{if(!controller.signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[open,catalog]);
  const groups=catalog?.items.filter(item=>!category||item.id===category);
  return <details className="city-list" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>생활정보 · 종량제봉투, 폐기물 요금, 헌옷통</summary>
    {catalog ? <>
      <div role="group" aria-label="생활정보 종류">
        {shortcuts.map(([id,label])=>
          <button key={id} type="button" className={"chip-btn"+(category===id?" on":"")} aria-pressed={category===id} onClick={()=>selectCategory(id)}>{label}</button>)}
      </div>
      <p className="small muted">{catalog.asOf} 수집 · 요금과 운영 여부는 바뀔 수 있어요. 개인정보가 포함된 자료 등은 건수만 표시합니다.</p>
      {groups?.map(i=><Results key={i.id+":"+category} item={i} expand={groups.length===1}
        district={district} selectDistrict={selectDistrict}/>)}
      {category==="3082153" && <a className="today-row" href="https://www.osan.go.kr/money/front/main.do" target="_blank" rel="noreferrer">오색전 가맹점·충전 안내 ↗</a>}
      {!category && <a className="today-row" href="https://www.osan.go.kr/stats/monthVehicle/list.do?mId=0102020000&CATEGORY=2026" target="_blank" rel="noreferrer">월별 차량 등록 통계 ↗</a>}
    </> : <p>{failed?"자료를 불러오지 못했어요. 다시 열어 주세요.":"생활정보를 불러오는 중이에요."}</p>}
  </details>
}
function Results({item,expand,district,selectDistrict}:{
  item:Catalog["items"][number];expand:boolean;district:string;selectDistrict:(name:string)=>void;
}){
  const isBag=item.id==="bag-stores";
  const districts=isBag?[...new Set(item.rows.map(row=>row[3]))].sort():[];
  const chosen=districts.includes(district)?district:"";
  const rows=chosen?item.rows.filter(row=>row[3]===chosen):item.rows;
  const [limit,setLimit]=useState(10);
  const [show,setShow]=useState(expand);
  return <details open={show} onToggle={e=>setShow(e.currentTarget.open)}>
    <summary>{item.name} · {item.rows.length?item.rows.length+"건":"총 "+item.count.toLocaleString("ko-KR")+"건 (통계)"}</summary>
    {show && <>
      <small>{item.provider} · {["bag-stores","parking"].includes(item.id) ? "수집" : "자료 수정"} {item.updated}</small>
      {isBag && <>
        <div role="group" aria-label="판매소 지역">
          {["",...districts].map(name=><button key={name} type="button" className={"chip-btn"+(chosen===name?" on":"")}
            aria-pressed={chosen===name} onClick={()=>{selectDistrict(name);setLimit(10)}}>{name||"모든 동"}</button>)}
        </div>
        <p className="small">{chosen||"오산"} 등록 내역 {rows.length}건 · 대원동과 신장동은 분동 전 기준이에요. 방문 전 봉투 종류와 재고를 매장에 확인해 주세요.</p>
      </>}
      {item.id==="parking" && <details className="vehicle-check">
        <summary>차량 검사일 알림 받기</summary>
        <p className="small">자동차와 이륜차의 검사 기간을 알림톡이나 문자로 받을 수 있어요. 차량번호와 휴대전화 번호는 한국교통안전공단에서 입력하세요.</p>
        <a className="today-row" href="https://main.kotsa.or.kr/portal/contents.do?menuCode=04050200" target="_blank" rel="noreferrer">한국교통안전공단에서 신청하기 ↗</a>
      </details>}
      {item.id==="parking" && <p className="small">주차면수는 전체 규모예요. 빈자리는 현장에서 확인해 주세요.</p>}
      {rows.slice(0,limit).map(([title,detail,date,extra,fee,hours,spaces],idx)=>
        <div key={idx} className="today-row">
          <strong>{title}</strong>
          {item.id==="parking" && <>
            <b className="parking-free">{extra}</b>
            <span className="small">{fee}</span>
            <span className="small">운영 {hours} · 총 {spaces}면</span>
          </>}
          {item.id==="3082153" ? <CatalogPrice text={detail} date={date} /> : <span className="small">{detail}</span>}
          {item.id==="bag-stores" && <a className="small" href={`https://map.kakao.com/link/search/${encodeURIComponent(/오산시/.test(detail)?detail:"오산시 "+detail)}`} target="_blank" rel="noopener noreferrer">지도에서 보기 ↗</a>}
          {date && item.id!=="3082153" && <small>{date} 기준</small>}
        </div>)}
      {rows.length>limit && <button type="button" className="chip-btn" onClick={()=>setLimit(limit+10)}>더 보기</button>}
    </>}
  </details>
}
