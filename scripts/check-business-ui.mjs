// node scripts/check-business-ui.mjs — isolated sheet, no server or external traffic
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "playwright-core";
import ts from "typescript";

const read=file=>readFileSync(new URL("../src/"+file,import.meta.url),"utf8");
const require=createRequire(import.meta.url);
const {outputText}=ts.transpileModule(read("components/BusinessSupport.tsx"),{
  fileName:"BusinessSupport.tsx",
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
});
const result={};
const fixed={parse:Date.parse,now:()=>Date.parse("2027-01-03T12:00:00+09:00")};
new Function("require","exports","Date",outputText)(id=>id.endsWith(".css")?{}:require(id),result,fixed);
const section=renderToStaticMarkup(createElement(result.BusinessSupport));
const css=read("app/globals.css")+"\n"+read("components/business-support.css");
const browser=await chromium.launch({channel:"chrome",headless:true});
try {
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:844},isMobile:width<800,hasTouch:width<800});
    await page.route("**/*",route=>route.abort());
    await page.setContent('<!doctype html><html lang="ko"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><section class="home-sheet detail-sheet dock-sheet">'+section+'</section></html>');
    const headings=page.locator(".business-support summary");
    assert.equal(await headings.count(),4);
    for(const heading of await headings.all()){
      if(width<800)await heading.tap();
      else await heading.click();
    }
    assert.equal(await page.locator("details[open]").count(),4);
    const report=await page.locator(".business-support").evaluate(el=>{
      const width=el.getBoundingClientRect();
      const problems=[];
      for(const node of el.querySelectorAll("summary,a,p,b,small")){
        const rect=node.getBoundingClientRect();
        if(!rect.width || rect.left<width.left-1 || rect.right>width.right+1 ||
           (node.matches("a,summary") && rect.height<44))problems.push(node.textContent);
      }
      if(el.scrollWidth>el.clientWidth+1)problems.push("overflow");
      return {problems,links:el.querySelectorAll("a").length};
    });
    assert.deepEqual(report.problems,[],String(width));
    for(const href of ["https://total.comwel.or.kr/","https://www.sbiz24.kr/","https://www.smart-factory.kr/"]){
      const link=page.locator('a[href="'+href+'"]');
      await link.focus();
      await link.scrollIntoViewIfNeeded();
      assert.equal(await link.getAttribute("rel"),"noopener noreferrer");
      assert.ok(await link.evaluate(a=>a===document.activeElement));
    }
    console.log(width+"px · 열린 항목 4개 · 링크 "+report.links+"개 · 통과");
    await page.close();
  }
} finally {
  await browser.close();
}
