"use client";

import "./source-nav.css";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import type { SearchData } from "@/lib/search-data";

const SearchView = dynamic(() => import("./SearchView").then(module => module.SearchView), {
  loading: () => <p role="status">검색창을 여는 중입니다.</p>,
});

function HomeSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [data, setData] = useState<SearchData | null>(null);
  const [failed, setFailed] = useState(false);

  async function showSearch() {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (data) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    try {
      const response = await fetch("/api/search", { signal: controller.signal });
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }

  return (
    <>
      <button className="open-search" type="button" aria-haspopup="dialog" onClick={showSearch}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="10" r="6.5" /><path d="m15 15 6 6" />
        </svg>
        찾기
      </button>
      <dialog ref={dialog} className="home-search" aria-label="우리집 동네 검색" onClose={() => { request.current?.abort(); }}>
        <div className="search-actions">
          <button type="button" onClick={() => dialog.current?.close()}>닫기</button>
        </div>
        {failed ? <p role="alert">검색 정보를 불러오지 못했습니다. <button type="button" onClick={showSearch}>다시 시도</button></p>
          : data ? <SearchView {...data} embedded /> : <p role="status">동네 정보를 불러오는 중입니다.</p>}
      </dialog>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const home = pathname === "/";
  return (
    <div className={`shell ${home ? "home-shell" : ""}`}>
      <header className="topbar">
        <Link href="/" className="brand"><strong>오산 트윈</strong></Link>
        <nav className="desktop-nav" aria-label="주요 메뉴">
          <Link href="/" onClick={event => { if (home && location.hash.startsWith("#site-")) { event.preventDefault(); location.hash = ""; } }} aria-current={home ? "page" : undefined} className={home ? "active" : ""}>우리집</Link>
          {home && <HomeSearch />}
          <Link href="/sources" prefetch={false} aria-current={pathname === "/sources" ? "page" : undefined}>출처</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
