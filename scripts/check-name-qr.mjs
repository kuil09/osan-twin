// SHOT_DIR=/tmp/... node --experimental-strip-types scripts/check-name-qr.mjs http://localhost:3493 [--webkit]
// Only loads public pages and static app assets. Does not post, share, or use a real camera.
import assert from "node:assert/strict";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {chromium,webkit} from "playwright-core";
import sharp from "sharp";
import jsQR from "jsqr";
import {shareHref,publicOrigin} from "../src/lib/share.ts";

const origin=new URL(process.argv[2]??"http://localhost:3000").origin;
assert.ok(origin===publicOrigin||["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname));
const dir=process.env.SHOT_DIR && resolve(process.env.SHOT_DIR);
if(dir)await mkdir(dir,{recursive:true});
const read=async name=>JSON.parse(await readFile(new URL("../src/lib/"+name+".json",import.meta.url),"utf8"));
const {buildings}=await read("map/osaek-shops");
const {shelters,kiosks}=await read("local-services/civic");
const {inspections,chargers,care}=await read("local-services/daily");
const {yellow,grit}=await read("local-services/street");
const longest=list=>list.reduce((a,b)=>a.name.length>b.name.length?a:b);
const building=buildings.find(b=>b.shops.length>1);
const shop=building.shops.at(-1);
const clinic=longest(JSON.parse(await readFile(new URL("../data/clinics.json",import.meta.url),"utf8")).items);
const cases=[
  ["station","site","osan-station","오산역"],
  ["hall","site","osan-city-hall","오산시청"],
  ["bus","stop","223000267","대우푸르지오"],
  ["health","site","osan-health-center","오산시보건소"],
  ["camp","site","malgeumteo-camping","맑음터공원 캠핑장"],
  ["office","office","중앙동 행정복지센터"],
  ["market","site","osaek-market","오산오색시장"],
  ["park","site","goindol-park","고인돌공원"],
  ["forest","site","mulhyanggi-arboretum","물향기수목원"],
  ["library","library","오산시 소리울도서관"],
  ["school","school","경기오산소프트웨어고등학교"],
  ["clinic","clinic","B2100465","해독한의원"],
  ["long","clinic",clinic.id,clinic.name],
  ["pharmacy","pharmacy","C2107602","고현약국"],
  ["shop","market",building.address.replace(" ","-")+"/"+shop.name,shop.name],
  ["center","visit","center","고객지원센터"],
  ...Object.entries({care:care[0],grit:grit[0],charger:chargers[0],inspection:longest(inspections),shelter:longest(shelters),kiosk:longest(kiosks),
    yellow:yellow.find(row=>row.nearbySchools.some(s=>s.name==="매홀초등학교"))})
    .map(([key,row])=>[key,key,row.id,row.name]),
];

async function verify(buffer,url,style) {
  const {width,height,format}=await sharp(buffer).metadata();
  assert.deepEqual([width,height,format],[1080,1080,"png"]);
  for(const side of style==="card"?[1080,540,360]:[1080,270,180]) {
    let image=sharp(buffer).flatten({background:"#fff"}).resize(side,side);
    if(side===180)image=sharp(await image.jpeg({quality:65}).toBuffer());
    const data=await image.ensureAlpha().raw().toBuffer();
    assert.equal(jsQR(new Uint8ClampedArray(data),side,side)?.data,url,side+"px "+url);
  }
}

const browser=process.argv.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const manifest=[];
const trim=s=>s.replace(/\s+/g,"").normalize("NFC");
async function check([id,kind,source,label=source],offline=false){
  const href=shareHref({kind,id:source});
  const name=offline ? id+"-offline" : id;
  const page=await browser.newPage({viewport:{width:320,height:640},hasTouch:true,reducedMotion:"reduce",
    serviceWorkers:"block",locale:"ko-KR",timezoneId:"Asia/Seoul"});
  const errors=[],requests=[];
  page.setDefaultTimeout(14000);
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",r=>{
    const req=r.request(),url=new URL(req.url());
    if(req.method()!=="GET" || url.origin!==origin)return r.abort();
    if(url.pathname.startsWith("/fonts/")){
      requests.push(url.pathname);
      assert.equal(url.search,"");
      if(offline)return r.abort();
    }
    if(url.pathname.startsWith("/api/")&&!/^\/api\/(?:data\/|bus-stops)/.test(url.pathname))
      return r.fulfill({status:503,json:{error:"offline"}});
    return r.continue();
  });
  await page.addInitScript(()=>{
    const fill=CanvasRenderingContext2D.prototype.fillText;
    window.ink=[];
    window.words=[];
    window.boundary=[];
    CanvasRenderingContext2D.prototype.fillText=function(text,...rest){
      if(this.canvas.width===1080&&this.canvas.height===1080&&this.fillStyle==="#074758"){
        window.ink.push({text,center:this.getTransform().f<800});
      }
      if(this.canvas.width===1080&&this.canvas.height===1080){
        window.words.push(text);
        const [x,y]=rest;
        const m=this.measureText(text);
        if(x-m.actualBoundingBoxLeft<0 || x+m.actualBoundingBoxRight>1080 ||
            y-m.actualBoundingBoxAscent<0 || y+m.actualBoundingBoxDescent>1080)window.boundary.push(text);
      }
      return fill.call(this,text,...rest);
    };
  });
  try{
    const resp=await page.goto(href.replace(publicOrigin,origin),{waitUntil:"domcontentloaded"});
    assert.equal(resp.status(),200,name+" page");
    await page.getByRole("button",{name:label+" 공유하기",exact:true}).first().click();
    const dialog=page.getByRole("dialog",{name:label+" 공유하기",exact:true});
    await dialog.getByAltText(label+" 안내 이미지",{exact:true}).waitFor();
    const choices=dialog.getByRole("group",{name:"공유 형식"}).getByRole("button");
    assert.deepEqual(await choices.allTextContents(),["안내 이미지","이름 QR"]);
    const {words,boundary}=await page.evaluate(()=>({words:window.words,boundary:window.boundary}));
    assert.deepEqual(boundary,[]);
    const printed=trim(words.join(""));
    assert.ok(printed.includes(trim(label)),name+" incomplete place name");
    assert.doesNotMatch(printed,/집에서|직선거리|검색어|실시간도착|010-\d{3,4}-\d{4}/);
    const expected={
      station:["전철1호선","일반열차","공항버스","8848","8834"],
      bus:["24379","53번","5200번","다음정류장"],
      hall:["031-8036-8036","민원창구"], health:["진료접수","031-8036-6064"],
      market:["장날","오일장","28일"],camp:["입실","퇴실","031-8036-6891"],
      school:["학교문의","학교정보"],office:["민원창구","오산시대표"],
      clinic:["진료","031-373-2366"],pharmacy:["영업","031-663-3210"],
      inspection:["검사항목"],shelter:["대피"],care:["돌봄신청","경기도오산시제공"],
      yellow:["경기도오산시제공"],grit:["경기도오산시제공"],charger:["충전"],
      kiosk:["발급서류"],shop:["품목","골목"],library:["도서관문의"],
    };
    for(const required of expected[id]??[])assert.ok(printed.includes(required),name+" missing "+required);
    const styles=offline?["pen"]:["card","pen"];
    for(const style of styles){
      const type=style==="pen"?"이름 QR":"안내 이미지";
      assert.equal(requests.length,0,"Unexpected preceding handwriting request");
      await dialog.getByRole("button",{name:type,exact:true}).tap();
      const img=dialog.getByAltText(label+" "+type,{exact:true});
      await img.waitFor();
      const src=await img.evaluate(async el=>{
        await el.decode();
        return new Promise((resolve,reject)=>{
          fetch(el.src).then(r=>r.blob()).then(b=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result);
            reader.readAsDataURL(b);
          }).catch(reject);
        });
      });
      const bytes=Buffer.from(src.split(",")[1],"base64");
      await verify(bytes,href,style);
      const save=dialog.getByRole("link",{name:type+" 저장",exact:true});
      assert.equal(await save.getAttribute("href"),await img.getAttribute("src"));
      if(style==="pen"){
        const strokes=await page.evaluate(()=>window.ink);
        assert.equal(trim(strokes.map(x=>x.text).join("")),trim(label));
        assert.equal(requests.length,1);
        assert.equal(await page.evaluate(()=>[...document.fonts].some(f=>f.family.includes("Osan QR")&&f.status==="loaded")),!offline);
        assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(id==="long")assert.ok(strokes.every(x=>!x.center));
        if(id==="station"||id==="school"||id==="pharmacy")assert.ok(strokes.every(x=>x.center));
        if(dir)await page.screenshot({path:join(dir,name+"-preview.png")});
        console.log(name,strokes[0].center?"inside":"below",strokes.map(x=>x.text).join(" / "));
      }
      if(dir){
        const file=join(dir,name+"-"+style+".png");
        await writeFile(file,bytes);
        if(style==="pen")manifest.push({id:name,label,url:href,style,file});
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await page.close()}
}
try{
  for(const item of cases)await check(item);
  await check(cases[0],true);
  if(dir)await writeFile(join(dir,"manifest.json"),JSON.stringify(manifest,null,2)+"\n");
}finally{await browser.close()}
