// Standard KMA Lambert conformal conic conversion (5 km grid).
export function toKmaGrid(lat: number, lon: number): { nx: number; ny: number } {
  const deg = Math.PI / 180;
  const re = 6371.00877 / 5.0;
  const slat1 = 30 * deg;
  const slat2 = 60 * deg;
  const olon = 126 * deg;
  const olat = 38 * deg;
  const sn =
    Math.log(Math.cos(slat1) / Math.cos(slat2)) /
    Math.log(Math.tan(Math.PI / 4 + slat2 / 2) / Math.tan(Math.PI / 4 + slat1 / 2));
  const sf = (Math.pow(Math.tan(Math.PI / 4 + slat1 / 2), sn) * Math.cos(slat1)) / sn;
  const ro = (re * sf) / Math.pow(Math.tan(Math.PI / 4 + olat / 2), sn);
  const ra = (re * sf) / Math.pow(Math.tan(Math.PI / 4 + (lat * deg) / 2), sn);
  let theta = lon * deg - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  return {
    nx: Math.floor(ra * Math.sin(theta) + 43 + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + 136 + 0.5),
  };
}

export const KMA_BASE = "https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstInfoService_2.0";
export const DEFAULT_GRID = toKmaGrid(37.1499, 127.0773); // Osan city hall: 62, 118

// Cells intersecting the Osan administrative boundary.
export const KMA_GRIDS = new Set([
  "60,118",
  "60,119",
  "61,117",
  "61,118",
  "61,119",
  "62,117",
  "62,118",
]);

export const KMA_PATHS = ["/kma/ncst", "/kma/ultrafcst", "/kma/vilage"];

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const KST = 9 * HOUR;

export function kmaBaseTime(path: string, now: number): { base_date: string; base_time: string } {
  let utc: number;
  if (path === "/kma/ncst") {
    // Published around 40 minutes past each hour.
    utc = Math.floor((now - 40 * MINUTE) / HOUR) * HOUR;
  } else if (path === "/kma/ultrafcst") {
    // Issued at HH:30, published around HH:45.
    utc = Math.floor((now - 45 * MINUTE) / HOUR) * HOUR + 30 * MINUTE;
  } else if (path === "/kma/vilage") {
    // Issued every three hours from 02:00 to 23:00 KST, published after 10 minutes.
    const local = new Date(now - 10 * MINUTE + KST);
    let hour = local.getUTCHours();
    local.setUTCMinutes(0, 0, 0);
    if (hour < 2) {
      local.setUTCDate(local.getUTCDate() - 1);
      hour = 23;
    } else {
      hour = 2 + 3 * Math.floor((hour - 2) / 3);
    }
    local.setUTCHours(hour);
    utc = local.getTime() - KST;
  } else {
    throw new Error("Unknown KMA endpoint");
  }
  const local = new Date(utc + KST);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    base_date: String(local.getUTCFullYear()) + pad(local.getUTCMonth() + 1) + pad(local.getUTCDate()),
    base_time: pad(local.getUTCHours()) + pad(local.getUTCMinutes()),
  };
}
