import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readView } from "./guide";

type View = ReturnType<typeof readView>;
const depth = (v: View) => v.building ? 2 : v.area || v.facility ? 1 : 0;
const parent = (v: View) => v.facility ? "visit" : v.building ? v.area!.id : "lanes";
function returnTitle(v: View) {
  return v.area?.name ?? (v.tab === "visit" ? "주차·편의시설" : v.tab === "shops" ? "전체 점포" : "골목 목록");
}

function write(hash: string, trail: string[], push = false) {
  const url = location.pathname + location.search + hash;
  const state = { ...history.state, osaekTrail: trail };
  if (push) history.pushState(state, "", url);
  else history.replaceState(state, "", url);
}

// The share link identifies a public road address and, optionally, a tenant.
// Only the current visit keeps directory scroll, filter and focus information.
export function useMarketView() {
  const [{ hash, trail }, setPage] = useState<{hash:string;trail:string[]}>({hash:"",trail:[]});
  const [group,setGroup] = useState("");
  const [large,setLarge] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const pendingTab = useRef<string | undefined>(undefined);
  const saved = useRef(new Map<string,{ y:number; key?:string; filter:string }>());
  const view = useMemo(()=>readView(hash),[hash]);
  const previous = trail.at(-1);
  const backTitle = returnTitle(readView(previous ?? parent(view)));

  useEffect(()=>{
    function sync(){
      if (pendingTab.current !== undefined) {
        write(pendingTab.current,[]);
        pendingTab.current = undefined;
        saved.current.clear();
      }
      const hash = location.hash;
      const trail = history.state?.osaekTrail ?? [];
      setPage(current=>current.hash===hash ? current : {hash,trail});
      setLarge(false);
    }
    sync();
    window.addEventListener("popstate",sync);
    window.addEventListener("hashchange",sync);
    return ()=>{
      window.removeEventListener("popstate",sync);
      window.removeEventListener("hashchange",sync);
    };
  },[]);

  const navigate = useCallback((key:string, shop?:string)=>{
    const target = key==="lanes" ? "" : "#"+encodeURIComponent(key)+(shop?"/"+encodeURIComponent(shop):"");
    setLarge(false);
    if (target===hash) return;
    const ancestor = trail.lastIndexOf(target);
    if (ancestor>=0) {
      history.go(ancestor-trail.length);
      return;
    }
    const next = readView(target);
    if (depth(next)===0 && trail.length) {
      // Switching tabs must not leave a hidden stack of old address panels.
      pendingTab.current=target;
      history.go(-trail.length);
      return;
    }
    const push = depth(next)>depth(view);
    if (push) {
      const active = document.activeElement;
      saved.current.set(hash,{y:list.current?.scrollTop ?? 0, filter:group,
        key:active instanceof HTMLElement ? active.dataset.returnKey : undefined});
    }
    const path = push ? [...trail,hash] : trail;
    write(target,path,push);
    setPage({hash:target,trail:path});
  },[hash,trail,view,group]);

  const back = () => {
    if (previous!==undefined) history.back();
    else navigate(parent(view));
  };

  // Restoring a filter changes the number of rows. Scroll only after they
  // are mounted and find the new button by its stable key, never a stale node.
  const restoring = useRef(false);
  useLayoutEffect(()=>{
    restoring.current = true;
    setGroup(saved.current.get(hash)?.filter ?? "");
  },[hash]);
  useLayoutEffect(()=>{
    if (!restoring.current || !list.current) return;
    const origin = saved.current.get(hash);
    if (group !== (origin?.filter ?? "")) return;
    restoring.current = false;
    list.current.scrollTop = origin?.y ?? 0;
    const trigger = origin?.key && Array.from(list.current.querySelectorAll<HTMLElement>("[data-return-key]"))
      .find(el=>el.dataset.returnKey===origin.key);
    if (trigger) trigger.focus({preventScroll:true});
    else if (origin || (depth(view) && document.activeElement===document.body)) list.current.focus({preventScroll:true});
    saved.current.delete(hash);
  },[hash,group,view]);

  return { view, group, setGroup, large, setLarge, list, navigate, back,
    backTitle:depth(view) ? backTitle : undefined };
}
