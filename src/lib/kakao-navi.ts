import type { naviDestination } from "./directions";

const appKey=process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY;
export const naviConfigured=!!appKey;

type SDK = {
  init:(key:string)=>void;
  isInitialized:()=>boolean;
  Navi:{start:(point:ReturnType<typeof naviDestination>)=>void};
};

let loading:Promise<SDK> | undefined;
function initialize(sdk?:SDK) {
  if (!sdk || !appKey) throw new Error("Kakao SDK unavailable");
  // The official SDK installs Navi only after Kakao.init().
  if (!sdk.isInitialized()) sdk.init(appKey);
  if (!sdk.Navi?.start) throw new Error("Kakao Navi unavailable");
  return sdk;
}

// No preload or external connection on initial render or when opening the
// picker. A failed load must not prevent a later retry.
export function loadKakaoNavi():SDK | Promise<SDK> {
  const client=window as Window & {Kakao?:SDK};
  if (client.Kakao) return initialize(client.Kakao);
  if (loading) return loading;
  loading=new Promise<SDK>((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js";
    script.integrity="sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj";
    script.crossOrigin="anonymous";
    script.referrerPolicy="origin";
    const timer=window.setTimeout(()=>finish(false),8000);
    function finish(loaded:boolean) {
      window.clearTimeout(timer);
      script.onload=script.onerror=null;
      script.remove();
      loading=undefined;
      try { resolve(initialize(loaded ? client.Kakao : undefined)); }
      catch (error) { reject(error); }
    }
    script.onload=()=>finish(true);
    script.onerror=()=>finish(false);
    document.head.appendChild(script);
  });
  return loading;
}
