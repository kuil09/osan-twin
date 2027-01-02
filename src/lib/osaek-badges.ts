import snapshot from "./osaek-pay-data.json";
import { shareCode } from "./share";
import { findOsaekPay, type OsaekMerchant } from "./osaek-pay";
import type { RegisteredStore } from "./live/osaek-directory";

export type BadgeFeed = {asOf:string; stale:boolean; validUntil:number; revision:string; flags:string};

// A fixed public projection, never a query for a particular place. An old
// client must not interpret a different build's bit positions.
const revision = shareCode("places", JSON.stringify(snapshot.merchants));
const positions = new Map(snapshot.merchants.map((row,i)=>[row,i]));

export function badgeFlags(items:readonly RegisteredStore[]) {
  const seen = new Set<number>();
  const flags = new Array(positions.size).fill("0");
  for (const row of items) {
    const match = findOsaekPay(row.name, row.address);
    const pos = match && positions.get(match);
    if (pos===undefined) continue;
    flags[pos] = seen.has(pos) || row.multiple ? "0" : "1";
    seen.add(pos);
  }
  return {revision, flags:flags.join("")};
}

export function listed(merchant:OsaekMerchant, feed:BadgeFeed|null, now=Date.now()) {
  const pos = positions.get(merchant);
  return !!feed && feed.revision===revision && pos!==undefined &&
    Number.isSafeInteger(feed.validUntil) && feed.validUntil>now &&
    typeof feed.flags==="string" && feed.flags.length===positions.size &&
    feed.flags[pos]==="1" && /^\d{4}-\d{2}-\d{2}$/.test(feed.asOf);
}
