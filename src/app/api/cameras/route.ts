import { overBudget } from "@/lib/request-budget";
import { getCameras } from "@/lib/live/cameras";
import { matchCamera } from "@/lib/map/camera-points";
import sites from "@/lib/map/traffic-cameras.json";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const point = params.get("point");
  let id = params.get("id");
  if (params.size > 1 || (params.size && point === null && id === null)) {
    return Response.json({available:false,url:null},{headers:{"Cache-Control":"private, no-store"}});
  }
  const blocked = overBudget(request,"cameras");
  if (blocked) return blocked;
  if (point !== null) {
    // A cold #cctv link can resolve in one round trip. Both lookups share
    // the server directory and only the selected stream ever leaves it.
    const unavailable = () => Response.json({available:false, url:null}, {
      headers: { "Cache-Control": "private, no-store" },
    });
    const site = sites.items.find(item => item.slug === point && item.itsName);
    if (!site) return unavailable();
    const directory = await getCameras(null, host);
    const selected = matchCamera(site, directory.items ?? []);
    if (!selected) return unavailable();
    id = selected.id;
  }
  return Response.json(await getCameras(id, host), {
    headers: { "Cache-Control": id === null ? "public, max-age=60" : "private, no-store" },
  });
}
