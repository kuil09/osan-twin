"use client";

import {useMemo, useSyncExternalStore} from "react";
import type { HomeMarker } from "@/components/CityMap";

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
// One campus can have two schools. Keep its map id and coordinates while
// addressing each pinned school by its own public name.
export function schoolMarker(markers: HomeMarker[], name: string) {
  const campus=markers.find(m=>m.id.startsWith("civic:school:") && m.label.split(" · ").includes(name));
  if (!campus || campus.label===name) return campus;
  return {...campus, lines:[name,...(campus.lines?.slice(1) ?? [])]};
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
