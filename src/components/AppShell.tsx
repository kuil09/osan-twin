"use client";

import "./source-nav.css";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const home = pathname === "/";
  return (
    <div className={`shell ${home ? "home-shell" : ""}`}>
      <header className="topbar">
        <Link href="/" className="brand"><strong>오산 트윈</strong></Link>
        <nav className="desktop-nav" aria-label="주요 메뉴">
          <Link href="/" onClick={event => { if (home && location.hash.startsWith("#site-")) { event.preventDefault(); location.hash = ""; } }} aria-current={home ? "page" : undefined} className={home ? "active" : ""}>우리집</Link>
          <Link href="/sources" prefetch={false} aria-current={pathname === "/sources" ? "page" : undefined}>출처</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
