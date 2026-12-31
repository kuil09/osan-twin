import data from "@/lib/osan-catalog.json";
import stores from "@/lib/bag-stores.json";
import parking from "@/lib/map/parking.json";
import { catalogSections, sellerAddress } from "@/lib/catalog-sections";

export const dynamic = "force-static";
export const dynamicParams = false;
export function generateStaticParams() {
  return catalogSections.map(([category]) => ({category}));
}

// Split the browsing payload. The full historical /api/osan-catalog
// remains available to data clients, not fetched on a resident's first tap.
export async function GET(_: Request, { params }: { params: Promise<{category:string}> }) {
  const { category } = await params;
  if (!catalogSections.some(([id])=>id === category)) return new Response(null,{status:404});
  const item = category === "bag-stores" ? {
    id:category, name:"종량제봉투 판매소", updated:stores.asOf,
    rows:stores.rows.map(row=>[row.name,sellerAddress(row.address),"",row.dong,row.road || "",
      row.lat?.toString() || "",row.lon?.toString() || ""]),
  } : category === "parking" ? {
    id:category,name:"공영주차장",updated:parking.asOf,
    rows:parking.rows.map(p=>[p.name,p.address,"",p.free,p.fee,p.hours,String(p.spaces)]),
  } : data.items.find(i=>i.id===category);
  if (!item?.rows.length) return new Response(null,{status:404});
  const { id,name,updated,rows } = item;
  return Response.json({ id,name,updated,rows },{headers:{"Cache-Control":"public, max-age=3600"}});
}
