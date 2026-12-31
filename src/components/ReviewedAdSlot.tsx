"use client";

import { useEffect, useRef } from "react";
import { useMarketingConsent } from "./PrivacyChoices";

// Pass a reviewed, code-owned publication record, never search params, remote
// config or localStorage. No publication is approved in the map application.
export type AdReview = {
  origin: string;
  publisher: string;
  slot: string;
  cmpId: number;
  expires: string;
  release: string;
  commercialHosting: "vercel-pro" | "vercel-enterprise" | "licensed-host";
  weather: "commercial-only" | "absent";
  freeWeatherBlocked: boolean;
  isolatedPublicSite: boolean;
  verifiedPublisherAndSlot: boolean;
  adsTxtVerified: boolean;
  legalApproved: boolean;
};

type AdProps = {
  review?: AdReview;
  /** Supplied by the publisher's certified CMP integration, including withdrawal. */
  cmp?: { id: number; adsPermitted: boolean };
};

function approved({ review: r, cmp }: AdProps) {
  if (!r || !cmp || cmp.adsPermitted !== true || !Number.isSafeInteger(cmp.id) || cmp.id <= 0 || cmp.id !== r.cmpId) return false;
  return r.legalApproved === true && r.isolatedPublicSite === true &&
    r.freeWeatherBlocked === true && r.verifiedPublisherAndSlot === true && r.adsTxtVerified === true &&
    ["vercel-pro", "vercel-enterprise", "licensed-host"].includes(r.commercialHosting) &&
    ["commercial-only", "absent"].includes(r.weather) &&
    /^ca-pub-(?!0{16})\d{16}$/.test(r.publisher) && /^(?!0{10})\d{10}$/.test(r.slot) &&
    /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(r.origin) && !r.origin.endsWith(".vercel.app") &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.expires) && Date.parse(r.expires) > Date.now() &&
    /^[a-z0-9-]{8,64}$/.test(r.release) &&
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PUBLIC_OSAN_AD_RELEASE === r.release &&
    process.env.NEXT_PUBLIC_OSAN_AD_HOSTING === r.commercialHosting &&
    process.env.NEXT_PUBLIC_OSAN_AD_WEATHER === r.weather;
}

function isPublicPage(origin: string) {
  return window.top === window && location.origin === origin && location.pathname === "/sources" &&
    !location.search && !location.hash && !document.referrer;
}

/** One manual display unit, on a standalone public document with no SPA router. */
export function ReviewedAdSlot({ review, cmp }: AdProps) {
  const marketing = useMarketingConsent();
  const permitted = marketing && approved({ review, cmp });
  const node = useRef<HTMLModElement>(null);
  const publisher = review?.publisher;
  const origin = review?.origin;
  const expires = review?.expires;
  const slot = review?.slot;

  useEffect(() => {
    if (!permitted || !publisher || !origin || !expires || !slot || !isPublicPage(origin)) return;
    let script: HTMLScriptElement | undefined;
    const valid = () => isPublicPage(origin) && Date.parse(expires) > Date.now();
    const start = window.setTimeout(() => {
      if (!node.current || !valid()) return;
      script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.referrerPolicy = "no-referrer";
      script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + publisher;
      script.onload = () => {
        if (!node.current || !valid()) return;
        const host = window as Window & { adsbygoogle?: object[] };
        (host.adsbygoogle ??= []).push({});
      };
      document.head.appendChild(script);
    }, 0);
    const check = () => { if (!valid()) window.location.reload(); };
    const timer = window.setInterval(check, 60_000);
    window.addEventListener("pageshow", check);
    window.addEventListener("hashchange", check);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("hashchange", check);
      if (script) {
        // Removing a script doesn't unload its code. A fresh document is
        // necessary after either local or CMP consent is revoked.
        script.onload = null;
        script.remove();
        window.location.reload();
      }
    };
  }, [permitted, publisher, origin, expires, slot]);

  if (!permitted || !origin || typeof window === "undefined" || !isPublicPage(origin)) return null;
  return (
    <aside aria-label="광고">
      <small>광고</small>
      <ins ref={node} className="adsbygoogle" style={{ display: "block" }}
        data-ad-client={publisher} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" />
    </aside>
  );
}
