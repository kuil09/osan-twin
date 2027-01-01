import directory from "./daiso.json";
import marts from "./marts.json";
import type { Site } from "./sites";

// Keep share links and saved places stable if the official sort order changes.
// A shared address links two destinations without adding a second footprint.
const branches: Record<string, {id: string; hostId?: string}> = {
  "다이소 궐동점": {id:"daiso-gwol"},
  "다이소 세마대사거리점": {id:"daiso-sema"},
  "다이소 오산점": {id:"daiso-osan"},
  "다이소 오산원동점": {id:"daiso-wondong"},
  "다이소 오산농민마트점": {id:"daiso-nongmin", hostId:"callmart"},
  "다이소 홈플러스오산점": {id:"daiso-homeplus", hostId:"homeplus-osan"},
};

export const daisoStores: Site[] = directory.stores.map(({floors, services, ...store}) => {
  const {id, hostId} = branches[store.name];
  // A unit inside Homeplus cannot open on a building closure day. Neither
  // its holiday hours nor Callmart's hours are implied by co-location.
  const mall: Site | undefined = marts.find(m => m.id === hostId);
  return {
    ...store, id, category:"생활용품점", model:"daiso", note:"",
    daiso:{floors, services, hostId},
    phoneLabel:store.phone === "1522-4400" ? "다이소 고객만족실" : "매장 전화",
    checkedAt:directory.checkedAt, coordDate:directory.checkedAt,
    url:directory.url, hoursSource:directory.url, coordSource:directory.url,
    ...(mall && {
      closedWednesdays:mall.closedWednesdays, closureCalendar:mall.closureCalendar,
      reportedClosures:mall.reportedClosures,
    }),
  };
});

export const daisoTenants = new Map(daisoStores.flatMap(s =>
  s.daiso?.hostId ? [[s.daiso.hostId, s] as const] : []
));
