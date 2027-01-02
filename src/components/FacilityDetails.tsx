import type { ReactNode } from "react";
import { municipalEntries, recentBulletins, type Facility, type FacilityNotice } from "@/lib/map/municipal";
import { bulletinId } from "@/lib/map/venue-news";
import type { ParkSite } from "@/lib/map/parks";
import { seoulDay } from "@/lib/service-day";
import { CityHallGuide } from "./CityHallGuide";
import { OsanRentals } from "./OsanRentals";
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

type ListedNotice = { url?: string | null };

function visibleFacilities(name: string, excludeNotices?: ListedNotice[]) {
  const entries = lookup(name);
  if (!excludeNotices?.length) return entries;
  const shown = new Set(excludeNotices.map(n => bulletinId(n.url)).filter(Boolean));
  if (!shown.size) return entries;
  const keep = (row: ListedNotice) => !shown.has(bulletinId(row.url));
  const filter = (item: Facility) => ({
    ...item, notices: item.notices?.filter(keep), actions: item.actions?.filter(keep),
  });
  return { ...entries, main: entries.main && filter(entries.main), tenants: entries.tenants.map(filter) };
}

export function facilityCount(name:string,today:string,excludeNotices?: ListedNotice[]) {
  const {main,tenants} = visibleFacilities(name, excludeNotices);
  return (main ? [main,...tenants] : tenants).reduce((n,item)=>n+recentBulletins(item,today).length,0);
}

