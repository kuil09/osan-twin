import type { NearbyPlace } from "@/components/HomeApp";
import { hourText } from "./live/hours";
import { libraryNotes } from "./map/libraries";
import { municipalEntries } from "./map/municipal";
import type { Site } from "./map/sites";
import { isWorkSite, workAt } from "./map/works";
import { publicPhone, type ShareFact, type ShareInfo } from "./share";
import { visitDay, type VisitDay } from "./visit-day";

type Nearby = Pick<NearbyPlace,"kind"|"name"|"hours"|"breaks"|"tel"|"profile"|"child_ok"|"checked_at">;
const fact=(label:string,value:string):ShareFact=>({label,value});
function contact(tel?:string, purpose?:string) {
  const value=publicPhone(tel);
  if(!value)return [];
  const label=value.replace(/\D/g,"")==="03180368036" ? "오산시 대표" :
    purpose==="역 유실물 문의" ? "역 유실물" : purpose==="보건소 진료 문의" ? "진료 문의" : purpose || "전화";
  return [label.length<=8 ? fact(label,value) : fact("문의",label+" · "+value)];
}

function daily(day:VisitDay, caution=false) {
  const time=day.reason || hourText(day.hours);
  if(!time)return [];
  const date=day.date.replaceAll("-",".")+" ("+day.name+")";
  const label=day.library ? (day.library.includes("햇살마루") ? "어린이실" : "자료실") : day.verb;
  const rows=[fact(label,date+"  "+(caution && !day.off ? "참고 " : "")+time)];
  const pause=hourText(day.pause);
  if(pause && !day.off)rows.push(fact("휴게",pause));
  else if(day.clinic && !day.off)rows.push(fact("접수","진료 종료 전에 접수가 마감될 수 있어요"));
  else if(day.library){
    const note=libraryNotes(day.library,day.at).find(n=>n.length<=36);
    if(note)rows.push(fact("이용 안내",note));
  }
  return rows;
}

export function nearbyShare(place:Nearby, day=visitDay(new Date(),undefined,place)):ShareInfo {
  const {kind,name,profile}=place;
  const category=profile?.category || ({clinic:"병의원",pharmacy:"약국",library:"도서관",shop:"생활 가게"} as const)[kind];
  const main=kind==="library" ? municipalEntries("오산시 "+name.replace(/^오산시\s*/,"")).main : undefined;
  const phone=contact(main?.phone || place.tel,main?.phoneLabel);
  const rows=daily(day);
  const hasTime=rows.length>0;
  const price=profile?.prices[0];
  if(kind==="shop" && price && profile.asOf && rows.length<2) {
    rows.push(fact("가격 예시",price.service+" "+price.price));
  } else if(place.child_ok && rows.length<2)rows.push(fact("방문","아이 동반 가능"));
  if(kind==="library" && !rows.length)rows.push(fact("이용 전","자료실별 이용시간과 휴관일을 확인하세요"));
  if(!rows.length && phone.length && (kind==="clinic" || kind==="pharmacy")) {
    rows.push(fact(day.verb,day.date.replaceAll("-",".")+" ("+day.name+")  방문 전 전화 문의"));
  }
  return {category,facts:[...rows,...phone],
    asOf:rows.some(r=>r.label==="가격 예시") ? profile?.asOf : hasTime ? place.checked_at : undefined};
}

export function civicShare(name:string,school:boolean):ShareInfo {
  if(school)return {category:"학교"};
  const main=municipalEntries(name).main;
  const rows:ShareFact[]=[];
  if(main?.hours?.startsWith("평일 09:00~18:00, 토·일·공휴일")) {
    rows.push(fact("민원 창구","평일 09:00–18:00 · 공휴일 제외"));
    rows.push(fact("점심시간","12:00–13:00 방문 전 창구 운영 문의"));
  }
  return {category:"행정복지센터",facts:[...rows,...contact(main?.phone,main?.phoneLabel)],checkedAt:main?.checkedAt};
}

