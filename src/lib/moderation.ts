import { timingSafeEqual } from "node:crypto";
import { communityEnabled, localReview } from "@/lib/community-mode";

// Only a local development DB supports browser-based review. Networked
// installations accept a server-side bearer token, never a visitor cookie.
export function canModerate(request: Request) {
  if (localReview) return true;
  if (!communityEnabled) return false;
  const secret=process.env.OSAN_REVIEW_TOKEN?.trim() || "";
  const supplied=request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];
  if (!supplied || !/^[A-Za-z0-9_-]{43,128}$/.test(secret)) return false;
  return supplied.length===secret.length && timingSafeEqual(Buffer.from(supplied),Buffer.from(secret));
}
