import { isCurrentWeather, mapWeatherProps } from "@/lib/weather-status";
import type { WeatherView } from "@/lib/live/openmeteo";

export const serviceInfo = {
  kiosk: ["무인민원발급기", "발급 서류·이용시간"],
  shelter: ["민방위 대피소", "지하 위치·대피 안내"],
  charger: ["전동휠체어 충전", "충전 위치·이동지원"],
  ice: ["겨울철 도로", "결빙 이력·제설함"],
  grit: ["제설함", "설치 위치·수량"],
  yellow: ["옐로카펫", "어린이 횡단 대기 공간"],
  care: ["지역아동센터", "방과 후 돌봄 문의"],
  inspection: ["자동차검사소", "검사 종류·문의"],
} as const;

export type Service = keyof typeof serviceInfo;
export const guideTopics = (Object.keys(serviceInfo) as Service[]).filter(kind=>kind!=="grit");
export const serviceHash = (kind?:Service) => kind ? "#services/"+kind : "#services";
export function serviceRoute(hash:string) {
  const kind=hash.slice("#services/".length);
  return hash.startsWith("#services/") && Object.hasOwn(serviceInfo,kind) ? kind as Service : undefined;
}

export type Anchor = { lat:number; lon:number; name:string };
export type GuideView = {
  kind:Service;
  from?:Anchor;
  day?:string;
  filter?:string;
  query?:string;
  point?:string;
  map?:boolean;
};

export function winterShortcut(weather:WeatherView, now:number) {
  if (!isCurrentWeather(weather,now)) return false;
  const {weather:sky}=mapWeatherProps(weather,now);
  return sky==="snow" || sky==="sleet" || (weather.temp_c!=null && weather.temp_c<=0);
}
