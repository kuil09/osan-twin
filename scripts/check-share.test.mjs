import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {PNG} from "pngjs";
import {shareCode, shareHref} from "../src/lib/share.ts";

const asset = path => readFile(new URL("../"+path, import.meta.url));

test("A printed QR remains valid, normalizes Hangul and never serializes private fields", async () => {
  const link = shareHref({kind:"site", id:"osan-station", name:"secret", lat:37, lon:127, home:"home", pins:["a"], session:"private"});
  assert.equal(link,"https://osan-twin.vercel.app/?place=site-0mo0flt0ui7zr5");
  assert.ok((await asset("public/llms.txt")).toString().includes(link));
  const name = "중앙동 행정복지센터";
  assert.equal(shareCode("office",name.normalize("NFD")),shareCode("office",name));
  for (const kind of ["market","visit"]) {
    const url=new URL(shareHref({kind,id:"상가/1동?user=private#fragment"}));
    assert.equal(url.pathname,"/market/osaek");
    assert.match(url.search,/^\?place=(market|visit)-[a-z0-9]{14}$/);
    assert.equal(url.hash,"");
  }
});

test("The icon directory points to four valid PNGs with transparent corners", async () => {
  const file = await asset("src/app/favicon.ico");
  assert.deepEqual([...file.subarray(0,6)],[0,0,1,0,4,0]);
  let cursor=6+4*16;
  for (const [i,side] of [16,32,48,64].entries()) {
    const entry=6+i*16;
    assert.deepEqual([...file.subarray(entry,entry+8)],[side,side,0,0,1,0,32,0]);
    const length=file.readUInt32LE(entry+8);
    assert.equal(file.readUInt32LE(entry+12),cursor);
    const png=PNG.sync.read(file.subarray(cursor,cursor+length));
    assert.deepEqual([png.width,png.height],[side,side]);
    assert.equal(png.data[3],0);
    assert.ok(png.data.some((value,index)=>index%4===3 && value===255));
    cursor+=length;
  }
  assert.equal(cursor,file.length);
});

test("Brand, home-screen tile and link preview keep their dimensions and download budgets", async () => {
  for (const [key,width,height,budget] of [["twin",112,112,50],["touch",180,180,100],["preview",1200,630,200]]) {
    const bytes=await asset("public/clay/osan-"+key+".png");
    assert.ok(bytes.length<budget*1024,key+" size");
    const png=PNG.sync.read(bytes);
    assert.deepEqual([png.width,png.height],[width,height]);
    if(key!=="twin") assert.ok(png.data.every((v,i)=>i%4!==3 || v===255));
  }
});
