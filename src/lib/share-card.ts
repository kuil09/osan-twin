import QRCode from "qrcode";
import { drawCode, drawNameQr } from "./name-qr";
import { clayIcon, placeIcon } from "./clay-icons";
import { checkedDay } from "./service-day";
import { publicPhone, shareHref, type CardPlace, type ShareFact, type ShareFormat } from "./share";

const ink="#123447", teal="#006577", secondary="#365868";
const fonts='"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
type Canvas=CanvasRenderingContext2D;
const face=(size:number,weight:number)=>weight+" "+size+"px "+fonts;

function wrap(ctx:Canvas,text:string,width:number) {
  const rows:string[]=[];
  let row="";
  for(const word of text.trim().split(/\s+/)) {
    const next=row ? row+" "+word : word;
    if(ctx.measureText(next).width<=width) {row=next;continue}
    if(row)rows.push(row);
    row="";
    for(const ch of word) {
      if(row && ctx.measureText(row+ch).width>width){rows.push(row);row=""}
      row+=ch;
    }
  }
  if(row)rows.push(row);
  return rows;
}

// Fit complete fields. In particular never ellipsize a phone number, an
// exception or the end of a time interval. Fit the lines before drawing them.
function typeset(ctx:Canvas,text:string,width:number,height:number,max:number,weight:number,limit=2) {
  for(let size=max;size>=12;size-=2) {
    const font=face(size,weight);
    ctx.font=font;
    let rows=wrap(ctx,text,width);
    if(rows.length===2 && limit>=2) {
      // Keep each day and its time, or a bus direction and its route, together.
      const parts=text.split(/ (?:·|\/) (?=\S)/);
      if(parts.length===2 && parts.every(v=>ctx.measureText(v).width<=width))rows=parts;
    }
    const advance=Math.ceil(size*1.16);
    if(rows.length<=limit && rows.length*advance<=height)return {rows,font,advance};
  }
}

function write(ctx:Canvas,lines:ReturnType<typeof typeset>,x:number,cy:number,color:string) {
  if(!lines)return;
  const {font,rows,advance}=lines;
  ctx.fillStyle=color;
  ctx.font=font;
  rows.forEach((text,i)=>{
    const m=ctx.measureText(text);
    const y=cy+(i-(rows.length-1)/2)*advance;
    ctx.fillText(text,x,Math.round(y+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2));
  });
}

function box(ctx:Canvas,x:number,y:number,w:number,h:number,r:number,fill:string) {
  ctx.fillStyle=fill;
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  ctx.fill();
}
function pin(ctx:Canvas,x:number,y:number) {
  ctx.save();
  ctx.translate(x,y);
  ctx.fillStyle=teal;
  ctx.beginPath();
  ctx.moveTo(0,20);
  ctx.bezierCurveTo(-5,14,-16,3,-16,-5);
  ctx.arc(0,-5,16,Math.PI,Math.PI*2);
  ctx.bezierCurveTo(16,3,5,14,0,20);
  ctx.closePath();
  ctx.moveTo(6,-5);
  ctx.arc(0,-5,6,0,Math.PI*2);
  ctx.fill("evenodd");
  ctx.restore();
}

// Only known, same-origin assets are drawn. No addresses go to an image service.
function illustration({kind,name}:CardPlace) {
  if(["kiosk","shelter","charger","ice","grit","yellow","care","inspection"].includes(kind))
    return "/clay/service-"+kind+".webp";
  if(kind==="office" || /시청$|행정복지센터/.test(name))return clayIcon("community_center");
  if(kind==="academy")return clayIcon("class");
  if(kind==="stop")return clayIcon("bus_stop");
  if(kind==="visit" || kind==="market")return clayIcon("market");
  if(kind==="school" || kind==="library" || kind==="pharmacy" || kind==="clinic") return clayIcon(kind);
  if(kind==="site" && /역$/.test(name))return "/clay/station-metro.webp";
  if(kind==="site" && /보건소|병원/.test(name))return clayIcon("clinic");
  if(kind==="shop" || kind==="pay" || /마트|시장|다이소|도서관/.test(name))return clayIcon(placeIcon(name));
  if(kind==="site" && /약국/.test(name))return clayIcon("pharmacy");
  if(kind==="site" && /의원/.test(name))return clayIcon("clinic");
  if(kind==="rental")return clayIcon("class");
  return "/clay/foldmap.webp";
}

async function picture(path:string) {
  const image=new Image();
  image.src=path;
  try { await image.decode(); return image } catch { return null }
}

