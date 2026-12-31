import { getCameras } from "@/lib/live/cameras";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  return Response.json(await getCameras(id), {
    headers: { "Cache-Control": id === null ? "public, max-age=60" : "private, no-store" },
  });
}
