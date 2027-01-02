"use client";

import "./source-nav.css";
import "./brand.css";
import { Directions } from "./Directions";
import { useEffect } from "react";
import Image from "next/image";
import { UsagePageView, recordUsage } from "./PrivacyChoices";
import { useHomePins } from "@/lib/home-pins";
import { PinIcon } from "./PinButton";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Keep the external stylesheet out of the HTML render path. A slow font CDN
// must not prevent the local UI, map and buttons from becoming usable.
function loadTypeface() {
  if (document.getElementById("osan-typeface")) return;
  const style=document.createElement("link");
  style.id="osan-typeface";
  style.rel="stylesheet";
  // WebKit can suspend layout of *new* nodes under a pending stylesheet.
  // Only match the screen after the stylesheet has finished loading.
  style.media="print";
  style.onload=()=>{
    style.onload=null;
    // Updating the link attribute re-fetches the sheet in some WebKit builds.
    if (style.sheet) style.sheet.media.mediaText="all";
    else style.media="all";
  };
  style.crossOrigin="anonymous";
  style.referrerPolicy="no-referrer";
  style.integrity="sha384-2nNKoOPayicGa+aRguOQuiZP+RqQ4G3jalfDeOgftkKD7zBM2gJXTwcFqCZltdv0";
  style.href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css";
  document.head.appendChild(style);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  useEffect(loadTypeface, []);
  const pathname = usePathname();
  const pins = useHomePins();
  const home = pathname === "/";
  const title = (
    <strong className="osan-wordmark">
      <Image unoptimized src="/clay/osan-twin.png" width={36} height={36} alt="" loading="eager" />
      오산 <span>트윈</span>
    </strong>
  );
  return (
    <div className={`shell ${home ? "home-shell" : ""}`}>
      <UsagePageView />
      <header className="topbar">
        <div className="brand-stack">
          {home ? title : <Link href="/" className="brand">{title}</Link>}
          {(home || pathname==="/map") && <a className="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>}
        </div>
        <nav className="desktop-nav" aria-label="주요 메뉴">
          <Link href="/" onClick={event => {
            if (!home || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            recordUsage("map");
            window.dispatchEvent(new Event("osan:home"));
          }} aria-current={home ? "page" : undefined} className={home ? "active" : ""}>집으로</Link>
          {(home || pathname==="/map" || pins.length>0) &&
            <Link prefetch={false} className="saved-shortcut" href="/#pins" aria-label={"우리집 고정 장소 "+pins.length+"곳"} onClick={e=>{
              if (!home || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
              e.preventDefault();
              window.dispatchEvent(new Event("osan:pins"));
            }}>
              <PinIcon filled={!!pins.length}/>고정 장소{pins.length>0 && <b>{pins.length}</b>}
            </Link>}
          <Link href="/sources" prefetch={false} aria-current={pathname === "/sources" ? "page" : undefined}>출처</Link>
        </nav>
      </header>
      {children}
      <Directions key={pathname}/>
    </div>
  );
}
