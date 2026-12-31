import { getCameras } from "@/lib/live/cameras";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  return Response.json(await getCameras(id, host), {
    headers: { "Cache-Control": id === null ? "public, max-age=60" : "private, no-store" },
  });
}