async function factsFor(place:CardPlace) {
  if(place.kind==="site" && place.id==="osan-station"){
    const [{transfers,terminal},{default:rail}]=await Promise.all([
      import("./station-transfer"),import("./map/osan-rail.json"),
    ]);
    const trains=Array.from(new Set(rail.rows.map(row=>row.service.replace(/\s+\d+$/,""))));
    const airports=transfers.filter(t=>t.destination.endsWith("공항"))
      .map(t=>t.destination.replace("공항","")+" "+t.routes.join("·"));
    const facts=[...(place.facts??[]).filter(f=>f.label==="전철 1호선")];
    if(trains.length)facts.push({label:"일반열차",value:trains.join(" · ")});
    if(airports.length)facts.push({label:"공항버스",value:airports.join(" / ")});
    return {...place,facts,checkedAt:terminal.checkedAt};
  }
  if(place.kind!=="school")return place;
  // The school directory is already shipped with the school panel. Do not
  // put a timetable or a class selection in the image.
  const {default:directory}=await import("./school-directory.json");
  const school=directory.schools.find(s=>s.name===place.name);
  if(!school)return place;
  const phone=publicPhone(school.phone);
  const facts:ShareFact[]=[];
  if(school.track && school.track!==school.kind)facts.push({label:"학교 유형",value:school.track});
  facts.push({label:"학교 정보",value:"학사일정 · 급식 식단 · 시간표"});
  if(phone)facts.push({label:"학교 문의",value:phone});
  return {...place,facts,asOf:directory.asOf,category:school.sector+" "+school.kind};
}

function destination({kind,id}:CardPlace) {
  if(kind==="site") {
    if(id==="osan-station")return "시간표 · 열차 예매 · 버스 환승";
    if(id==="osaek-market")return "시장 골목 지도와 주차장";
    if(id==="malgeumteo-camping")return "캠핑장 요금과 예약";
    if(id==="osan-city-hall")return "시청 민원과 부서 안내";
  }
  const actions:Record<string,string>={
    stop:"정류장 위치와 노선",market:"점포 위치와 골목 지도",visit:"시장 안내 지도",
    school:"학교 위치와 이용 안내",office:"민원 안내와 길찾기",library:"휴관일과 도서관 소식",
    clinic:"병원 위치와 진료 안내",pharmacy:"약국 위치와 이용 안내",
    care:"센터 위치와 돌봄 안내",inspection:"검사소 위치와 예약 안내",kiosk:"발급 서류와 설치 위치",
    charger:"충전 위치와 이동 지원",grit:"제설함 위치",ice:"결빙 이력 구간",yellow:"횡단 대기 위치",
    shelter:"대피소 위치",rental:"대여 안내와 신청 방법",academy:"학원 위치와 교습 정보",
    pay:"오색전 가맹점 정보",
  };
  return actions[kind] || "장소 상세와 위치";
}

function provenance(place:CardPlace) {
  const publisher=["grit","yellow","care"].includes(place.kind) ? "경기도 오산시 제공" : "";
  const date=checkedDay(place.asOf), checked=checkedDay(place.checkedAt);
  return [publisher,date ? "자료 기준 "+date : checked ? "자료 확인일 "+checked : ""].filter(Boolean).join("  ·  ");
}

