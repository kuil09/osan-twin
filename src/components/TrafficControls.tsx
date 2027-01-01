"use client";

import { WorkList } from "./WorkGuide";
import { CameraPanel, type CameraProps } from "./CameraPanel";
import { formatClock, formatDateTime } from "@/lib/format";
import { isTrafficFresh, trafficLevels, trafficSource, trafficStyle } from "@/lib/map/traffic-lines";
import type { RoadFeed } from "./Traffic";
import { MobilityGuide } from "./MobilityGuide";
import "./traffic-controls.css";

type ControlProps = { feed: RoadFeed | null; onOpen: (panel: "traffic" | "cameras") => void };

function Legend() {
  return <span className="road-legend">{[trafficLevels.fast,trafficLevels.medium,trafficLevels.slow].map(level =>
    <span key={level.tone}><i style={{ backgroundColor: level.color }} />{level.label}</span>)}</span>;
}

export function RoadMapLegend({feed}:{feed:RoadFeed | null}) {
  if (!isTrafficFresh(feed)) return null;
  return <>
    <b>도로 {formatClock(feed?.fetchedAt)}</b>
    <Legend />
    <span className="road-coverage">도로명별 평균 · 색선 없으면 판정 안 함</span>
  </>;
}

export function TrafficBar({feed,onOpen}: ControlProps) {
  const fresh = isTrafficFresh(feed);
  return <nav className="traffic-controls" aria-label="지도 교통 정보">
    <button type="button" onClick={() => onOpen("traffic")}>
      {fresh ? <><b>교통</b><Legend /></> : <b>도로 상황</b>}
    </button>
    <button type="button" onClick={() => onOpen("cameras")}>교통 CCTV</button>
  </nav>;
}

const corridors = ["경부고속도로","수도권제2순환고속도로","경기대로","동부대로","성호대로","오산로","남부대로","대원로"];
export function Traffic({feed, cameras, onOpen, camera, onCamera, closeCamera}: ControlProps & CameraProps & { cameras?: boolean }) {
  if (cameras) return <CameraPanel camera={camera} onCamera={onCamera} closeCamera={closeCamera} />;
  const fresh = isTrafficFresh(feed);
  const rows = (fresh && feed ? feed.roads : []).flatMap(({road,speed}) => {
    const state = trafficStyle(road,speed);
    return state ? [{road,state,speed}] : [];
  });
  const main = corridors.flatMap(road => rows.filter(item => item.road === road));
  const other = rows.filter(item => !corridors.includes(item.road));
  const render = ({road,state,speed}: typeof rows[number]) => <div key={road} className="road-status">
    <span>{road}</span><b><small>{speed} km/h</small><i style={{backgroundColor:state.color}} />{state.label}</b>
  </div>;
  return <section className="traffic-view">
    <h2>도로 상황</h2>
    {fresh && feed?.fetchedAt && <p className="small muted">{formatDateTime(feed.fetchedAt)} 관측 · 10분 이내 자료</p>}
    <div className="traffic-actions">
      <button type="button" onClick={() => onOpen("cameras")}>교통 CCTV</button>
      <a target="_blank" rel="noopener noreferrer" href={trafficSource}>경기도 교통지도 열기</a>
    </div>
    {!feed ? <p>도로 상황을 불러오고 있어요.</p> : !fresh ?
      <p>최근 10분 안에 관측된 도로 정보가 없어요. 경기도 교통지도나 CCTV에서 이동할 구간을 확인하세요.</p> :
      <><p className="small">색선은 도로명이 같은 관측 구간의 평균입니다. 방향별 속도는 다를 수 있어요. 색선이 없는 도로는 소통 상태를 판정하지 않아요.</p>
        {main.map(render)}
        {!!other.length && <details><summary>다른 도로 {other.length}곳</summary>{other.map(render)}</details>}
      </>}
    <WorkList />
    <MobilityGuide />
    <p className="small muted">국가교통정보센터 관측 · 경기도 소통 기준 적용</p>
  </section>;
}
