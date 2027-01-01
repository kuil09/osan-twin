// Build the browser icons, home-screen tile and link preview from our clay scene.
// Authoring uses the system Korean font, distributed only as rendered artwork.
import sharp from "sharp";
import {writeFile} from "node:fs/promises";

function ico(images) {
  const header=Buffer.alloc(6+16*images.length);
  header.writeUInt16LE(1,2);
  header.writeUInt16LE(images.length,4);
  let at=header.length;
  images.forEach(({size,png},i)=>{
    const index=6+16*i;
    header[index]=size;
    header[index+1]=size;
    header.writeUInt16LE(1,index+4);
    header.writeUInt16LE(32,index+6);
    header.writeUInt32LE(png.length,index+8);
    header.writeUInt32LE(at,index+12);
    at+=png.length;
  });
  return Buffer.concat([header,...images.map(i=>i.png)]);
}

export async function renderBrand(page,logo,village) {
  const sizes=[16,32,48,64];
  const data=await page.evaluate(async({logo,village,sizes})=>{
    const image=async bytes=>{
      const obj=new Image();
      obj.src="data:image/png;base64,"+bytes;
      await obj.decode();
      return obj;
    };
    const mark=await image(logo), city=await image(village);
    const render=(w,h,draw)=>{
      const canvas=document.createElement("canvas");
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext("2d");
      ctx.imageSmoothingQuality="high";
      draw(ctx);
      return canvas.toDataURL("image/png").split(",")[1];
    };
    const icons=sizes.concat(112).map(size=>render(size,size,ctx=>ctx.drawImage(mark,0,0,size,size)));
    const tile=render(180,180,ctx=>{
      ctx.fillStyle="#edfafa";ctx.fillRect(0,0,180,180);
      ctx.drawImage(mark,10,10,160,160);
    });
    const preview=render(1200,630,ctx=>{
      const sky=ctx.createLinearGradient(0,0,1100,630);
      sky.addColorStop(0,"#ebfcf9");sky.addColorStop(1,"#b0e4ee");
      ctx.fillStyle=sky;
      ctx.fillRect(0,0,1200,630);
      ctx.shadowColor="#084b5d42";ctx.shadowOffsetY=25;ctx.shadowBlur=30;
      ctx.drawImage(city,575,17,604,604);
      ctx.shadowColor="transparent";
      const font='"Apple SD Gothic Neo", "Noto Sans CJK KR", sans-serif';
      ctx.font="800 114px "+font;
      ctx.letterSpacing="-6px";
      ctx.fillStyle="#073c51";
      ctx.fillText("오산",80,306);
      ctx.fillStyle="#00797d";
      ctx.fillText("트윈",296,306);
      ctx.letterSpacing="-1.4px";
      ctx.font="700 43px "+font;
      ctx.fillStyle="#173f50";
      ctx.fillText("내 손 안의 오산 생활지도",83,390);
    });
    return {preview,tile,icons};
  },{logo,village,sizes});
  const bytes=str=>Buffer.from(str,"base64");
  await writeFile("src/app/favicon.ico",ico(sizes.map((size,i)=>({size,png:bytes(data.icons[i])}))));
  await writeFile("public/clay/osan-twin.png",bytes(data.icons.at(-1)));
  await writeFile("public/clay/osan-touch.png",bytes(data.tile));
  // Social crawlers download the full-size file. Use a small indexed PNG.
  await sharp(bytes(data.preview)).png({palette:true,colours:256,dither:.68,effort:9})
    .toFile("public/clay/osan-preview.png");
}
