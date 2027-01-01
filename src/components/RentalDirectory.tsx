"use client";

import Image from "next/image";
import { useState } from "react";
import { clayIcon } from "@/lib/clay-icons";
import { rentalId } from "@/lib/share-eligibility";
import { rentalPlaces, type RentalPlace } from "@/lib/osan-rentals";
import { OsanRentals } from "./OsanRentals";
import styles from "./osan-rentals.module.css";

const groups = [
  {kind:"tool", name:"공구", icon:"construction", help:"가까운 대여소를 열어 공구 종류와 빌리는 방법을 확인하세요."},
  {kind:"room", name:"도서관 공간", icon:"library", help:"이용 인원과 용도에 맞는 방을 고르면 오산시 교육포털에서 신청할 수 있어요."},
  {kind:"device", name:"측정기", icon:"clinic", help:"방문 전에 담당자에게 이용 시간과 반출 여부를 문의하세요."},
] as const;

export function RentalDirectory({ sharedId }: { sharedId?: string } = {}) {
  const [dismissed, dismiss] = useState<string>();
  const [kind,setKind]=useState<RentalPlace["kind"]>("tool");
  if (sharedId && dismissed !== sharedId) {
    const place = rentalPlaces.find(site => rentalId(site) === sharedId);
    return <div className={styles.directory}>
      <h2>공공시설·물품 대여</h2>
      <div className={styles.switcher}>
        <button type="button" style={{gridColumn:"1 / -1"}} onClick={() => {
          setKind(place?.kind ?? "tool");
          dismiss(sharedId);
        }}>대여시설 목록으로</button>
      </div>
      {place ? <OsanRentals key={sharedId} focusedId={sharedId}/> :
        <p role="status">공유받은 시설이 현재 대여 목록에 없어요.</p>}
    </div>;
  }
  return <div className={styles.directory}>
    <h2>공공시설·물품 대여</h2>
    <div className={styles.switcher} role="group" aria-label="대여 종류">
      {groups.map(group=><button key={group.kind} type="button" aria-pressed={kind===group.kind}
        onClick={()=>setKind(group.kind)}>
        <Image width={32} height={32} unoptimized alt="" src={clayIcon(group.icon)}/>
        {group.name}
        <small>{rentalPlaces.filter(place=>place.kind===group.kind).length}곳</small>
      </button>)}
    </div>
    <p>{groups.find(group=>group.kind===kind)?.help}</p>
    <OsanRentals key={kind} kind={kind}/>
  </div>;
}
