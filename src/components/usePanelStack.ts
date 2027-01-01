"use client";

import { serviceRoute } from "@/lib/local-services/guide";
import { cameraRoute } from "@/lib/camera-link";
import { calendarRoute, calendarView } from "@/lib/calendar-link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// Calendar and traffic lists unmount when a detail opens. A stable identifier
// lets Back find the new button without retaining an entire detached panel.
type Trigger = HTMLElement | { entry:string; occurrence?:string };
type Entry<T extends string, D> = {
  panel:T | null;
  selected?: D;
  calendarArticle?:boolean;
  trigger?: Trigger;
  y?:number;
  expanded?:(number|string)[];
};

// Keep details and home coordinates in memory. Browser history only receives a
// local index, so a shared URL never contains a user's facility or saved home.
export function usePanelStack<T extends string, D>(current:D, restore:(data:D)=>void) {
  const entries = useRef<Entry<T,D>[]>([{ panel:null }]);
  const session = useRef("");
  const at = useRef(0);
  const [step, setStep] = useState({index:0});
  const currentRef = useRef(current);
  const restoreRef = useRef(restore);
  const focusReturn = useRef<Trigger | undefined>(undefined);
  const restoring = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    currentRef.current = current;
    restoreRef.current = restore;
    entries.current[at.current].selected = current;
  });
  const visit = useCallback((index:number) => {
    const from = entries.current[at.current];
    const to = entries.current[index];
    if (!to) return;
    if (index < at.current) focusReturn.current = entries.current[index + 1]?.trigger;
    else focusReturn.current = undefined;
    if (from.panel) from.selected = currentRef.current;
    if (to.panel && to.selected) restoreRef.current(to.selected);
    at.current = index;
    restoring.current = true;
    setStep({index});
  },[]);
  const ownsEntry = useCallback(() => Boolean(session.current && history.state?.osanStack === session.current),[]);
  const closeAll = useCallback(() => {
    const n = at.current;
    if (!n) return;
    if (history.state?.osanStack !== session.current) {visit(0);return}
    if (n<history.length) {history.go(-n);return}
    // Browsers can evict the original map entry on a long trail. Going
    // back past the beginning would silently leave the detail open.
    const state={...history.state};
    delete state.osanStack;
    delete state.level;
    delete state.osanVideoViewer;
    delete state.osanPageViewer;
    history.replaceState(state,"",location.pathname+location.search);
    visit(0);
    session.current="";
    entries.current=[{panel:null}];
  },[visit]);
  const back = useCallback(() => {
    if (at.current < 1) return;
    if (history.state?.osanStack === session.current) history.back();
    else visit(at.current - 1);
  },[visit]);
  const open = useCallback((panel:T|null, hash = "", mode?:"adopt"|"push") => {
    if (!panel) { closeAll(); return; }
    if (!session.current) session.current = String(performance.timeOrigin) + "-" + performance.now();
    const curr = entries.current[at.current];
    const dock = ["today","apply","changes","news","officials"];
    // Bound recursive nearby-place taps, not transitions between a list
    // and its detail. A detail always needs its own parent for Back.
    // An in-sheet shortcut has a parent even when both screens are dock tabs.
    const replace = !mode && !!curr.panel && ((dock.includes(curr.panel) && dock.includes(panel)) ||
      (curr.panel === panel && (panel !== "place" || at.current >= 10)));
    const node = document.querySelector<HTMLElement>(".detail-sheet, .site-panel");
    if (node) {
      curr.y = node.scrollTop;
      curr.expanded = Array.from(node.querySelectorAll("details")).flatMap((d,i) => d.open ? [d.dataset.job ?? i] : []);
    }
    curr.selected = currentRef.current;
    const index = replace ? at.current : at.current + 1;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const trigger = active?.dataset.entry ? { entry:active.dataset.entry,occurrence:active.dataset.occurrence } : active;
    const calendarArticle=panel==="life" && !!calendarRoute(hash)?.entry;
    entries.current.splice(index,Infinity,{ panel,calendarArticle,trigger:replace ? curr.trigger : trigger });
    // A public detail link can open during hydration, before
    // the framework starts wrapping pushState. Keep its existing route
    // metadata so Back restores the panel without a document reload.
    const state = {...history.state,osanStack:session.current,level:index};
    delete state.osanVideoViewer;
    delete state.osanPageViewer;
    // A previous shared place must not become the address of a different panel.
    const url = location.pathname + (hash.startsWith("?") || new URLSearchParams(location.search).has("place") ? "" : location.search) + hash;
    if (replace || mode==="adopt") history.replaceState(state, "", url);
    else history.pushState(state, "", url);
    const evicted=index-history.length;
    if (evicted>0) delete entries.current[evicted];
    at.current = index;
    focusReturn.current = undefined;
    restoring.current = false;
    setStep({index});
  },[closeAll]);

  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      if ((serviceRoute(location.hash) || location.hash==="#services" || location.hash==="#traffic" || location.hash==="#osaek-pay" || location.hash==="#benefits" || location.hash==="#rentals" || location.hash==="#jobs" || location.hash==="#videos" || location.hash==="#civic" || location.hash==="#pins" || location.hash.startsWith("#site-") || calendarView(location.hash) || cameraRoute(location.hash)) && event.state?.osanStack !== session.current) return;
      const index = event.state?.osanStack === session.current ? event.state.level : 0;
      // Forward can revisit a viewer history entry after its iframe has
      // been destroyed. Return to the still-open sheet. Never create
      // another viewer or retain an extra step that swallows Back.
      if (event.state?.osanHomeFinder || (event.state?.osanVideoViewer || event.state?.osanPageViewer) && event.state.osanStack===session.current) {
        history.back();
        return;
      }
      if (at.current !== index) visit(index);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && at.current && !event.defaultPrevented) {
        event.preventDefault();
        back();
      }
    };
    window.addEventListener("popstate",pop);
    window.addEventListener("keydown",key);
    return () => {
      window.removeEventListener("popstate",pop);
      window.removeEventListener("keydown",key);
    };
  },[visit,back]);

  useLayoutEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    const pane = document.querySelector<HTMLElement>(".detail-sheet, .site-panel");
    const item = entries.current[step.index];
    // Calendar rows have stable identifiers. Other DOM nodes can only
    // receive focus while connected, so don't retain detached sheets.
    if (item?.trigger instanceof HTMLElement && !item.trigger.isConnected) item.trigger=undefined;
    if (pane) {
      if (restoring.current) {
        const expanded = item?.expanded ?? [];
        pane.querySelectorAll("details").forEach((d,i) => { if (expanded.includes(d.dataset.job ?? i)) d.open = true; });
      }
      pane.scrollTop = item?.y ?? 0;
      pane.tabIndex = -1;
    }
    const previous = focusReturn.current;
    focusReturn.current = undefined;
    if (pane && previous && "entry" in previous) {
      const button = Array.from(pane.querySelectorAll<HTMLButtonElement>("button[data-entry]"))
        .find(row=>row.dataset.entry===previous.entry && row.dataset.occurrence===previous.occurrence);
      const tab = pane.querySelector<HTMLButtonElement>('.calendar-switch button[aria-pressed="true"]');
      const target = button ?? tab ?? pane;
      if (!button && tab) pane.scrollTop = 0;
      target.focus({preventScroll:true});
    } else if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true});
    else (pane ?? document.querySelector<HTMLElement>(".map-canvas canvas"))?.focus({preventScroll:true});
    restoring.current = false;
  },[step]);

  return {ownsEntry, sheet:entries.current[step.index]?.panel ?? null, setSheet:open, closeAll, back,
    calendarArticle:entries.current[step.index]?.calendarArticle,
    previous:entries.current[step.index - 1]?.panel ?? null, depth:step.index};
}
