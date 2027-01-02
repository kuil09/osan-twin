"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

export function useMediaDialog(onClose:()=>void, keepOnHide=false) {
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog = modal.current!;
    dialog.showModal();
    const escape = (event:KeyboardEvent)=>{
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    const hide = ()=>{ if (document.hidden && !keepOnHide) onClose(); };
    window.addEventListener("keydown",escape,true);
    window.addEventListener("popstate",onClose);
    window.addEventListener("pagehide",onClose);
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      window.removeEventListener("keydown",escape,true);
      window.removeEventListener("popstate",onClose);
      window.removeEventListener("pagehide",onClose);
      document.removeEventListener("visibilitychange",hide);
      dialog.close();
    };
  },[onClose,keepOnHide]);
  return modal;
}

// Keep the viewer separate from the facility sheet. No venue, coordinates,
// video ID or other selection is written to browser history.
export function useMediaViewer<T extends HTMLButtonElement|HTMLAnchorElement=HTMLButtonElement>(key:string,flag:"osanVideoViewer"|"osanPageViewer"|"osanHomeFinder") {
  const [viewer,setViewer] = useState<string>();
  const openButton = useRef<T>(null);
  const viewing = useRef(false);
  const restoreFocus=useRef(false);
  const closeViewer = useCallback(()=>{
    if (!viewing.current) return;
    viewing.current=false;
    setViewer(undefined);
    if (history.state?.[flag]) history.back();
    restoreFocus.current=true;
  },[flag]);
  const openViewer = useCallback(()=>{
    if (viewing.current) return;
    viewing.current=true;
    // Preserve the sheet's level. A back gesture closes only the viewer.
    const {osanStack,level,osaekTrail}=history.state ?? {};
    if (!history.state?.[flag]) history.pushState({osanStack,level,...(osaekTrail && {osaekTrail}),[flag]:true},"");
    setViewer(key);
  },[flag,key]);
  useLayoutEffect(()=>{
    if (viewer && viewer!==key) closeViewer();
    // The opener stays inert until the dialog cleanup has run.
    if (!viewer && restoreFocus.current) {
      restoreFocus.current=false;
      openButton.current?.focus({preventScroll:true});
    }
  },[viewer,key,closeViewer]);
  useLayoutEffect(()=>()=>{
    // The source may be withdrawn during a feed refresh.
    if(viewing.current && history.state?.[flag])history.back();
  },[flag]);
  return {viewer,openButton,openViewer,closeViewer};
}
