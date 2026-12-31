// Location freshness is independent of the much shorter arrival prediction TTL.
export const POSITION_TTL = 10 * 60_000;
export const GBIS_SEARCH = "https://gbis.go.kr/gbis2014/schBus.action";

export type MapVehicle = {
  id: string;
  route_id: string;
  route_no: string;
  is_village: boolean;
  lat: number;
  lon: number;
  station_name?: string;
  next_stop: string;
  collected_at: string;
};
export type RouteInfo = {
  id: string; route_no: string; is_village: boolean; running: number | null;
  tago?: boolean; position_at?: string | null;
};
export type PositionFeed = {
  collected_at: string;
  mode: string;
  stale?: boolean;
  hide_positions?: boolean;
  buses: MapVehicle[];
  routes: RouteInfo[];
};

export function currentPosition(stamp: string, now = Date.now()) {
  const age = now - Date.parse(stamp);
  return age >= -30_000 && age < POSITION_TTL;
}

// A platform switch can reuse a route number or a vehicle ID. Only keep
// the selected vehicle when the new batch confirms both identifiers.
export function selectedVehicle(buses: MapVehicle[], selected?: Pick<MapVehicle,"route_id"|"id">, now = Date.now()) {
  if (!selected?.id) return;
  return buses.find(bus=>bus.id===selected.id && bus.route_id===selected.route_id && currentPosition(bus.collected_at,now));
}

export function positionView(feed: PositionFeed | null, now = Date.now()) {
  const available = feed?.mode==="live" && !feed.hide_positions && !feed.stale;
  let oldest = Infinity;
  const valid = new Set<string>();
  const routes = feed?.routes ?? [];
  for (const route of routes) {
    // Older cached responses carry just one lower bound for the whole batch.
    const at = route.position_at === undefined ? feed?.collected_at : route.position_at;
    if (!available || !at || !currentPosition(at,now)) continue;
    valid.add(route.id);
    oldest = Math.min(oldest, Date.parse(at));
  }
  const counts = new Map<string,number>();
  const buses = (feed?.buses ?? []).filter(bus=>valid.has(bus.route_id) && currentPosition(bus.collected_at,now));
  for (const bus of buses) {
    oldest = Math.min(oldest, Date.parse(bus.collected_at));
    counts.set(bus.route_id, (counts.get(bus.route_id) ?? 0)+1);
  }
  return {
    routes:routes.map(route=>({...route,running:counts.get(route.id) ?? null})), buses,
    time:Number.isFinite(oldest) ? new Date(oldest).toISOString() : "",
    expiresAt:oldest+POSITION_TTL,
  };
}
