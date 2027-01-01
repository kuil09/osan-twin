// Token checks cover surfaces a screenshot alone cannot sample consistently,
// including the canvas gradient and a label floating above dark terrain.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const css=readFileSync(new URL("../src/app/theme.css",import.meta.url),"utf8");
const palette=new Map(Array.from(css.matchAll(/--([\w-]+):\s*#([\da-f]{6}(?:[\da-f]{2})?);/gi),
  ([,role,hex])=>[role,hex.match(/../g).map(channel=>parseInt(channel,16))]));

function rgb(role) {
  assert.ok(palette.has(role),"Missing theme colour --"+role);
  return palette.get(role);
}

function luminance(rgb){
  const [r,g,b]=rgb.map(v=>v/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}

function check(fg,backgrounds,limit=4.5){
  const a=luminance(rgb(fg));
  for(const bg of backgrounds){
    const [r,g,b,alpha=255]=rgb(bg);
    // A conservative bound for the colour behind the text, even on black
    // or white terrain. Use the closest luminance inside that interval.
    const lo=[r,g,b].map(v=>Math.floor(v*alpha/255));
    const hi=[r,g,b].map(v=>Math.ceil(v*alpha/255+255-alpha));
    const closest=Math.max(luminance(lo),Math.min(luminance(hi),a));
    const ratio=(Math.max(a,closest)+.05)/(Math.min(a,closest)+.05);
    assert.ok(ratio>=limit,fg+" / "+bg+" contrast "+ratio.toFixed(3)+" < "+limit);
  }
}

test("기본 배경과 지도 위 패널에서 작은 글자·선택 메뉴의 대비",()=>{
  const pale=["surface","surface-soft","surface-inset","header","floating","canvas","canvas-start",
    "canvas-end","primary-soft","primary-hover","night-soft"];
  for(const fg of ["ink","muted","primary","primary-strong"])check(fg,pale);
  check("on-primary",["primary","primary-strong","night","slate","coral"]);
  check("control-edge",pale,3);
  for(const fg of ["brand","brand-accent"])check(fg,["header"]);
  check("focus",pale,3);
});

test("영업·마감·휴무·휴일과 우리집·소식 표지의 대비",()=>{
  check("on-primary",["open","closed","coral-ink"]);
  check("later-ink",["later"]);
  check("open-ink",["open-soft"]);
  check("coral-ink",["coral-soft"]);
  check("caution-ink",["caution-soft"]);
  for(const fg of ["holiday","saturday","open","coral"])check(fg,["surface","surface-inset"]);
});
