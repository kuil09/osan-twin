import { canModerate } from "@/lib/moderation";
import { communityEnabled } from "@/lib/community-mode";
import { NextResponse } from "next/server";
import { requireIdentity, withVisitorCookie } from "@/lib/visitor";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("review") === "1" && !canModerate(request)) {
    return NextResponse.json({ error: "관리자 인증이 필요합니다." }, { status: 403 });
  }
  if (!communityEnabled) return NextResponse.json({ posts: [] });
  const identity = requireIdentity(request);
  const url = new URL(request.url);
  const placeId = url.searchParams.get("placeId") ?? "";
  const review = url.searchParams.get("review") === "1";
  const rows = await sql<{ id: string; place_id: string; place_name: string | null; body: string; status: string; created_at: string }>(
    review
      ? `select id, place_id, place_name, body, status, created_at from owner_posts
         where status = 'pending'
         order by created_at desc limit 40`
      : `select id, place_id, place_name, body, status, created_at from owner_posts
         where status = 'published' and ($1 = '' or place_id = $1)
         order by created_at desc limit 40`,
    review ? [] : [placeId],
  );
  return withVisitorCookie(
    NextResponse.json({ posts: rows, review }, { headers: { "Cache-Control": "private, no-store" } }),
    identity,
  );
}

export async function POST(request: Request) {
  if (!communityEnabled) return NextResponse.json({ error: "현재 등록할 수 없습니다." }, { status: 503 });
  const identity = requireIdentity(request);
  const body = await request.json() as { place_id?: string; place_name?: string; body?: string };
  const text = (body.body ?? "").trim().slice(0, 200);
  if (!body.place_id || !text) {
    return withVisitorCookie(NextResponse.json({ error: "내용이 없습니다." }, { status: 400 }), identity);
  }
  const recent = await sql<{ n: string }>(
    `select count(*)::text as n from owner_posts where author = $1 and created_at > now() - interval '1 hour'`,
    [identity.sub],
  );
  if (Number(recent[0]?.n ?? 0) >= 3) {
    return withVisitorCookie(NextResponse.json({ error: "잠시 후 다시 올려 주세요." }, { status: 429 }), identity);
  }
  const id = crypto.randomUUID();
  await sql(
    `insert into owner_posts (id, place_id, place_name, body, author, status) values ($1, $2, $3, $4, $5, 'pending')`,
    [id, body.place_id, body.place_name ?? null, text, identity.sub],
  );
  return withVisitorCookie(NextResponse.json({ id, status: "pending" }), identity);
}

export async function PATCH(request: Request) {
  if (!canModerate(request)) return NextResponse.json({ error: "관리자 인증이 필요합니다." }, { status: 403 });
  const identity = requireIdentity(request);
  const body = await request.json() as { id?: string; status?: string };
  if (!body.id || (body.status !== "published" && body.status !== "rejected")) {
    return withVisitorCookie(NextResponse.json({ error: "공개 여부가 없습니다." }, { status: 400 }), identity);
  }
  const updated = await sql<{ id: string }>(
    `update owner_posts set status = $2 where id = $1 and status = 'pending' returning id`,
    [body.id, body.status],
  );
  if (!updated.length) {
    return withVisitorCookie(NextResponse.json({ error: "검토할 소식이 없습니다." }, { status: 404 }), identity);
  }
  return withVisitorCookie(NextResponse.json({ id: body.id, status: body.status }), identity);
}
