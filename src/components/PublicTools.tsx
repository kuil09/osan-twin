"use client";

import { useEffect } from "react";

type Registry = { registerTool: (definition:object, options?:{signal:AbortSignal})=>Promise<void>|void };

export function PublicTools() {
  useEffect(() => {
    if (!window.isSecureContext || window.top !== window) return;
    const manager=(window as Window & {toolManager?:Registry}).toolManager;
    const draft=typeof manager?.registerTool==="function";
    const registry=draft ? manager : (document as Document & {modelContext?:Registry}).modelContext;
    if (!registry || typeof registry.registerTool!=="function") return;
    const lifetime=new AbortController();
    const {signal}=lifetime;
    // The draft puts registration lifetime on the tool, Chromium accepts it
    // as an option. Register on just one API and release on layout unmount.
    void import("@/lib/public-tools").then(async ({publicTools})=>{
      if (signal.aborted) return;
      await Promise.allSettled(publicTools().map(async ({name,execute,...schema})=>{
        if (draft) {
          await registry.registerTool({name,execute,signal,naturalLanguageProperties:{
            ...schema,annotations:{effectHint:"none",outputTrustHint:"untrusted",audienceHint:"user"},
          }});
        } else {
          await registry.registerTool({name,execute,...schema,
            annotations:{readOnlyHint:true,untrustedContentHint:true,consequentialHint:false},
          },{signal});
        }
      }));
    }).catch(()=>{ /* The interactive map works independently of agent APIs. */ });
    return ()=>lifetime.abort();
  },[]);
  return null;
}
