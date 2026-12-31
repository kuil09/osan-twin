"use client";

import "./source-nav.css";
import { UsagePageView, recordUsage } from "./PrivacyChoices";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const home = pathname === "/";
  return (
    <div className={`shell ${home ? "home-shell" : ""}`}>
      <UsagePageView />
      <header className="topbar">
        <div className="brand-stack">
          {home ? <strong>오산 트윈</strong> : <Link href="/" className="brand"><strong>오산 트윈</strong></Link>}
          {(home || pathname==="/map") && <a className="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>}
        </div>
        <nav className="desktop-nav" aria-label="주요 메뉴">
          <Link href="/" onClick={event => {
            if (!home || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            recordUsage("map");
            window.dispatchEvent(new Event("osan:home"));
          }} className={home ? "active" : ""}>집으로</Link>
          <Link href="/sources" prefetch={false} aria-current={pathname === "/sources" ? "page" : undefined}>출처</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
