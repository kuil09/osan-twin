import QRCode, { type BitMatrix } from "qrcode";

const ink="#082737";
const fontPath="/fonts/gaegu-qr-a44771825a.woff2";
const family='"Osan QR", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
let loading: Promise<void> | undefined;

// Only the explicit name option requests the local lettering. A stalled or
// unavailable font must not prevent saving, or delay the other two formats.
async function loadLettering() {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),1500);
  try {
    const response=await fetch(fontPath,{credentials:"omit",referrerPolicy:"no-referrer",
      mode:"same-origin",redirect:"error",signal:controller.signal});
    if(!response.ok) throw Error("QR font");
    const face=new FontFace("Osan QR",await response.arrayBuffer(),{weight:"700"});
    document.fonts.add(await face.load());
  } finally { clearTimeout(timer) }
}

// Draw only full, integral modules. The margin includes four white cells
// even for the smaller QR on the place card and the long-name layout.
export function drawCode(ctx:CanvasRenderingContext2D, matrix:BitMatrix, x:number, y:number, size:number) {
  const cell=Math.floor(size/(matrix.size+8));
  const edge=Math.floor((size-matrix.size*cell)/2);
  ctx.fillStyle="#fff";
  ctx.fillRect(x,y,size,size);
  ctx.fillStyle=ink;
  for(let row=0;row<matrix.size;row++)for(let col=0;col<matrix.size;col++) {
    if(matrix.get(row,col))ctx.fillRect(x+edge+col*cell,y+edge+row*cell,cell,cell);
  }
  return {cell,left:x+edge,top:y+edge};
}

// Version 6 has no central alignment target. In byte mode H holds 58
// bytes, Q holds 74. The two tested windows leave at least four additional
// correctable codewords per block, even counting all cells as damaged.
// Never apply these coordinates to a different version or a reserved cell.
export function nameSymbol(url:string) {
  const bytes=new TextEncoder().encode(url);
  if(bytes.length>74)return {matrix:QRCode.create(url,{errorCorrectionLevel:"H"}).modules};
  const high=bytes.length<=58;
  const {modules:matrix}=QRCode.create([{data:bytes,mode:"byte"}],{
    version:6,errorCorrectionLevel:high?"H":"Q",
  });
  const width=high?17:15;
  const x=(41-width)/2;
  if(matrix.size!==41)return {matrix};
  for(let row=14;row<27;row++)for(let col=x;col<x+width;col++) {
    if(matrix.isReserved(row,col))return {matrix};
  }
  return {matrix,window:{x,width}};
}

// Use spaces or a facility suffix when a break is needed. Keep every
// character, including a branch number or a direction on a bus stop.
export function nameLines(value:string, perLine:number) {
  const text=Array.from(value.normalize("NFC").trim().replace(/\s+/g," "));
  const count=text.filter(c=>c!==" ").length;
  const rows=Math.max(1,Math.min(3,Math.ceil(count/perLine)));
  const result:string[]=[];
  for(let remaining=rows;remaining>1;remaining--) {
    const target=text.length/remaining;
    let cut=Math.round(target), best=Infinity;
    for(let i=Math.max(2,Math.floor(target)-3);i<=Math.min(text.length-2,Math.ceil(target)+3);i++){
      const after=text.slice(i).join("");
      // Keep street numbers, shop units and hyphenated words together.
      const splitWord=/[0-9a-z][0-9a-z]|[-(（\[]\S|\S[-)）\]]/i.test(text[i-1]+text[i]);
      const boundary=/^\s/.test(after) ? 3 :
        /^(?:초등학교|중학교|고등학교|행정복지센터|오색시장|수목원|도서관|옐로카펫|전철역|공영주차장|어린이집|지역아동센터|생활협동조합|서비스|지원센터|\d+번길|[（(\[])/.test(after) ? 1.75 : 0;
      const score=Math.abs(i-target)-boundary+(splitWord?10:0);
      if(score<best) {cut=i;best=score}
    }
    result.push(text.splice(0,cut).join("").trim());
    if(text[0]===" ")text.shift();
    if(text.length<=perLine)break;
  }
  result.push(text.join("").trim());
  return result;
}

function layout(ctx:CanvasRenderingContext2D,lines:string[],width:number,height:number) {
  function measure(text:string) {
    const m=ctx.measureText(text);
    const l=m.actualBoundingBoxLeft, r=m.actualBoundingBoxRight;
    const a=m.actualBoundingBoxAscent, d=m.actualBoundingBoxDescent;
    return {text,w:l+r,h:a+d,dx:(l-r)/2,dy:(a-d)/2};
  }
  const advance=height/lines.length;
  ctx.font="700 100px "+family;
  const limit=Math.min(112,advance*.78);
  const size=Math.floor(100*Math.min(...lines.map(line=>{
    const m=measure(line);
    return Math.min(width/Math.max(1,m.w),limit/Math.max(1,m.h));
  })));
  ctx.font="700 "+size+"px "+family;
  return {size,advance,rows:lines.map(measure)};
}

function drawInk(ctx:CanvasRenderingContext2D,fit:ReturnType<typeof layout>,
    x:number,y:number,width:number,height:number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x,y,width,height);
  ctx.clip();
  ctx.fillStyle="#fff";
  ctx.fillRect(x,y,width,height);
  ctx.translate(x+width/2,y+height/2);
  ctx.rotate(-.025);
  const {rows,advance}=fit;
  for(const [index,row] of rows.entries()){
    const baseline=(index-(rows.length-1)/2)*advance;
    if(index===(rows.length===3?1:rows.length-1)){
      const half=Math.min(width/2-10,row.w/2+16);
      const h=row.h;
      ctx.fillStyle="#ffda67";
      ctx.beginPath();
      ctx.moveTo(-half+5,baseline+h*.07);
      ctx.quadraticCurveTo(-half*.14,baseline-h*.02,half-5,baseline+h*.04);
      ctx.lineTo(half,baseline+h*.44);
      ctx.lineTo(half-9,baseline+h*.47);
      ctx.lineTo(half-4,baseline+h*.53);
      ctx.quadraticCurveTo(0,baseline+h*.46,-half,baseline+h*.56);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle="#074758";
    ctx.fillText(row.text,row.dx,baseline+row.dy);
  }
  ctx.restore();
}

export async function drawNameQr(ctx:CanvasRenderingContext2D,url:string,name:string) {
  await (loading??=loadLettering().catch(()=>{loading=undefined}));
  const symbol=nameSymbol(url);
  const lines=nameLines(name,5);
  const area=symbol.window;
  ctx.save();
  ctx.textBaseline="alphabetic";
  ctx.textAlign="left";
  if(area && Array.from(name.replace(/\s/g,"").normalize("NFC")).length<=18){
    const {cell,left,top}=drawCode(ctx,symbol.matrix,0,0,1080);
    const width=area.width*cell,height=(7+2*lines.length)*cell;
    const fit=layout(ctx,lines,width-2*cell,height-1.5*cell);
    if(fit.size>=48) {
      drawInk(ctx,fit,left+area.x*cell,top+(41*cell-height)/2,width,height);
      ctx.restore();
      return;
    }
  }
  // A long name needs more space than the safe central window. Preserve
  // the entire unmarked code with its margin and write the name below it.
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,1080,1080);
  drawCode(ctx,symbol.matrix,100,0,880);
  const caption=layout(ctx,nameLines(name,16),960,176);
  drawInk(ctx,caption,0,866,1080,206);
  ctx.restore();
}
