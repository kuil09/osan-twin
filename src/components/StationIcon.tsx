import Image from "next/image";

export const modes=[
  {id:"metro",label:"1호선 전철"},
  {id:"rail",label:"일반열차"},
  {id:"coach",label:"시외·공항버스"},
] as const;
export type StationMode=typeof modes[number]["id"];

export function StationIcon({mode}:{mode:StationMode}) {
  return <Image className="station-vehicle" alt="" unoptimized width={56} height={40}
    src={"/clay/station-"+mode+".webp"} draggable={false}/>;
}
