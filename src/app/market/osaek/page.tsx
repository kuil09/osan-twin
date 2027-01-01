import { selectedPublicPlace,sharedMetadata,socialMeta,type SharedQuery } from "@/lib/shared-page";
import {publicOrigin} from "@/lib/share";
import type { Metadata } from "next";
import { MarketGuide } from "./MarketGuide";

const market = {
  title: "오산오색시장 안 지도 | 오산 트윈",
  description: "빨강길, 녹색길, 미소거리, 아름거리, 맘스거리의 온누리 가맹점과 시장 주변 주차장, 화장실, 정류장을 살펴보세요.",
};

export async function generateMetadata(props:SharedQuery):Promise<Metadata> {
  const shared=await selectedPublicPlace(props,true);
  return shared ? sharedMetadata(shared) : socialMeta(market.title,market.description,publicOrigin+"/market/osaek");
}

export default async function MarketPage(props:SharedQuery) {
  const shared=await selectedPublicPlace(props,true);
  return <MarketGuide shared={shared?.id}/>;
}
