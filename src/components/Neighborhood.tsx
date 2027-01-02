"use client";

import { useEffect, useState } from "react";

type Group = {
  key: string; label: string;
  items: Array<{
    name: string; address: string; distance: number; lat: number; lon: number; reference_date: string | null;
    representative?: string; note?: string;
    hours?: string; spaces?: number; free?: string; fee?: string;
  }>;
};

const directories: Record<string, { label: string; url: string; help: string }> = {
  childcare: {
    label: "어린이집정보공개포털에서 찾기",
    url: "https://info.childcare.go.kr/info/pnis/search/UnitySearchSlL.jsp",
    help: "교육부 어린이집정보공개포털의 2026년 11월 30일 공시 자료예요. 현재 운영 여부와 입소 가능 여부는 해당 어린이집에 문의하세요.",
  },
  public_toilet: {
    label: "경기도에서 공중화장실 찾기",
    url: "https://water.gg.go.kr/main/ctzn/restroom.do",
    help: "경기도 물정보시스템에서 주소와 개방시간을 확인한 시설만 안내해요. 2026년 12월 31일 확인.",
  },
  ev_charger: {
    label: "무공해차 누리집에서 충전 상태 확인",
    url: "https://ev.or.kr/nportal/monitor/evMap.do",
    help: "한국환경공단 충전소 정보 중 일부입니다. 2026년 12월 31일 11시 기준이며, 충전 가능 여부와 주차료를 먼저 확인하세요.",
  },
  heat_shelter: {
    label: "국민안전24에서 무더위쉼터 찾기",
    url: "https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2&title=무더위쉼터",
    help: "안전지도에서 경기도와 오산시를 선택한 뒤 ‘현 지도에서 검색’을 누르세요. 2020년 쉼터 목록은 현재 개방 여부를 알 수 없어 길찾기에서 제외했어요.",
  },
};

export function ServiceDirectory({ category }: {category: string}) {
  const guide = directories[category];
  if (!guide) return null;
  return <a className="today-row" href={guide.url} target="_blank" rel="noopener noreferrer">
    <strong>{guide.label} ↗</strong>
    <span className="small muted">{guide.help}</span>
  </a>;
}

export function Neighborhood({ lat, lon }: { lat: number; lon: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="city-list" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>가까운 생활시설 · 주차장, 공원 등</summary>
      {expanded && <NearbyList key={`${lat},${lon}`} lat={lat} lon={lon} />}
    </details>
  );
}

function NearbyList({ lat, lon }: { lat: number; lon: number }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState("parking_lot");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/neighborhood", { signal: controller.signal, method:"POST", cache:"no-store", credentials:"omit",
      referrerPolicy:"no-referrer", body:new URLSearchParams({lat:String(lat),lon:String(lon)}) })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => setGroups(data.groups))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [lat, lon]);

  if (!groups) return <>
    <p role="status">{failed ? "시설을 불러오지 못했어요. 닫았다가 다시 열어 주세요." : "가까운 시설을 찾고 있어요."}</p>
    {failed && Object.keys(directories).map(key => <ServiceDirectory key={key} category={key} />)}
  </>;
  const selected = groups.find(group => group.key === category);
  return (
    <>
      <div role="group" aria-label="생활시설 종류">
        {groups.map(group => (
          <button key={group.key} type="button" className={`chip-btn${group.key === category ? " on" : ""}`}
            aria-pressed={group.key === category} onClick={() => setCategory(group.key)}>
            {group.label}
          </button>
        ))}
      </div>
      <ServiceDirectory category={category} />
      {!!selected?.items.length && <p className="small muted">우리집에서 직선거리로 가까운 5곳까지 보여드려요.
        {category === "indoor_playground" && " 등록 시설 목록입니다. 방문 전 이용 대상과 예약 여부를 확인하세요."}
        {category === "parking_lot" && " 주차면수는 전체 규모예요. 빈자리는 현장에서 확인해 주세요."}
      </p>}
      {selected?.items.map(item => (
        <NeighborhoodRow key={`${item.name}-${item.address}-${item.lat}-${item.lon}`} item={item} />
      ))}
      {!selected?.items.length && !directories[category] && <p>위치가 확인된 시설이 없어요.</p>}
    </>
  );
}

export function NeighborhoodRow({item}: {item: Group["items"][number]}) {
  const complex = item.representative === "아파트 단지 대표점";
  const destination = complex ? item.name + " 인근 단지 대표점" :
    item.representative === "도로명주소 대표점" ? item.name + " 도로명주소 대표점" : item.name;
  return (
    <a className="today-row" data-directions="" aria-haspopup="dialog" data-address={item.address}
      href={`https://map.kakao.com/link/to/${encodeURIComponent(destination)},${item.lat},${item.lon}`}
      target="_blank" rel="noopener noreferrer">
      <strong>{item.name} · {complex && "단지까지 "}{item.distance < 1000 ? `${item.distance}m` : `${(item.distance / 1000).toFixed(1)}km`}</strong>
      {item.free && <b className="parking-free">{item.free}</b>}
      {item.fee && <span className="small">{item.fee}</span>}
      {item.hours && <span className="small">운영 {item.hours} · 총 {item.spaces}면</span>}
      {item.address && <span className="small">{item.address}</span>}
      {item.representative && <span className="small">{item.representative} 기준 · 출입구와 다를 수 있어요.</span>}
      {item.note && <span className="small">{item.note}</span>}
      <small>{item.reference_date && `${item.spaces ? "위치 " : ""}기준일 ${item.reference_date} · `}{complex && "단지 대표점 "}길찾기 ↗</small>
    </a>
  );
}
