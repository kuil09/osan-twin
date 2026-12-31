import type { FeatureCollection } from "geojson";
import type { TerrainGrid } from "./project";

export async function loadJson<T>(file: string, signal?: AbortSignal) {
  // Keep archive decoding independent of the hosting layer's HTTP compression.
  const archive = typeof DecompressionStream !== "undefined";
  const response = await fetch(`/api/data/${file}?view=map${archive ? "&format=gzip" : ""}`, {signal});
  if (!response.ok) throw new Error(`${file} 불러오기 실패`);
  if (archive && response.body) {
    return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json() as Promise<T>;
  }
  return response.json() as Promise<T>;
}

function readBaseLayers(signal:AbortSignal) {
  return Promise.all([
    loadJson<TerrainGrid>("terrain.json", signal),
    loadJson<FeatureCollection>("buildings.geojson", signal),
    loadJson<FeatureCollection>("roads.geojson", signal),
    loadJson<FeatureCollection>("water.geojson", signal),
    loadJson<FeatureCollection>("landuse.geojson", signal),
    loadJson<FeatureCollection>("dong_stats.json", signal),
  ]);
}

// One batch per mounted map. The /map shell can start the six requests while
// the renderer chunk loads. The renderer takes ownership of the promise, so
// the loader doesn't retain decoded geometry once the scene is built.
export function createBaseRequest() {
  let controller:AbortController | undefined;
  let pending:ReturnType<typeof readBaseLayers> | undefined;

  function start() {
    const current=controller=new AbortController();
    const timer=window.setTimeout(()=>current.abort(),45_000);
    return readBaseLayers(current.signal).catch(error=>{
      current.abort();
      throw error;
    }).finally(()=>window.clearTimeout(timer));
  }

  function prepare() {
    if (controller) return;
    pending=start();
    // A failure before the chunk loads must be observed by take(), once.
    void pending.catch(()=>{});
  }
  function take() {
    const batch=pending;
    pending=undefined;
    return batch ?? start();
  }
  function cancel() {
    controller?.abort();
    controller=undefined;
    pending=undefined;
  }
  return {prepare,take,cancel};
}

export type BaseRequest = ReturnType<typeof createBaseRequest>;
