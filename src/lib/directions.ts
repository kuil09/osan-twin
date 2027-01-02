export type Destination = {
  name: string; lat: number; lon: number;
  address?: string; precision?: string;
};
export type Device = "android" | "ios" | "desktop";
export type TravelMode = "public" | "walk" | "car";

// Accept only the public, coordinate-backed fallback links we render. Never use
// surrounding text (which may include a home distance), the current URL or GPS.
export function readDestination(href:string, address?:string, precision?:string):Destination | undefined {
  const match = /^https:\/\/map\.kakao\.com\/link\/to\/([^/,?#]+),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(href);
  if (!match) return;
  const lat=Number(match[2]), lon=Number(match[3]);
  if (lat<33 || lat>39 || lon<124 || lon>132) return;
  let name:string;
  try { name=decodeURIComponent(match[1]).trim(); } catch { return; }
  if (!name || /[\p{Cc}]/u.test(name)) return;
  return {name,lat,lon,address:address?.trim() || undefined,precision:precision?.trim() || undefined};
}

export function deviceFor(userAgent:string,touchPoints:number):Device {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent) || /Macintosh/.test(userAgent) && touchPoints>1) return "ios";
  return "desktop";
}

export function naverRoute({name,lat,lon}:Destination, device:Exclude<Device,"desktop">, mode:TravelMode, origin:string) {
  const query=`dlat=${lat}&dlng=${lon}&dname=${encodeURIComponent(name)}&appname=${encodeURIComponent(origin)}`;
  const path=`route/${mode}?${query}`;
  return device==="ios" ? `nmap://${path}` :
    `intent://${path}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;end`;
}

export function destinationLinks({lat,lon,address,name}:Destination) {
  const point=encodeURIComponent(`${lat},${lon}`);
  return {
    naver: "https://map.naver.com/p/search/"+encodeURIComponent(address || name),
    google: "https://www.google.com/maps/dir/?api=1&destination="+point,
    apple: "https://maps.apple.com/?ll="+point+"&q="+encodeURIComponent(name),
  };
}

export function naviDestination({name,lat,lon}:Destination) {
  return {name,x:lon,y:lat,coordType:"wgs84" as const};
}
