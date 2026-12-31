"use client";

import {useMemo, useSyncExternalStore} from "react";

const PIN_KEY = "osan-home-pins";
const change = "osan:pins-change";
const empty=()=>"";

function subscribe(notify:()=>void) {
  window.addEventListener("storage",notify);
  window.addEventListener(change,notify);
  return ()=>{
    window.removeEventListener("storage",notify);
    window.removeEventListener(change,notify);
  };
}
function read() {
  try {return localStorage.getItem(PIN_KEY) ?? ""} catch {return ""}
}

export function placeKey(place:{id:string;kind:string}) {
  return place.kind+":"+place.id;
}
function validId(id:unknown):id is string {
  return typeof id==="string" && /^(stop:\d{9}|(?:site|clinic|pharmacy|library|civic):[^\r\n]{1,180})$/.test(id);
}
export function pinIds(raw:string):string[] {
  if (!raw) return [];
  try {
    const stored=JSON.parse(raw);
    return Array.isArray(stored) ? [...new Set(stored.filter(validId))] : [];
  } catch {return []}
}

export function useHomePins() {
  const raw=useSyncExternalStore(subscribe,read,empty);
  return useMemo(()=>pinIds(raw),[raw]);
}

// Save public identifiers only. Never store live schedules, health hours,
// the current map centre, or a copy of the user's home in this list.
export function savePins(ids:string[]) {
  try {
    if(ids.length) localStorage.setItem(PIN_KEY,JSON.stringify(ids));
    else localStorage.removeItem(PIN_KEY);
    window.dispatchEvent(new Event(change));
    return true;
  } catch { return false }
}
export function togglePin(key:string) {
  if(!validId(key)) return false;
  const ids=pinIds(read());
  return savePins(ids.includes(key) ? ids.filter(id=>id!==key) : [...ids,key]);
}
