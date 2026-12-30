import { communityEnabled } from "@/lib/community-mode";
import { NextResponse } from "next/server";
import { requireIdentity, withVisitorCookie } from "@/lib/visitor";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

const KINDS = new Set(["closed", "construction", "open", "other"]);
const TTL_MS = 6 * 60 * 60 * 1000;

type ReportRow = {
  id: string;
  kind: string;
  target_type: string;
  target_id: string | null;
  lat: number | null;
  lon: number | null;
  note: string | null;
  created_at: string;
  expires_at: string;
  yes_count: number;
  no_count: number;
};

export async function GET(request: Request) {
  if (!communityEnabled) return NextResponse.json({ reports: [] });
  const identity = requireIdentity(request);
  const rows = await sql<ReportRow>(
    `select id, kind, target_type, target_id, lat, lon, note, created_at, expires_at, yes_count, no_count
     from reports
     where hidden = false and expires_at > now()
     order by created_at desc
     limit 80`,
  );
  return withVisitorCookie(
    NextResponse.json({ reports: rows }, { headers: { "Cache-Control": "private, no-store" } }),
    identity,
  );
}

export async function POST(request: Request) {
  if (!communityEnabled) return NextResponse.json({ error: "현재 등록할 수 없습니다." }, { status: 503 });
  const identity = requireIdentity(request);
  const body = await request.json() as {
    kind?: string;
    target_type?: string;
    target_id?: string;
    lat?: number;
    lon?: number;
    note?: string;
    vote?: "yes" | "no";
    report_id?: string;
    flag?: boolean;
  };

  if (body.flag && body.report_id) {
    await sql(
      `insert into report_flags (report_id, reporter) values ($1, $2) on conflict do nothing`,
      [body.report_id, identity.sub],
    );
    const flags = await sql<{ n: string }>(`select count(*)::text as n from report_flags where report_id = $1`, [body.report_id]);
    if (Number(flags[0]?.n ?? 0) >= 3) {
      await sql(`update reports set hidden = true where id = $1`, [body.report_id]);
    }
    return withVisitorCookie(NextResponse.json({ ok: true }), identity);
  }

  if (body.vote && body.report_id) {
    const existing = await sql<{ vote: string }>(
      `select vote from report_votes where report_id = $1 and voter = $2`,
      [body.report_id, identity.sub],
    );
    if (!existing.length) {
      await sql(`insert into report_votes (report_id, voter, vote) values ($1, $2, $3)`, [body.report_id, identity.sub, body.vote]);
      await sql(
        body.vote === "yes"
          ? `update reports set yes_count = yes_count + 1 where id = $1`
          : `update reports set no_count = no_count + 1 where id = $1`,
        [body.report_id],
      );
    }
    const row = await sql<ReportRow>(
      `select id, kind, target_type, target_id, lat, lon, note, created_at, expires_at, yes_count, no_count from reports where id = $1`,
      [body.report_id],
    );
    return withVisitorCookie(NextResponse.json({ report: row[0] ?? null }), identity);
  }

  const kind = body.kind ?? "";
  if (!KINDS.has(kind)) return withVisitorCookie(NextResponse.json({ error: "종류가 없습니다." }, { status: 400 }), identity);
  const recent = await sql<{ n: string }>(
    `select count(*)::text as n from reports where reporter = $1 and created_at > now() - interval '1 hour'`,
    [identity.sub],
  );
  if (Number(recent[0]?.n ?? 0) >= 5) {
    return withVisitorCookie(NextResponse.json({ error: "잠시 후 다시 올려 주세요." }, { status: 429 }), identity);
  }

  const id = crypto.randomUUID();
  const expires = new Date(Date.now() + TTL_MS).toISOString();
  await sql(
    `insert into reports (id, kind, target_type, target_id, lat, lon, note, reporter, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      kind,
      body.target_type ?? "place",
      body.target_id ?? null,
      Number.isFinite(body.lat) ? body.lat : null,
      Number.isFinite(body.lon) ? body.lon : null,
      (body.note ?? "").slice(0, 80) || null,
      identity.sub,
      expires,
    ],
  );
  return withVisitorCookie(NextResponse.json({ id, expires_at: expires }), identity);
}
