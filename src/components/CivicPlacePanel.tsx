import { WorkDetail } from "./WorkGuide";
import Image from "next/image";
import { SchoolMeals } from "./SchoolMeals";
import { FacilityDetails, hasFacilityDetails } from "./FacilityDetails";
import { VisitLink } from "./PlaceDetails";
import { roadAddress } from "@/lib/place-format";
import type { HomeMarker } from "./CityMap";
import civicLinks from "@/lib/map/civic-links.json";
import { haversineM } from "@/lib/format";

export function CivicPlacePanel({ marker, home, compact, excludeNotices, pinControl }: { pinControl?:React.ReactNode; compact?:boolean; excludeNotices?:{url?:string|null}[]; marker: HomeMarker; home: {lat:number;lon:number}|null }) {
  const [name, address, note] = marker.lines ?? [marker.label, "", ""];
  const school = marker.id.startsWith("civic:school:");
  const city = hasFacilityDetails(name);
  const links = !school && city ? [] : civicLinks.filter(entry => name.split(" · ").includes(entry.name));
  const metres = home ? Math.round(haversineM(home.lat, home.lon, marker.lat, marker.lon)) : 0;
  const distance = metres >= 1000 ? (metres / 1000).toFixed(1) + "km" : metres + "m";
  return <section className="civic-place" aria-label={school ? "학교 안내" : "행정복지센터 안내"}>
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
      <VisitLink name={name} lat={marker.lat} lon={marker.lon}/>
      {links.map(entry=><a key={entry.name} target="_blank" rel="noopener noreferrer" href={entry.url}>
        {links.length>1 ? entry.name : school ? "학교 홈페이지" : "센터 안내"} ↗
      </a>)}
      {links.length===1 && links[0].menu && (!school || links[0].label!=="급식 안내") && <a target="_blank" rel="noopener noreferrer" href={links[0].menu}>{links[0].label} ↗</a>}
    </div>
    {school && <SchoolMeals name={name}/>}
    {city && <FacilityDetails name={name} excludeNotices={excludeNotices}/>}
  </section>;
}
