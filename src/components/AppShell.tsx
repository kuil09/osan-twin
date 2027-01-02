"use client";

import "./source-nav.css";
import "./brand.css";
import { Directions } from "./Directions";
import Image from "next/image";
import { UsagePageView, recordUsage } from "./PrivacyChoices";
import { useHomePins } from "@/lib/home-pins";
import { PinIcon } from "./PinButton";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppShell({ children }: { children: React.ReactNode }) {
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
