import { cached, cachedAt } from "@/lib/live/cache";
import { neisSchedule, schedulePageSize, type SchoolCalendarResult } from "@/lib/school-calendar";
import { mealSchools, plusDays } from "@/lib/school-meals";
import { seoulDay } from "@/lib/service-day";

export const preferredRegion = "icn1";

const noStore = { "Cache-Control": "no-store" };
const serverTtl = 2 * 60 * 60_000;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const school = mealSchools.find(item => item.code === params.get("school"));
  if (!school || params.size !== 1) {
    return Response.json({ error: "학교를 다시 선택해 주세요." }, { status: 400, headers: noStore });
  }

  const from = seoulDay(new Date()).date;
  const to = plusDays(from, 60);
  const key = process.env.NEIS_API_KEY?.trim();
  if (!key || /^sample(?:[\s_-]*key)?$/i.test(key)) {
    return Response.json({ source: "school-link", from, to, items: null } satisfies SchoolCalendarResult, { headers: noStore });
  }

  const cacheKey = `school-calendar:${school.code}:${from}`;
  try {
    const items = await cached(cacheKey, serverTtl, async () => {
      const url = new URL("https://open.neis.go.kr/hub/SchoolSchedule");
      url.search = new URLSearchParams({
        KEY: key, Type: "json", pIndex: "1", pSize: String(schedulePageSize),
        ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code,
        AA_FROM_YMD: from.replaceAll("-", ""), AA_TO_YMD: to.replaceAll("-", ""),
      }).toString();
      // Upstream errors can contain the complete URL. Keep them out of
      // both the response and the shared cache's short failure cooldown.
      try {
        const response = await fetch(url, {
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) throw Error();
        return neisSchedule(await response.json(), school, from, to);
      } catch {
        throw Error("School calendar unavailable");
      }
    });
    const midnight = Date.parse(plusDays(from, 1) + "T00:00:00+09:00");
    const expiry = Math.min(midnight, (cachedAt(cacheKey) ?? Date.now()) + serverTtl);
    const seconds = Math.max(0, Math.min(1800, Math.floor((expiry - Date.now()) / 1000)));
    return Response.json({ source: "neis", from, to, items } satisfies SchoolCalendarResult, {
      headers: { "Cache-Control": `public, max-age=0, s-maxage=${seconds}, must-revalidate` },
    });
  } catch {
    return Response.json({ error: "학사일정을 불러오지 못했어요." }, { status: 503, headers: noStore });
  }
}
