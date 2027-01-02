// Keep the worker's last-observation clock and the public reading on the
// same AirKorea row. The upstream can include blanks and a day-ending 24:00.
const hour = 3_600_000;

export function airStamp(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d (?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(value)) return NaN;
  const date = value.slice(0,10);
  const midnight = Date.parse(date);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10) !== date) return NaN;
  return midnight + (Number(value.slice(11,13))-9)*hour + Number(value.slice(14))*60_000;
}

function concentration(value:unknown) {
  if (typeof value==="number") return Number.isFinite(value) && value>=0;
  return typeof value==="string" && /^\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value));
}

type Entry = Record<string,unknown>;
export function latestAirReading(items:Entry[], now=Date.now()) {
  let best:{at:number; row:Entry}|undefined;
  for (const item of items) {
    if (!item || (item.stationName!=null && item.stationName!=="오산동")) continue;
    const at=airStamp(item.dataTime);
    if (!Number.isFinite(at) || at>now || (best && at<=best.at)) continue;
    const coarse=concentration(item.pm10Value), fine=concentration(item.pm25Value);
    if (!coarse && !fine) continue;
    best={at,row:{...item,pm10Value:coarse?item.pm10Value:null,pm25Value:fine?item.pm25Value:null}};
  }
  return best;
}

export function currentAir(stamp:number, now=Date.now()) {
  return stamp<=now && now-stamp<3*hour;
}
