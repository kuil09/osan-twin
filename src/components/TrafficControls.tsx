"use client";

import { WorkList } from "./WorkGuide";
import { CameraButtons, cameraGroups, CameraPanel, type CameraProps } from "./CameraPanel";
import { formatClock, formatDateTime } from "@/lib/format";
import { isTrafficFresh, trafficLevels, trafficSource, trafficStyle } from "@/lib/map/traffic-lines";
import type { RoadFeed } from "./Traffic";
import { MobilityGuide } from "./MobilityGuide";
import "./traffic-controls.css";

type ControlProps = { feed: RoadFeed | null; onOpen: (panel: "traffic") => void };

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
    <button type="button" aria-label="도로 상황·CCTV" onClick={() => onOpen("traffic")}>
      <b>도로 상황·CCTV</b>{fresh && <Legend />}
    </button>
  </nav>;
}

// Match approved road names only. A junction's nearest road may be a different
// carriageway, and a road-wide mean cannot describe a single camera's lane.
const roadNames: Record<string,string> = {"국도 1호선":"경기대로", "수도권제2순환선":"수도권제2순환고속도로"};
const corridors = ["동부대로","성호대로","오산로","남부대로","대원로"];

type Reading = {road:string; speed:number; state:NonNullable<ReturnType<typeof trafficStyle>>};
function Status({reading:{state,speed}}:{reading:Reading}) {
  return <span className="road-reading">
    <small>{speed} km/h</small>
    <b className={state.tone}>{state.label}</b>
  </span>;
}

export function Traffic({feed, cameras, camera, onCamera, closeCamera}: Pick<ControlProps,"feed"> & CameraProps & {
  cameras:boolean; onCamera:NonNullable<CameraProps["onCamera"]>;
}) {
  if (cameras) return <CameraPanel camera={camera} onCamera={onCamera} closeCamera={closeCamera}/>;
  const fresh = isTrafficFresh(feed);
  const readings = new Map<string,Reading>();
  if (fresh && feed) for (const {road,speed} of feed.roads) {
    const state = trafficStyle(road,speed);
    if (state) readings.set(road,{road,speed,state});
  }
  const hasData = readings.size > 0;
  const groups = cameraGroups.map(({road,points})=>{
    const name = roadNames[road] ?? road;
    const reading = road==="시내 교차로" ? undefined : readings.get(name) ?? readings.get(road);
    if (reading) readings.delete(reading.road);
    return {road, name, points, reading};
  });
  const main = corridors.flatMap(name=>readings.get(name) ?? []);
  const others = Array.from(readings.values()).filter(row=>!corridors.includes(row.road));
  const render = (row:Reading) => <div key={row.road} className="road-status">
    <span>{row.road}</span><Status reading={row}/>
  </div>;
  return <section className="traffic-view traffic-overview" aria-label="도로별 소통과 CCTV">
    <div className="road-summary">
      <span aria-live="polite">{!feed ? "도로 소통 정보를 불러오고 있어요." : hasData && feed.fetchedAt ?
        <><b>{formatDateTime(feed.fetchedAt)} 관측</b> · 양방향 평균</> :
        "최근 10분간 도로 소통 자료가 없어요."}</span>
      <span>CCTV 지점을 누르면 영상이 바로 열려요.</span>
    </div>
    <nav className="street-guides" aria-label="도로 이용 안내">
      <a href="#services/ice">결빙 이력·제설함</a>
      <a href="#services/inspection">자동차검사소</a>
    </nav>
    <div className="camera-list">
      {groups.map(({road,name,points,reading})=>{
        const buttons=<div className="camera-road" role="group" aria-label={road}>
          <CameraButtons points={points} choose={onCamera}/>
        </div>;
        if (road==="시내 교차로") return <div key={road} className="road-junctions">
          <h3>{road}</h3>{buttons}
        </div>;
        return <details className="road-group" key={road}>
          <summary>
            <span className={reading ? "road-status" : undefined}>
              <span>{road==="국도 1호선" ? name+" (국도 1호선)" : road}</span>
              {reading && <Status reading={reading}/>}
            </span>
            <strong>CCTV {points.length}</strong>
          </summary>
          {buttons}
        </details>;
      })}
    </div>
    {main.map(render)}
    {!!others.length && <details><summary>다른 도로 {others.length}곳</summary>{others.map(render)}</details>}
    {hasData && <p className="small muted">국가교통정보센터의 10분 이내 관측값에 경기도 소통 기준을 적용해요. 도로별 평균은 지점·방향에 따라 다를 수 있고, 색선이 없는 도로는 판정하지 않아요.</p>}
    <a className="more-traffic" target="_blank" rel="noopener noreferrer" href={trafficSource}>경기도 교통지도 열기 ↗</a>
    <WorkList />
    <MobilityGuide />
  </section>;
}
