import { retryHeaders } from "@/lib/live/provider-request";
import { loadSchoolClasses } from "@/lib/live/school-classes";
import { schoolWeek, timetableService } from "@/lib/school-classes";
import { mealSchools, plusDays } from "@/lib/school-meals";
import { seoulDay } from "@/lib/service-day";

export const preferredRegion = "icn1";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const school = mealSchools.find(s => s.code === params.get("school"));
  const week = params.get("week");
  if (!school || (week !== "0" && week !== "1") || params.size !== 2) {
    return Response.json({ error: "학교와 이번 주 또는 다음 주를 선택해 주세요." },
      { status: 400, headers: noStore });
  }

  const today = seoulDay(new Date()).date;
  try {
    const result = await loadSchoolClasses(school, schoolWeek(today, week === "1" ? 1 : 0));
    const complete = result.classes && result.timetables && (timetableService(school) !== "hisTimetable" || result.majors);
    const midnight = Date.parse(plusDays(today, 1) + "T00:00:00+09:00");
    const ttl = Math.max(0, Math.min(300, Math.floor((midnight - Date.now()) / 1000)));
    const headers = complete ? { "Cache-Control": `public, max-age=0, s-maxage=${ttl}, must-revalidate` } : noStore;
    return Response.json(result, { headers });
  } catch {
    return Response.json({ error: "학교 시간표와 학급 정보를 불러오지 못했어요." },
      { status: 503, headers: retryHeaders("neis", timetableService(school), "classInfo", "schoolMajorinfo") });
  }
}
