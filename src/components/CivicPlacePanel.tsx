import { AroundFacility,type ShowService } from "./ServiceLinks";
import { SharePlace } from "./SharePlace";
import { civicShare } from "@/lib/share-visit";
import { useState } from "react";
import { PinButton } from "./PinButton";
import { WorkDetail } from "./WorkGuide";
import Image from "next/image";
import dynamic from "next/dynamic";
import { FacilityDetails, hasFacilityDetails } from "./FacilityDetails";
import { VisitLink } from "./PlaceDetails";
import { roadAddress } from "@/lib/place-format";
import type { HomeMarker } from "./CityMap";
import civicLinks from "@/lib/map/civic-links.json";
import { haversineM } from "@/lib/format";

const SchoolMeals = dynamic(() => import("./SchoolMeals").then(m=>m.SchoolMeals), {
  loading: () => <p role="status">학교 정보를 불러오고 있어요.</p>,
});

export function CivicPlacePanel({ showService, marker, home, compact, excludeNotices, pins }: { showService:ShowService; pins:string[]; compact?:boolean; excludeNotices?:{url?:string|null}[]; marker: HomeMarker; home: {lat:number;lon:number}|null }) {
  const [label, address, note] = marker.lines ?? [marker.label, "", ""];
  const school = marker.id.startsWith("civic:school:");
  const choices = school ? label.split(" · ") : [label];
  const [selected, choose] = useState("");
  const name = choices.includes(selected) ? selected : choices[0];
  const pinId = school ? "civic:school:" + name : marker.id;
  const pinControl = <PinButton key={pinId} id={pinId} name={name} pins={pins}/>;
  const city = hasFacilityDetails(name);
  const links = !school && city ? [] : civicLinks.filter(entry => name.split(" · ").includes(entry.name));
  const metres = home ? Math.round(haversineM(home.lat, home.lon, marker.lat, marker.lon)) : 0;
  const distance = metres >= 1000 ? (metres / 1000).toFixed(1) + "km" : metres + "m";
  return <section className="civic-place" aria-label={school ? "학교 안내" : "행정복지센터 안내"}>
    {choices.length>1 && <div role="group" aria-label="학교 선택" className="campus-schools">
      {choices.map(item=><button key={item} type="button" aria-pressed={item===name}
        onClick={()=>choose(item)}>{item}</button>)}
    </div>}
    {!compact && <div className="place-head">
      <Image unoptimized src={marker.image} width={42} height={42} alt="" />
      <div><h2>{name}</h2>{home && <span className="small muted">우리집에서 직선 {distance}</span>}</div>
      {pinControl}
    </div>}
    {compact && pinControl}
    <p>{roadAddress(address)}</p>
    {school && !compact && <WorkDetail name={name}/>}
    {note && (school || !city) && <p className="small">{note}</p>}
    <div className="visit-actions">
      <VisitLink name={name} address={roadAddress(address)} lat={marker.lat} lon={marker.lon}/>
      <SharePlace kind={school ? "school" : "office"} id={name} name={name} address={roadAddress(address)} {...civicShare(name,school)}/>
      {links.map(entry=><a key={entry.name} target="_blank" rel="noopener noreferrer" href={entry.url}>
        {links.length>1 ? entry.name : school ? "학교 홈페이지" : "센터 안내"} ↗
      </a>)}
      {links.length===1 && links[0].menu && (!school || links[0].label!=="급식 안내") && <a target="_blank" rel="noopener noreferrer" href={links[0].menu}>{name.endsWith("대학교") ? "학사일정" : links[0].label} ↗</a>}
    </div>
    <AroundFacility open={showService} point={{name,lat:marker.lat,lon:marker.lon}}
      kinds={school ? ["yellow","care"] : ["kiosk","charger"]}/>
    {school && <SchoolMeals name={name}/>}
    {city && <FacilityDetails name={name} excludeNotices={excludeNotices}/>}
  </section>;
}
