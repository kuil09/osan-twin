import type { ReactNode } from "react";
import { municipalEntries, recentBulletins, type Facility, type FacilityNotice } from "@/lib/map/municipal";
import type { ParkSite } from "@/lib/map/parks";
import { seoulDay } from "@/lib/service-day";
import { FamilyVisit } from "./FamilyVisit";
import "./facility-details.css";

function lookup(name: string) {
  const normalized = name.trim();
  const entry = municipalEntries(normalized);
  // The map uses short branch names, while the official directory includes 오산시.
  if (!entry.main && normalized.endsWith("도서관")) {
    return municipalEntries("오산시 " + normalized.replace(/^오산시\s*/, ""));
  }
  return entry;
}

export function hasFacilityDetails(name: string) {
  const { main, park, tenants } = lookup(name);
  return Boolean(main || park || tenants.length);
}

export function facilityCount(name:string,today:string) {
  const {main,tenants} = lookup(name);
  return (main ? [main,...tenants] : tenants).reduce((n,item)=>n+recentBulletins(item,today).length,0);
}

function Link({ url, children }: { url: string; children: ReactNode }) {
  return <a href={url} target="_blank" rel="noopener noreferrer">{children}<span aria-hidden="true"> ↗</span></a>;
}

function Contact({ phone, label }: { phone: string; label?: string }) {
  const representative = phone.replace(/\D/g, "") === "03180368036";
  const purpose = representative && !label?.includes("대표") ? "오산시 대표" : label || "전화 문의";
  return (
    <a className="facility-phone" href={"tel:" + phone}>
      <span>{purpose}</span><b>{phone}</b>
    </a>
  );
}

function NoticeRows({ items, board }: { items: FacilityNotice[]; board?: string }) {
  return <ul className="facility-notices">
    {items.map(item => {
      const listOnly = item.url.split("#")[0] === board;
      return <li key={item.url + item.title}>
        <a href={item.url} target="_blank" rel="noopener noreferrer" title={item.title}>
          <time dateTime={item.date}>{item.date.replaceAll("-", ".")}</time>
          <span>{item.title}</span>
          <small>{listOnly ? "목록에서 보기" : "↗"}</small>
        </a>
      </li>;
    })}
  </ul>;
}

function boardTitle(url: string) {
  if (url.includes("osanlibrary.go.kr/intro/")) return "도서관 통합 소식";
  if (url.includes("work.go.kr/osan/")) return "고용센터 공지";
  if (url.includes("osansports.or.kr/")) return "체육시설 통합 공지";
  if (url.includes("/csc/")) return "우리 동 소식";
  return "공지 게시판";
}

function Services({ item, today }: { item: Facility; today: string }) {
  const recent = recentBulletins(item, today);
  const older = (item.notices ?? []).filter(n => n.date <= today && !recent.includes(n))
    .sort((a, b) => b.date.localeCompare(a.date));
  const camping = item.name === "맑음터공원 캠핑장";
  const links = camping ? [] : (item.actions ?? []).filter(a =>
    a.url !== item.homepage && a.url !== item.noticeUrl && !item.notices?.some(n => n.url === a.url));
  return <>
    {item.placement && <p>{item.placement}</p>}
    {!camping && item.hours && <p>{item.hours}</p>}
    <FamilyVisit name={item.name} today={today} />
    <Contact label={item.phoneLabel} phone={item.phone} />
    <div className="facility-links">
      <Link url={item.homepage}>공식 홈페이지</Link>
      {links.map(action => <Link key={action.url} url={action.url}>{action.label}</Link>)}
    </div>
    {(item.noticeUrl || recent.length > 0) && <div className="facility-boards">
      {recent.length > 0 && <b>최근 공지</b>}
      {item.noticeUrl && <Link url={item.noticeUrl}>{boardTitle(item.noticeUrl)}</Link>}
    </div>}
    {recent.length > 0 && <NoticeRows items={recent} board={item.noticeUrl} />}
    {older.length > 0 && <details className="facility-archive">
      <summary>이전 공지</summary>
      <NoticeRows items={older} board={item.noticeUrl} />
    </details>}
    <small className="facility-source">
      {item.manager !== item.name && item.manager + " · "}{item.checkedAt} 확인
      {item.referenceDate && <> · 주소 대표점 기준일 {item.referenceDate}</>}
    </small>
  </>;
}

function ParkInfo({ park, main }: { park: ParkSite; main?: Facility }) {
  // The register's generic park description already lists all amenities.
  const custom = !park.note.includes("주요 시설은 ");
  const extra = custom ? park.amenities.filter(a => !park.note.includes(a)) : [];
  return <div className="facility-park">
    <p>{park.note}</p>
    {extra.length > 0 && <p>편의시설 · {extra.join(", ")}</p>}
    {park.phone !== main?.phone && <Contact phone={park.phone} label="공원 관리 문의" />}
    <div className="facility-links">
      {!main && <Link url={park.url}>공원 안내</Link>}
      <Link url={park.managerUrl}>{park.manager}</Link>
      <Link url={park.noticeUrl}>환경사업소 공지</Link>
    </div>
    <small className="facility-source"><Link url={park.areaSource}>도시공원 자료</Link> · {park.referenceDate} 기준</small>
  </div>;
}

export function FacilityDetails({ name }: { name: string }) {
  const { main, park, tenants } = lookup(name);
  if (!main && !park && !tenants.length) return null;
  const today = seoulDay(new Date()).date;
  return <section className="facility-details" aria-label={(park?.name ?? main?.name ?? name) + " 이용 안내"}>
    {park && <ParkInfo park={park} main={main} />}
    {main && <>
      {park && <h3>{main.name === "죽미체육공원" ? "체육시설 대관" : "기념관 관람"}</h3>}
      <Services item={main} today={today} />
    </>}
    {tenants.length > 0 && <>
      <h3>{main || park ? "같은 건물의 시설" : "이용할 시설을 선택하세요"}</h3>
      {tenants.map(item => {
        const floor = item.address?.match(/\d+층$/)?.[0] ?? item.placement?.match(/지하 \d+층/)?.[0];
        return <details key={item.name} className="facility-tenant">
          <summary>{item.name}{recentBulletins(item,today).length>0 && <b className="news-badge">{recentBulletins(item,today).length}</b>}{floor && <span> · {floor}</span>}</summary>
          <Services item={item} today={today} />
        </details>;
      })}
    </>}
  </section>;
}
