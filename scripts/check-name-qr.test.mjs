import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import jsQR from "jsqr";
import QRCode from "qrcode";
import errorCorrection from "qrcode/lib/core/error-correction-code.js";
import {nameLines,nameSymbol} from "../src/lib/name-qr.ts";
import {shareHref} from "../src/lib/share.ts";

// V6 has four equally sized, interleaved Reed-Solomon blocks for both Q
// and H. Track *codewords* per block, not a percentage of the canvas.
function verifyWindow(url,level,expectedWidth){
  const {matrix,window}=nameSymbol(url);
  assert.equal(matrix.size,41);
  assert.equal(window.width,expectedWidth);
  assert.equal(window.x*2+expectedWidth,41);
  const reference=QRCode.create([{data:new TextEncoder().encode(url),mode:"byte"}],
    {version:6,errorCorrectionLevel:level});
  assert.deepEqual(matrix.data,reference.modules.data);
  const n=errorCorrection.getBlocksCount(6,reference.errorCorrectionLevel);
  const parity=errorCorrection.getTotalCodewordsCount(6,reference.errorCorrectionLevel);
  assert.equal(n,4);
  assert.equal(parity,level==="H"?112:96);
  const blocks=Array.from({length:n},()=>new Set());
  const cut=(x,y)=>x>=window.x&&x<window.x+window.width&&y>=14&&y<27;
  let count=0,bit=0,up=true;
  for(let right=40;right>0;right-=2){
    if(right===6)right--;
    for(let i=0;i<41;i++){
      const y=up?40-i:i;
      for(const x of [right,right-1]){
        if(matrix.isReserved(y,x))continue;
        if(cut(x,y)){
          ++count;
          const word=Math.floor(bit/8);
          assert.ok(word<172);
          blocks[word%n].add(word);
        }
        bit++;
      }
    }
    up=!up;
  }
  assert.equal(bit,172*8+7);
  assert.equal(count,expectedWidth*13,"Function pattern inside label");
  for(const words of blocks)assert.ok(words.size<=parity/n/2-4,"Insufficient correction headroom");

  // Invert the full rectangle, even the cells where the lettering is white.
  const side=196;
  const image=new Uint8ClampedArray(side*side*4).fill(255);
  for(let y=0;y<41;y++)for(let x=0;x<41;x++) {
    if(Boolean(matrix.get(y,x))===cut(x,y))continue;
    for(let r=0;r<4;r++)for(let c=0;c<4;c++){
      const offset=((16+4*y+r)*side+16+4*x+c)*4;
      image.fill(0,offset,offset+3);
    }
  }
  assert.equal(jsQR(image,side,side)?.data,url);
}

test("이름 QR은 긴 시장 링크와 일반 주소 모두 네 모서리 여백·정렬 무늬·블록 여유를 지킨다",()=>{
  for (const kind of ["site","library","pharmacy","market","visit","inspection"]){
    const url=shareHref({kind,id:"같은 이름 A-123"});
    if(url.length<=58) verifyWindow(url,"H",17);
    else verifyWindow(url,"Q",15);
  }
  verifyWindow("a".repeat(58),"H",17);
  verifyWindow("b".repeat(59),"Q",15);
  verifyWindow("b".repeat(74),"Q",15);
  assert.equal(nameSymbol("b".repeat(75)).window,undefined);
});

test("손글씨는 시설 전체 이름과 호수·기점·방향을 보존한다",()=>{
  for(const [name,expected] of [
    ["오산역",["오산역"]],
    ["오산오색시장",["오산","오색시장"]],
    ["오산시 소리울도서관",["오산시","소리울도서관"]],
    ["청학로173번길 옐로카펫",["청학로","173번길","옐로카펫"]],
    ["고객지원센터",["고객","지원센터"]],
    ["현대동탄서비스검사소",["현대동탄","서비스검사소"]],
    ["매홀초등학교 옐로카펫",["매홀초등학교","옐로카펫"]],
    ["경기오산소프트웨어고등학교",["경기오산","소프트웨어","고등학교"]],
  ])assert.deepEqual(nameLines(name.normalize("NFD"),5),expected);
  assert.deepEqual(nameLines("오산다원의료소비자생활협동조합케이메디의원",16),["오산다원의료소비자","생활협동조합케이메디의원"]);
  for(const name of ["대원1동 행정복지센터 (우측)","금암동 123-45 제설함","오산역 e-편한세상 1단지 아파트",
    "오색시장 정류장 (24179)","세교로 · 기점","A·B 1층 (오산점)","아주 긴 시설명".repeat(6)]){
    for(const cap of [5,16]){
      const lines=nameLines(name,cap);
      assert.ok(lines.length<=3 && lines.every(Boolean));
      assert.equal(lines.join("").replaceAll(" ",""),name.replaceAll(" ",""));
    }
  }
});

test("손글씨 파일·OFL·버전 주소를 묶어서 배포한다",()=>{
  const source=readFileSync(new URL("../src/lib/name-qr.ts",import.meta.url),"utf8");
  const [,path,hash]=source.match(/"(\/fonts\/gaegu-qr-([a-f0-9]{10})\.woff2)"/);
  const file=readFileSync(new URL("../public"+path,import.meta.url));
  assert.equal(file.subarray(0,4).toString(),"wOF2");
  assert.ok(file.length<230*1024);
  assert.equal(createHash("sha256").update(file).digest("hex").slice(0,10),hash);
  const license=readFileSync(new URL("../public/licenses/gaegu.txt",import.meta.url),"utf8");
  assert.match(license,/Copyright 2018 The Gaegu Project Authors/);
  assert.match(license,/SIL OPEN FONT LICENSE Version 1\.1/i);
});
