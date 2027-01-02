"use client";

import { useEffect, useState } from "react";
import { findOsaekPay, osaekPayUrl, type OsaekMerchant } from "@/lib/osaek-pay";
import { listed, type BadgeFeed } from "@/lib/osaek-badges";
import { pollJson } from "@/lib/live/client-cache";
import styles from "./osaek-pay.module.css";

export function MerchantBadge({ merchant, feed }: { merchant: OsaekMerchant; feed: BadgeFeed | null }) {
  if (!feed || !listed(merchant,feed)) return null;
  const title = feed.stale ? "오색전 가맹 이력" : "오색전 가맹점";
  const source = feed.stale ? "경기도 이전 목록" : "경기도 목록";
  return (
    <a className={styles.payment} href={osaekPayUrl(merchant)} target="_blank" rel="noopener noreferrer"
      aria-label={merchant.name + " " + title + ", " + source + " " + feed.asOf + " 조회. 오산시에서 검색 (새 창)"}>
      <span className={styles.card} aria-hidden="true" />
      <span className={styles.label}>
        <strong>{title}</strong>
        <time dateTime={feed.asOf}>{source} · {feed.asOf.replaceAll("-", ".")} 조회</time>
      </span>
      <span className={styles.verify}>시청에서 검색 <span aria-hidden="true">↗</span></span>
    </a>
  );
}

function Matched({ merchant }: { merchant: OsaekMerchant }) {
  const [feed,setFeed] = useState<BadgeFeed|null>(null);
  useEffect(()=>pollJson<BadgeFeed>("/api/osaek-pay?view=badges",6*3600_000,setFeed,
    300_000,data=>data.stale,undefined,12_000,()=>setFeed(null)),[]);
  return <MerchantBadge merchant={merchant} feed={feed}/>;
}

export function OsaekPay({ name, address }: { name: string; address: string }) {
  const merchant = findOsaekPay(name, address);
  return merchant ? <Matched merchant={merchant}/> : null;
}

export default OsaekPay;
