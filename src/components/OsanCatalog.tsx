"use client";
import { useEffect, useState } from "react";
type Catalog=typeof import("@/lib/osan-catalog.json");
const synonyms:Record<string,string>={
  "bag-stores":"쓰레기봉투 종량제봉투 쓰레기봉지 쓰봉",
  "parking":"주차요금 무료주차",
  "15127124":"헌옷통 헌옷수거함 옷버리는곳",
  "15097803":"쓰레기 스티커 가구폐기요금 큰쓰레기",
  "15097809":"쓰레기 수거신청",
  "3082153":"저렴한식당 착한가격가게 저렴한가게",
  "15142404":"개똥봉투 강아지똥봉투 반려견 산책",
  "3082160":"아파트",
};
function compact(value:string){return value.toLowerCase().replace(/\s/g,"")}
export function OsanCatalog(){
  const [open,setOpen]=useState(false);
  const [catalog,setCatalog]=useState<Catalog>();
  const [query,setQuery]=useState("");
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
  const words=query.trim().toLowerCase().split(/\s+/);
  const groups=catalog?.items.flatMap(i=>{
    const labels=compact(i.name+" "+(synonyms[i.id]||""));
    const terms=words.filter(w=>!labels.includes(w));
    const rows=terms.length?i.rows.filter(r=>{
      const line=compact(r.join(" "));
      return terms.every(w=>line.includes(w));
    }):i.rows;
    return !terms.length||rows.length?[{...i,rows}]:[];
  });
  return <details className="city-list" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>생활정보 검색 · 종량제봉투, 폐기물 요금, 헌옷통</summary>
    {catalog ? <>
      <input type="search" aria-label="오산 생활정보 검색" placeholder="예) 소파, 헌옷통 초평동, 수영장" value={query} onChange={e=>setQuery(e.target.value)}/>
      {["종량제봉투","폐기물","헌옷통","착한가격","주차장","반려견","전체"].map(q=>
        <button key={q} type="button" className="chip-btn" onClick={()=>setQuery(q==="전체"?"":q)}>{q}</button>)}
      <p className="small muted">{catalog.asOf} 수집 · 요금과 운영 여부는 바뀔 수 있어요. 개인정보가 포함된 자료 등은 건수만 표시합니다.</p>
      {!groups?.length && <p>검색 결과가 없어요. 품목 이름이나 동 이름만 넣어 보세요.</p>}
      {groups?.map(i=><Results key={i.id+":"+query} item={i} expand={groups.length===1}/>)}
      {!query && <a className="today-row" href="https://www.osan.go.kr/stats/monthVehicle/list.do?mId=0102020000&CATEGORY=2026" target="_blank" rel="noreferrer">월별 차량 등록 통계 ↗</a>}
    </> : <p>{failed?"자료를 불러오지 못했어요. 다시 열어 주세요.":"생활정보를 불러오는 중이에요."}</p>}
  </details>
}
function Results({item,expand}:{item:Catalog["items"][number];expand:boolean}){
  const [limit,setLimit]=useState(10);
  const [show,setShow]=useState(expand);
  return <details open={show} onToggle={e=>setShow(e.currentTarget.open)}>
    <summary>{item.name} · {item.rows.length?item.rows.length+"건":"총 "+item.count.toLocaleString("ko-KR")+"건 (통계)"}</summary>
    {show && <>
      <small>{item.provider} · {["bag-stores","parking"].includes(item.id) ? "수집" : "자료 수정"} {item.updated}</small>
      {item.id==="bag-stores" && <p className="small">판매소 등록 내역이에요. 대원동·신장동은 분동 전 명칭으로 검색할 수 있어요. 방문 전에 필요한 봉투 종류와 재고를 매장에 확인해 주세요.</p>}
      {item.id==="parking" && <p className="small">주차면수는 전체 규모예요. 빈자리는 현장에서 확인해 주세요.</p>}
      {item.rows.slice(0,limit).map(([title,detail,date,extra,fee,hours,spaces],idx)=>
        <div key={idx} className="today-row">
          <strong>{title}</strong>
          {item.id==="parking" && <>
            <b className="parking-free">{extra}</b>
            <span className="small">{fee}</span>
            <span className="small">운영 {hours} · 총 {spaces}면</span>
          </>}
          <span className="small">{detail}</span>
          {item.id==="bag-stores" && <a className="small" href={`https://map.kakao.com/link/search/${encodeURIComponent(/오산시/.test(detail)?detail:"오산시 "+detail)}`} target="_blank" rel="noopener noreferrer">지도에서 주소 찾기 ↗</a>}
          {date && <small>{date} 기준</small>}
        </div>)}
      {item.rows.length>limit && <button type="button" className="chip-btn" onClick={()=>setLimit(limit+10)}>더 보기</button>}
    </>}
  </details>
}
