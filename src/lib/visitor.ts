import { NextResponse } from "next/server";

const COOKIE = "osan_visitor";
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Visitor = {
  sub: string;
  fresh: boolean;
};

function readCookie(request: Request) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return rest.join("=");
  }
  return "";
}

/** Local visitor id for reports and posts. No Grok Build identity gate. */
export function requireIdentity(request: Request): Visitor {
  const existing = readCookie(request);
  if (ID_RE.test(existing)) return { sub: existing, fresh: false };
  return { sub: crypto.randomUUID(), fresh: true };
}

export function withVisitorCookie(response: NextResponse, visitor: Visitor) {
  if (visitor.fresh) {
    response.cookies.set(COOKIE, visitor.sub, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24,
    });
  }
  return response;
}
