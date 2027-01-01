import { cached } from "@/lib/live/cache";
import { seoulDay } from "@/lib/service-day";
import { dayMenus, mealSchools, neisMenus, plusDays, type MealSchool } from "@/lib/school-meals";

export const preferredRegion = "icn1";

function neis(school: MealSchool, today: string, key: string) {
  // One request covers all 14 selectable dates plus the next published menu.
  // Keep the production key out of responses and cache keys.
  return cached(`school-neis:${school.code}:${today}`, 30 * 60_000, async () => {
    const through = plusDays(today, 26);
    const url = new URL("https://open.neis.go.kr/hub/mealServiceDietInfo");
    url.search = new URLSearchParams({
      KEY: key, Type: "json", pSize: "100", ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code,
      MLSV_FROM_YMD: today.replaceAll("-", ""), MLSV_TO_YMD: through.replaceAll("-", ""),
    }).toString();
    const data = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
    }).then(response => {
      if (!response.ok) throw Error();
      return response.json();
    }).catch(() => { throw Error("NEIS meals unavailable"); });
    return neisMenus(data, school, today, through);
  });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.getAll("school").length !== 1 || params.getAll("date").length > 1 ||
      [...params.keys()].some(k => !["school", "date"].includes(k))) {
    return Response.json({ error: "학교와 날짜만 선택할 수 있어요." }, { status: 400 });
  }
  const school = mealSchools.find(item => item.code === params.get("school"));
  const today = seoulDay(new Date()).date;
  const date = params.get("date") ?? today;
  if (!school || !/^\d{4}-\d\d-\d\d$/.test(date) || date < today || date > plusDays(today, 13) ||
      !Number.isFinite(Date.parse(date)) || plusDays(date, 0) !== date) {
    return Response.json({ error: "학교나 날짜를 다시 선택해 주세요." }, { status: 400 });
  }

  // NEIS explicitly limits keyless requests to samples. Never use them in
  // production. The school website is a user-facing link only.
  const key = process.env.NEIS_API_KEY?.trim();
  const midnight = Date.parse(plusDays(today, 1) + "T00:00:00+09:00");
  const seconds = Math.max(0, Math.min(600, Math.floor((midnight - Date.now()) / 1000)));
  const headers = { "Cache-Control": `public, max-age=0, s-maxage=${seconds}, must-revalidate` };
  if (!key || /^sample(?:[\s_-]*key)?$/i.test(key)) {
    return Response.json({ source: "school-link", date }, { headers });
  }
  try {
    const rows = await neis(school, today, key);
    return Response.json(dayMenus(rows, date, plusDays(date, 13)), { headers });
  } catch {
    return Response.json({ error: "학교 식단을 불러오지 못했어요." }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
