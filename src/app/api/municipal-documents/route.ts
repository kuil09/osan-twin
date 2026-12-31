import { portalList } from "@/lib/live/portal-board";

export const dynamic = "force-dynamic";

// The route accepts only a named public listing. It cannot proxy arbitrary
// links, perform searches, or fetch individual attachments on a visitor's behalf.
export async function GET(request:Request) {
  const params= new URL(request.url).searchParams;
  const kind=params.get("kind");
  if(params.size!==1 || (kind!=="minutes" && kind!=="manual")) {
    return new Response(null,{status:400});
  }
  const result=await portalList(kind);
  return Response.json(result ?? {items:[],fetchedAt:null,stale:true},{
    headers:{"Cache-Control": result ? "public, max-age=300, s-maxage=1800" : "public, max-age=30, s-maxage=60"},
  });
}
