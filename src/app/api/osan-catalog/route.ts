import { publicCatalog } from "@/lib/public-exposure";
import data from "@/lib/osan-catalog.json";
import stores from "@/lib/bag-stores.json";
import parking from "@/lib/map/parking.json";

export const dynamic="force-static";

const items = [
  {
    id: "bag-stores", name: "종량제봉투 판매소", provider: "오산도시공사", url: stores.url,
    updated: stores.asOf, count: stores.rows.length,
    rows: stores.rows.map(({ name, address, dong }) => [name, address, "", dong]),
  },
  {
    id: "parking", name: "공영주차장", provider: "오산도시공사 주차포털", url: parking.url,
    updated: parking.asOf, count: parking.rows.length,
    rows: parking.rows.map(p => [p.name, p.address, "", p.free, p.fee, p.hours, String(p.spaces)]),
  },
  ...publicCatalog(data.items),
];

export function GET(){
  return Response.json({ asOf:data.asOf, items },{headers:{"Cache-Control":"public, max-age=3600"}});
}
