import type { FeatureCollection } from "geojson";
import type { TerrainGrid } from "./project";
import type { DataFile } from "../data";

// First 96 bits of SHA-256 over the public map bytes (including edits and
// attribution), before transport compression. check-map-cache.test.mjs
// recomputes these locally. Unchanged files survive unrelated releases.
export const mapRevisions = {
  "terrain.json": "18ae79c6d7e5482f21ab3aa2",
  "buildings.geojson": "8c70939556f283f89d15770c",
  "roads.geojson": "3445fe1184b70698c3530d16",
  "water.geojson": "027649409adef6efe525174d",
  "landuse.geojson": "8cee8fcbed99409afc2b385b",
  "dong_stats.json": "e1841d028cd37f956c8f028d",
  "stores.json": "bba75402f71ae03f41318c11",
  "facilities.geojson": "99cd46f55d28f7e1648609d2",
  "city_stats.json": "0c6645a4f27f834b1ed17c9e",
  "scenario_flood.json": "2b6e53fbb18ef62491d0f6f5",
} satisfies Partial<Record<DataFile, string>>;

type Revisions = typeof mapRevisions;
type LayerFile = keyof Revisions;
export function mapFileUrl(file: LayerFile, archive: boolean, revisions = mapRevisions) {
  return `/api/data/${file}?view=map${archive ? "&format=gzip" : ""}&v=${revisions[file]}`;
}

class RevisionChanged extends Error {
  revisions: Revisions;
  constructor(revisions: Revisions) {
    super("지도 자료가 갱신되었습니다.");
    this.revisions = revisions;
  }
}

// Never follow a replacement URL. A stale tab may only switch to the
// server's complete set of fixed-length revisions for our own file names.
let active = mapRevisions;
const layers = Object.keys(mapRevisions) as LayerFile[];

async function readLayer<T>(file: LayerFile, signal: AbortSignal | undefined, revisions: Revisions) {
  // Keep archive decoding independent of the hosting layer's HTTP compression.
  const archive = typeof DecompressionStream !== "undefined";
  const response = await fetch(mapFileUrl(file, archive, revisions), {signal, referrerPolicy: "no-referrer"});
  if (response.status === 409) {
    const next = (await response.json()).revisions;
    if (next && Object.keys(next).length === layers.length &&
      layers.every(key => typeof next[key] === "string" && /^[a-f0-9]{24}$/.test(next[key])) &&
      next[file] !== revisions[file]) throw new RevisionChanged(next);
  }
  if (!response.ok) throw new Error(`${file} 불러오기 실패`);
  if (archive && response.body) {
    return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json() as Promise<T>;
  }
  return response.json() as Promise<T>;
}

const baseFiles = ["terrain.json", "buildings.geojson", "roads.geojson",
  "water.geojson", "landuse.geojson", "dong_stats.json"] as const;

export async function loadJson<T>(file: LayerFile, signal?: AbortSignal) {
  const started = active;
  try {
    return await readLayer<T>(file, signal, started);
  } catch (error) {
    // Optional overlays can change independently, but an old scene must
    // never acquire an overlay intended for a different base.
    if (!(error instanceof RevisionChanged) || signal?.aborted ||
      baseFiles.some(key => started[key] !== error.revisions[key])) throw error;
    if (active === started) active = error.revisions;
    return readLayer<T>(file, signal, error.revisions);
  }
}

function readBaseLayers(signal: AbortSignal, revisions: Revisions) {
  return Promise.all([
    readLayer<TerrainGrid>(baseFiles[0], signal, revisions),
    readLayer<FeatureCollection>(baseFiles[1], signal, revisions),
    readLayer<FeatureCollection>(baseFiles[2], signal, revisions),
    readLayer<FeatureCollection>(baseFiles[3], signal, revisions),
    readLayer<FeatureCollection>(baseFiles[4], signal, revisions),
    readLayer<FeatureCollection>(baseFiles[5], signal, revisions),
  ]);
}

// One batch per mounted map. The /map shell can start the six requests while
// the renderer chunk loads. The renderer takes ownership of the promise, so
// the loader doesn't retain decoded geometry once the scene is built.
export function createBaseRequest() {
  let controller:AbortController | undefined;
  let pending:ReturnType<typeof readBaseLayers> | undefined;

  function start(retry = true): ReturnType<typeof readBaseLayers> {
    const current=controller=new AbortController();
    const timer=window.setTimeout(()=>current.abort(),45_000);
    return readBaseLayers(current.signal, active).catch(error=>{
      const cancelled = current.signal.aborted;
      current.abort();
      // A deployment between the HTML and the API must restart the whole
      // batch, at most once. Never revive an unmounted or timed-out map.
      if (retry && !cancelled && error instanceof RevisionChanged) {
        active = error.revisions;
        return start(false);
      }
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