// Keep official suffixes and qualifiers together, even without a space
// (경기오산소프트웨어 / 고등학교). Prefer a natural break to a lone last syllable.
function heading(ctx:Canvas,name:string,width:number,height:number) {
  const single=typeset(ctx,name,width,height,82,850,1);
  if(single && single.advance>=66)return single;
  const chars=Array.from(name.trim());
  ctx.font=face(74,850);
  let candidate:string[]=[], best=Infinity;
  for(let i=1;i<chars.length;i++) {
    const a=chars.slice(0,i).join("").trim(), b=chars.slice(i).join("").trim();
    if(!a||!b || /[-(（/·]$/.test(a) || /^[-)）/·]/.test(b))continue;
    const left=ctx.measureText(a).width, right=ctx.measureText(b).width;
    const natural=/^\s$/.test(chars[i]) || /^(?:행정복지센터|초등학교|중학교|고등학교|도서관|지역아동센터|사회복지관|교습소|생활협동조합|한의원|의원|약국|검사소|아파트|[(（])/.test(b);
    const score=Math.abs(left-right)+(natural ? 0 : 430)+(Math.min(a.length,b.length)<2 ? 800 : 0);
    if(score<best){best=score;candidate=[a,b]}
  }
  if(candidate.length) {
    for(let size=74;size>=44;size-=2) {
      ctx.font=face(size,850);
      const advance=Math.ceil(size*1.16);
      if(2*advance<=height && candidate.every(line=>ctx.measureText(line).width<=width)){
        return {rows:candidate,font:ctx.font,advance};
      }
    }
  }
  return typeset(ctx,name,width,height,66,850,3);
}

function header(ctx:Canvas,place:CardPlace,logo:HTMLImageElement|null,art:HTMLImageElement|null) {
  const fill=ctx.createLinearGradient(0,0,940,960);
  fill.addColorStop(0,"#e8faf5");
  fill.addColorStop(.45,"#c7ebee");
  fill.addColorStop(1,"#b3d8e9");
  ctx.fillStyle=fill;
  ctx.fillRect(0,0,1080,1080);
  if(logo)ctx.drawImage(logo,50,26,86,86);
  write(ctx,typeset(ctx,"오산 트윈",330,70,46,800),logo?151:62,70,teal);

  const badge=place.category?.trim();
  if(badge) {
    const style=typeset(ctx,badge,545,57,38,750,1);
    const size=Math.ceil(ctx.measureText(badge).width)+56;
    box(ctx,1020-size,33,size,72,36,teal);
    write(ctx,style,1020-size+28,69,"#fff");
  }
  if(art){
    const scale=Math.min(225/art.naturalWidth,185/art.naturalHeight);
    const w=art.naturalWidth*scale,h=art.naturalHeight*scale;
    ctx.save();
    ctx.shadowColor="#0b473d3d";
    ctx.shadowBlur=18;
    ctx.shadowOffsetY=13;
    ctx.drawImage(art,905-w/2,209-h/2,w,h);
    ctx.restore();
  }
  const addr=place.address.trim();
  const width=art?702:960, height=addr?174:197;
  const title=heading(ctx,place.name,width,height);
  write(ctx,title,62,addr?204:224,ink);
  if(!addr)return 352;
  const position=typeset(ctx,addr,914,100,42,600,2);
  const top=(position?.rows.length??0)>1 ? 434 : 384;
  const cy=(310+top)/2-5;
  pin(ctx,78,cy);
  write(ctx,position,114,cy,secondary);
  return top;
}

function details(ctx:Canvas,rows:ShareFact[],top:number) {
  const end=742;
  box(ctx,40,top,1000,1040-top,46,"#ffffff");
  // Reserve extra height for wrapped times and destinations.
  const usable=end-top-26;
  const sizes=rows.map(({value})=>typeset(ctx,value,710,112,46,700,2));
  const spaces=sizes.map(s=>s && s.rows.length>1 ? 1.47 : 1);
  const unit=usable/spaces.reduce((a,b)=>a+b,0);
  let y=top+13;
  rows.forEach(({label,value},i)=>{
    const h=spaces[i]*unit;
    if(i>0)box(ctx,80,Math.round(y)-1,920,2,1,"#d7e8eb");
    write(ctx,typeset(ctx,label,190,h-8,36,700),84,y+h/2,teal);
    write(ctx,typeset(ctx,value,710,h-12,46,700,3),290,y+h/2,ink);
    y+=h;
  });
  box(ctx,80,end,920,3,1,"#c8dfe4");
}

function footer(ctx:Canvas,place:CardPlace,url:string) {
  const source=provenance(place);
  const title=destination(place);
  const y=source?803:831;
  write(ctx,typeset(ctx,"QR로 열기  ›",560,55,38,750),86,y,teal);
  write(ctx,typeset(ctx,title,618,78,52,800,1),85,y+69,ink);
  if(source)write(ctx,typeset(ctx,source,616,59,31,550,1),87,964,secondary);
  drawCode(ctx,QRCode.create(url,{errorCorrectionLevel:"Q"}).modules,711,746,292);
  return [title,source].filter(Boolean).join(", ");
}

export async function sharePng(place:CardPlace,format:ShareFormat) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=1080;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("canvas");
  const url=shareHref(place);
  let description="";
  if(format==="named")await drawNameQr(ctx,url,place.name);
  else {
    const [card,logo,art]=await Promise.all([
      factsFor(place),picture("/clay/osan-twin.png"),picture(illustration(place)),
      Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,200))]),
    ]);
    const rows=(card.facts??[]).filter(r=>r.label.trim()&&r.value.trim()).slice(0,3);
    if(!rows.length)rows.push({label:"지도에서",value:destination(card)+" 보기"});
    const top=header(ctx,card,logo,art);
    details(ctx,rows,top);
    const info=footer(ctx,card,url);
    description=[card.category,place.address,...rows.map(r=>r.label+" "+r.value),info].filter(Boolean).join(", ");
  }
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("png")),"image/png"));
  const file=new File([blob],format==="card"?"osan-place.png":"osan-name-qr.png",{type:"image/png"});
  return {file,description};
}
