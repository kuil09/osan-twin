"use client";

import { useEffect, useState } from "react";

type Group = {
  key: string; label: string;
  items: Array<{ name: string; address: string; distance: number; lat: number; lon: number; reference_date: string | null }>;
};

export function Neighborhood({ lat, lon }: { lat: number; lon: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="city-list" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>가까운 생활시설 찾기 · 주차장, 공원, 화장실 등</summary>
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
    fetch(`/api/neighborhood?lat=${lat}&lon=${lon}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => setGroups(data.groups))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [lat, lon]);

  if (!groups) return <p role="status">{failed ? "시설을 불러오지 못했어요. 닫았다가 다시 열어 주세요." : "가까운 시설을 찾고 있어요."}</p>;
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
      <p className="small muted">등록한 집에서 직선거리 순으로 최대 5곳을 표시해요. 이용 가능 여부는 방문 전에 확인해 주세요.</p>
      {selected?.items.map(item => (
        <a key={`${item.name}-${item.lat}-${item.lon}`} className="today-row"
          href={`https://map.kakao.com/link/to/${encodeURIComponent(item.name)},${item.lat},${item.lon}`}
          target="_blank" rel="noopener noreferrer">
          <strong>{item.name} · {item.distance < 1000 ? `${item.distance}m` : `${(item.distance / 1000).toFixed(1)}km`}</strong>
          {item.address && <span className="small">{item.address}</span>}
          <small>{item.reference_date && `기준일 ${item.reference_date} · `}길찾기 ↗</small>
        </a>
      ))}
      {!selected?.items.length && <p>위치가 확인된 시설이 없어요.</p>}
    </>
  );
}