export function siteShare(site:Site,day=visitDay(new Date(),site)):ShareInfo {
  const {id,model,name}=site;
  const {main,park,tenants}=municipalEntries(name);
  const phone=contact(main?.phone || site.phone,main?.phoneLabel || site.phoneLabel);
  const info=(rows:ShareFact[],category=site.category):ShareInfo=>({
    category,facts:[...rows.slice(0,3-phone.length),...phone],checkedAt:main?.checkedAt || site.checkedAt,
  });
  if(isWorkSite(site)) {
    const work=workAt(name,day.date)?.work;
    return {category:site.category,asOf:work?.asOf,facts:work
      ? [fact("공사 일정",work.when),fact("통행 안내",work.impact)] : []};
  }
  if(model==="station") {
    const rail=[fact("전철 1호선","상행 수원 방면 · 하행 평택 방면")];
    return info(rail,id==="osan-station" ? "전철 · 일반열차 · 버스" : "수도권 전철");
  }
  if(id==="osan-police")return info([fact("경찰 민원","182 (유료)"),fact("긴급 신고","112")]);
  if(id==="osan-fire")return info([fact("긴급 신고","119 · 화재, 구조, 구급")]);
  if(id==="gwollisa")return info([fact("유적","정조가 공자의 영정을 모신 사당"),fact("볼거리","앞마당 은행나무와 공서린 이야기")]);
  if(id==="doksanseong")return info([fact("산책","성벽을 따라 걷는 길"),fact("전망","오산 시내와 수원·화성 방면")]);
  if(id==="geumam-dolmens")return info([fact("찾는 곳","고인돌공원 안"),fact("볼거리","청동기시대 무덤인 고인돌")]);
  if(id==="osan-post-office")return info([fact("창구","우편·금융 업무별 마감 시간 상이"),fact("당일 발송","접수 마감은 우체국에 문의")]);
  if(id==="hwaseong-osan-education")return info([fact("전학·배정","상담 시 학교급과 거주지 준비")]);
  if(id==="jobs-centre" || id==="segyo-welfare") {
    const rows=tenants.flatMap(t=>{
      const number=publicPhone(t.phone);
      if(!number)return [];
      const label=t.name.endsWith("수영장")?"수영장":t.phoneLabel==="취업 상담"?"취업 상담":"복지관";
      return [fact(label,label==="수영장"?"지하 1층 · "+number:t.name+" · "+number)];
    });
    return info(rows);
  }
  if(id==="osaek-market")return info([
    fact("오일장","매월 3·8·13·18·23·28일"),
    fact("상설 점포","장날 외에도 영업 · 점포별 시간 상이"),
    fact("편의시설","고객지원센터 내 수유실 · 쉼터"),
  ]);
  if(id==="malgeumteo-camping")return info([
    fact("숙박","입실 14:00 · 다음 날 11:00 퇴실"),
    fact("예약","1박 또는 2박 · 잔여 자리는 예약처 확인"),
  ]);
  if(id==="osan-city-hall")return {...civicShare(name,false),category:"시청 민원 안내"};
  if(id==="osan-health-center")return info([
    fact("진료 접수","평일 09:00–11:30 / 13:00–17:30"),
    fact("방문 전","혼잡 시 조기 마감 · 공휴일은 전화 문의"),
  ]);
  if(id==="mulhyanggi-arboretum")return info([
    fact("입장 마감","3–10월 17:00 · 11–2월 16:00"),
    fact("정기 휴원","월요일 · 연휴와 겹치면 다음 평일"),
  ]);
  if(id==="osan-art-museum")return info([
    fact("관람","화–일 10:00–18:00 · 월요일 휴관"),
    fact("휴관","1월 1일 · 설·추석 당일 · 전시 교체 시 문의"),
  ]);
  if(park) {
    const rows=[fact("공원 면적",park.areaM2.toLocaleString("ko-KR")+"㎡")];
    if(park.amenities.length)rows.unshift(fact("편의시설",park.amenities.slice(0,4).join(" · ")));
    return info(rows);
  }
  const rows=daily(day,!!site.hoursCaution);
  if(model==="grocery" && site.note.includes("종량제봉투 판매소"))rows.push(fact("판매 품목","종량제봉투 판매소 등록 매장"));
  if(name==="마켓다원")rows.push(fact("취급 품목","식자재 · 농축수산물"));
  if(site.daiso && rows.length<2)rows.push(fact("매장 위치",site.daiso.floors+"층"));
  if(main?.placement && main.placement.length<=36 && rows.length<2)rows.push(fact("위치",main.placement));
  if(!rows.length && main?.hours && main.hours.length<=40)rows.push(fact("이용시간",main.hours));
  if(!rows.length && main?.actions?.length) {
    const labels=main.actions.map(a=>a.label).filter(s=>s.length<=16 && !/\d{3}-\d/.test(s));
    if(labels.length)rows.push(fact("이용 안내",labels.slice(0,2).join(" · ")));
  }
  return info(rows);
}
