import type { Metadata } from "next";
import { MarketGuide } from "./MarketGuide";

export const metadata: Metadata = {
  title: "오산오색시장 안 지도 | 오산 트윈",
  description: "빨강길, 녹색길, 미소거리, 아름거리, 맘스거리의 온누리 가맹점과 시장 주변 주차장, 화장실, 정류장을 살펴보세요.",
};

export default function MarketPage() {
  return <MarketGuide />;
}
