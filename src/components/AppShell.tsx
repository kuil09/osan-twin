"use client";

import "./source-nav.css";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "우리집" },
  { href: "/map", label: "지도" },
  { href: "/search", label: "찾기" },
  { href: "/sources", label: "출처" },
];

function Icon({ name }: { name: string }) {
  if (name === "출처") {
    return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14" />
    </svg>;
  }
  if (name === "우리집") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
  }
  if (name === "지도") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 4 6v14l5-2 6 2 5-2V4l-5 2-6-2z" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M9 4v14M15 6v14" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m16 16 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const home = pathname === "/";

  return (
    <div className={`shell ${home ? "home-shell" : ""}`}>
      {home ? null : (
        <header className="topbar">
          <Link href="/" className="brand">
            <strong>오산 트윈</strong>
          </Link>
          <nav className="desktop-nav" aria-label="주요 메뉴">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} prefetch={link.href === "/sources" ? false : null} aria-current={active(link.href) ? "page" : undefined} className={active(link.href) ? "active" : ""}>
                {link.label}
              </Link>
            ))}
          </nav>
        </header>
      )}
      {children}
      <nav className="bottom-nav" aria-label="하단 메뉴">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} prefetch={link.href === "/sources" ? false : null} aria-current={active(link.href) ? "page" : undefined} className={active(link.href) ? "active" : ""}>
            <Icon name={link.label} />
            {link.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
