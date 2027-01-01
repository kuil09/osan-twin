import { hourText } from "@/lib/live/hours";
import { daisoStores } from "@/lib/map/daiso";
import { siteActivity } from "@/lib/map/site-status";
import type { Site } from "@/lib/map/sites";
import { useLocalClock } from "@/lib/use-local-clock";

function branchTime(site:Site, at:Date) {
  return siteActivity(site,at).text || "평소 "+hourText(site.hours);
}

export function DaisoTenant({shop}:{shop:Site}) {
  const now=useLocalClock();
  return <a className="branch-tenant" href={"#site-"+shop.id}>
    <span><b>{shop.name}</b><small>같은 건물 {shop.daiso?.floors}층 · {branchTime(shop,now)}</small></span>
    <span aria-hidden="true">›</span>
  </a>;
}

export function DaisoDetails({shop}:{shop:Site}) {
  const now=useLocalClock();
  const info=shop.daiso;
  if (!info) return null;
  return <div className="branch-info">
    {!!info.services.length && <ul aria-label="이용할 수 있는 서비스">
      {info.services.map(name=><li key={name}>{name}</li>)}
    </ul>}
    <a className="branch-stock" href="https://prdm.daisomall.co.kr/ms/msb/SCR_MSB_0011?tab=tab2" target="_blank" rel="noopener noreferrer">
      다이소몰에서 재고 조회 <span aria-hidden="true">↗</span>
    </a>
    <p className="small muted">상품을 선택하고 매장명에 ‘{shop.name.replace("다이소 ","")}’을 입력하세요.</p>
    <details>
      <summary>오산의 다른 다이소 {daisoStores.length-1}곳</summary>
      {daisoStores.filter(s=>s.id!==shop.id).map(branch=>
        <a href={"#site-"+branch.id} key={branch.id}>
          <span><b>{branch.name}</b><small>{branch.address.replace("경기도 오산시 ","")} · {branch.daiso?.floors}층</small></span>
          <span>{branchTime(branch,now)} ›</span>
        </a>
      )}
    </details>
  </div>;
}
