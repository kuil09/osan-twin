"use client";

const KEY = "osan-twin-dong";

export function readDongPref() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(KEY) ?? "";
}

export function writeDongPref(dong: string) {
  window.localStorage.setItem(KEY, dong);
  window.dispatchEvent(new Event("osan-dong-pref"));
}
