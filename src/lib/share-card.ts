import QRCode from "qrcode";
import {clayIcon,placeIcon} from "./clay-icons";
import {shareHref, type SharedPlace} from "./share";

const ink="#163448", teal="#096779";
const fonts='"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

// Draw full modules at integral pixels. A four-module quiet zone remains
// inside every exported image, including the compact QR on the place card.
function drawCode(ctx:CanvasRenderingContext2D, url:string, x:number, y:number, size:number) {
  const {modules}=QRCode.create(url,{errorCorrectionLevel:"Q"});
  const cell=Math.floor(size/(modules.size+8));
  const offset=Math.floor((size-modules.size*cell)/2);
  ctx.fillStyle="#fff";
  ctx.fillRect(x,y,size,size);
  ctx.fillStyle="#082737";
  for(let r=0;r<modules.size;r++)for(let c=0;c<modules.size;c++){
    if(modules.get(r,c))ctx.fillRect(x+offset+c*cell,y+offset+r*cell,cell,cell);
  }
}

function lines(ctx:CanvasRenderingContext2D,text:string,width:number) {
  const result:string[]=[];
  let line="";
  for (const word of text.trim().split(/\s+/)) {
    const next=line ? line+" "+word : word;
    if (ctx.measureText(next).width<=width) {line=next;continue}
    if(line)result.push(line);
    line="";
    for(const character of word) {
      if (line && ctx.measureText(line+character).width>width) {result.push(line);line=""}
      line+=character;
    }
  }
  if (line.trim()) result.push(line.trim());
  return result;
}

function block(ctx:CanvasRenderingContext2D, text:string, size:number, weight:number, y:number, color:string, limit:number,width=930) {
  let rows:string[];
  do {
    ctx.font=weight+" "+size+"px "+fonts;
    rows=lines(ctx,text,width);
    if (rows.length<=limit || size<=26) break;
    size-=2;
  } while (true);
  if (rows.length>limit) rows[limit-1]=Array.from(rows[limit-1]).slice(0,-2).join("")+"…";
  ctx.fillStyle=color;
  for (const row of rows.slice(0,limit)) {
    ctx.fillText(row,75,y,width);
    y+=Math.ceil(size*1.27);
  }
  return y;
}

// Only known, same-origin assets are drawn. No addresses go to an image service.
function illustration({kind,name}:SharedPlace) {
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
  return "/clay/foldmap.webp";
}

async function picture(path:string) {
  const image=new Image();
  image.src=path;
  try { await image.decode(); return image } catch { return null }
}

export async function sharePng(place:SharedPlace, qrOnly:boolean) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=1080;
  const ctx=canvas.getContext("2d");
  if (!ctx) throw Error("canvas");
  const url=shareHref(place);
  if(qrOnly) drawCode(ctx,url,0,0,1080);
  else {
    const [logo,art]=await Promise.all([
      picture("/clay/osan-twin.png"),picture(illustration(place)),
      // Do not hold a share sheet open on a delayed third-party font.
      Promise.race([document.fonts.ready, new Promise(resolve=>setTimeout(resolve,200))]),
    ]);
    const gradient=ctx.createLinearGradient(0,0,1080,1080);
    gradient.addColorStop(0,"#e8fbf5");
    gradient.addColorStop(1,"#c9ecf5");
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,1080,1080);
    if (logo) ctx.drawImage(logo,68,56,108,108);
    ctx.fillStyle=teal;
    ctx.textBaseline="top";
    ctx.font="800 56px "+fonts;
    ctx.fillText("오산 트윈",logo ? 196 : 75,83);
    if (art) {
      const height=248, width=height*art.naturalWidth/art.naturalHeight;
      ctx.save();
      ctx.fillStyle="rgba(255,255,255,.4)";
      ctx.beginPath();
      ctx.arc(860,266,149,0,2*Math.PI);
      ctx.fill();
      ctx.shadowColor="rgba(10,71,86,.19)";
      ctx.shadowBlur=22;
      ctx.shadowOffsetY=14;
      ctx.drawImage(art,860-width/2,266-height/2,width,height);
      ctx.restore();
    }
    const y=block(ctx,place.name,88,800,219,ink,2,art?610:930);
    block(ctx,place.address,44,600,Math.max(y+24,437),"#345468",3);
    ctx.fillStyle="#fff";
    ctx.beginPath();
    ctx.roundRect(52,647,976,383,48);
    ctx.fill();
    drawCode(ctx,url,652,659,360);
    ctx.fillStyle=teal;
    ctx.font="800 48px "+fonts;
    ctx.fillText("장소 안내 열기",103,754);
    ctx.fillStyle=ink;
    ctx.font="500 34px "+fonts;
    ctx.fillText("카메라로 QR 코드를",103,842);
    ctx.fillText("비춰 보세요.",103,893);
  }
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("png")),"image/png"));
  return new File([blob],qrOnly?"osan-qr.png":"osan-place.png",{type:"image/png"});
}