function Link({ url, children }: { url: string; children: ReactNode }) {
  if (url.startsWith("tel:")) return <a href={url}>{children}</a>;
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

// Schedules and notices from the sports operator (fmcs/21–23 and /108).
// A room-specific construction notice does not close the entire facility.
function SportsVisit({ item, today, recent }: { item: Facility; today: string; recent: FacilityNotice[] }) {
  const osan = item.name === "오산스포츠센터";
  const wondong = item.name === "원동초 스포츠센터";
  const segyo = item.name === "세교복지타운 수영장";
  const osaek = item.name === "오산오색문화체육센터";
  const jukmi = item.name === "죽미체육공원";
  const pool = osan || wondong || segyo;
  const rental = osan || osaek || jukmi || item.name === "오산종합운동장";
  if (!pool && !rental) return item.hours ? <p>{item.hours}</p> : null;
  const january = today.startsWith("2027-01");
  const winter = today.startsWith("2026-12") || january;
  const closed = wondong && winter;
  const notice = recent.find(n => /휴관|재개관|대관 중단/.test(n.title));
  const alert = closed
    ? "수영장 공사 휴관 · 2026년 12월 1일~2027년 1월 31일. 다목적실은 12월, 체육관은 1월에만 공사로 쉬어요."
    : osan && winter && today >= "2026-12-29" ? "2027년 1월 휴관 · 1일(신정), 3일·17일(정기 휴관)"
    : segyo && winter && today >= "2026-12-28" ? "2027년 1월 휴관 · 1일(신정), 10일·24일(정기 휴관)"
    : osaek && today >= "2026-11-29" && today <= "2027-03-31"
      ? `대·소체육관 대관 중단 ${today < "2027-01-18" ? "예정" : "안내"} · 2027년 1월 18일~3월 31일. 공사 일정에 따라 달라질 수 있어요.`
    : jukmi && notice?.through === "2027-01-01" ? "다목적체육관 재개관 예정일 · 2027년 1월 1일. 당일 이용은 공원에 문의하세요."
    : "";
  return <>
    {alert && <p className="sports-notice"><strong>{alert}</strong>{" "}
      {notice && <Link url={notice.url}>공식 공지</Link>}</p>}
    {item.hours && <p>{(pool || osaek) && <b>평소 센터 운영시간 · </b>}{item.hours}</p>}
    {pool && <details className="sports-schedule">
      <summary>{closed ? "평소 자유수영·강습 시간표" : "일일 자유수영과 강습 시간"}</summary>
      <p><b>일일 자유수영</b> · 휴관일 제외</p>
      <p>평일 {osan ? "06:00~10:50 · 12:00~14:50" : "06:00~08:50 · " + (segyo ? "14:00" : "14:30") + "~15:50"} · 18:00~20:50</p>
      <p>토요일 08:00~10:50 · 12:00~14:50 · 16:00~18:50</p>
      <p>일요일{!segyo && "·공휴일"} 10:00~12:50 · 14:00~16:50</p>
      <p>어린이(키 100cm 이상)는 토요일 2·3부와 일요일 1·2부에 이용할 수 있어요. 발권은 수영 종료 전에 마감해요.</p>
      {osan ? <p>발권부터 샤워까지 최대 3시간이에요. 주말·공휴일에는 월정기 회원도 일일권을 따로 구입하세요.</p>
        : <p>일일권 온라인 선착순 접수는 전날 11:30부터예요. 주말과 월요일은 직전 금요일 11:30부터 접수해요.</p>}
      <p><b>수영 강습</b> · 성인 새벽반은 월·수·금 또는 화·목 06:00~06:50이에요. 진도와 월별 모집 공지를 확인하고 강습을 따로 신청하세요.</p>
    </details>}
    {osaek && <p>일일 배드민턴은 평일 18:30~21:30에 운영해요. 이용 가능한 날짜는 월별 공지를 확인하세요. 강습은 별도 신청이에요.</p>}
    {rental && <details className="sports-schedule">
      <summary>{osan ? "다목적체육관 대관" : "대관 접수와 승인"}</summary>
      <p>{osan || osaek ? "관내 회원은 전달 1일, 관외 회원은 전달 11일부터 이용일 일주일 전까지 신청해요." : "이용하려는 달의 전달 1일부터 신청해요."} 접수 첫날이 휴일이면 다음 평일에 시작해요.</p>
      <p>온라인 접수는 평일 09:00~18:00예요. 달력의 빈칸은 예약 가능 표시가 아니에요. 사용 승인 후 요금을 납부하세요.</p>
    </details>}
  </>;
}

function Services({ item, today, featured }: { item: Facility; today: string; featured?:ReactNode }) {
  const recent = recentBulletins(item, today);
  const older = (item.notices ?? []).filter(n => n.date <= today && !recent.includes(n))
    .sort((a, b) => b.date.localeCompare(a.date));
  const camping = item.name === "맑음터공원 캠핑장";
  const links = camping ? [] : (item.actions ?? []).filter(a =>
    a.url !== item.homepage && a.url !== item.noticeUrl && !item.notices?.some(n => n.url === a.url));
  return <>
    {item.placement && <p>{item.placement}</p>}
    {item.manager === "오산도시공사" && !camping
      ? <SportsVisit item={item} today={today} recent={recent} />
      : !camping && item.hours && <p>{item.hours}</p>}
    <FamilyVisit name={item.name} today={today} />
    {item.name === "오산시청" && <CityHallGuide />}
    <Contact label={item.phoneLabel} phone={item.phone} />
    <div className="facility-links">
      <Link url={item.homepage}>공식 홈페이지</Link>
      {links.map(action => <Link key={action.url} url={action.url}>{action.label}</Link>)}
    </div>
    <OsanRentals placeName={item.name}/>
    {item.padStation && <details className="sports-schedule">
      <summary>공공생리대 위치·문의</summary>
      <p>{item.padStation.placement}에 보관함이 있어요.</p>
      <Contact label="공공생리대 문의" phone={item.padStation.phone} />
      <div className="facility-links">
        <Link url="https://www.gg.go.kr/contents/contents.do?ciIdx=1358&menuId=3162">경기도 공공생리대 지도</Link>
      </div>
    </details>}
    {(item.noticeUrl || recent.length > 0 || featured) && <div className="facility-boards">
      {(recent.length > 0 || featured) && <b>최근 공지</b>}
      {item.noticeUrl && <Link url={item.noticeUrl}>{boardTitle(item.noticeUrl)}</Link>}
    </div>}
    {featured}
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

export function FacilityDetails({ name, excludeNotices, featured, initialTenant }: { name: string; initialTenant?:string; excludeNotices?: ListedNotice[]; featured?:ReactNode }) {
  const { main, park, tenants } = visibleFacilities(name, excludeNotices);
  if (!main && !park && !tenants.length) return null;
  const today = seoulDay(new Date()).date;
  return <section className="facility-details" aria-label={(park?.name ?? main?.name ?? name) + " 이용 안내"}>
    {park && <ParkInfo park={park} main={main} />}
    {main && <>
      {park && <h3>{main.name === "죽미체육공원" ? "체육시설 대관" : "기념관 관람"}</h3>}
      <Services item={main} today={today} featured={featured} />
    </>}
    {tenants.length > 0 && <>
      <h3>{main || park ? "같은 건물의 시설" : "이용할 시설을 선택하세요"}</h3>
      {tenants.map(item => {
        const floor = item.address?.match(/\d+층$/)?.[0] ?? item.placement?.match(/지하 \d+층/)?.[0];
        return <details key={item.name} className="facility-tenant" open={initialTenant===item.name || undefined}>
          <summary>{item.name}{recentBulletins(item,today).length>0 && <b className="news-badge">{recentBulletins(item,today).length}</b>}{floor && <span> · {floor}</span>}</summary>
          <Services item={item} today={today} />
        </details>;
      })}
    </>}
  </section>;
}
