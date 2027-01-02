// Offline Workers API shim. Only test files import this module.
import { timingSafeEqual } from "node:crypto";
if (!crypto.subtle.timingSafeEqual) crypto.subtle.timingSafeEqual = timingSafeEqual;

export const relayToken = "f".repeat(64);
export function authorized(url, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + relayToken);
  return new Request(url, {...init,headers});
}
