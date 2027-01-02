import { academyRecord } from "@/lib/academy-records";
import { readAcademies } from "@/lib/live/academy-directory";
import { providerJson, providerKey } from "@/lib/live/provider-request";
import { directoryRead } from "@/lib/live/public-directory";

// A scheduled refresh and an interactive request use the same lease, checks
// and public projection. Presentation (directions, sharing) stays in the API.
export function academyDirectory(day: string) {
  const key = providerKey(process.env.NEIS_API_KEY);
  if (!key) return;
  return directoryRead("academies", day, async () => {
    const live = await readAcademies(key, day, academyRecord, false, {
      json: (url, init) => providerJson("neis", "acaInsTiInfo", url, init),
    });
    const { default: archive } = await import("@/lib/live/academy-directory.json");
    if (live.items.length < archive.items.length * .8) throw Error("학원 명부 대조 필요");
    return { items: live.items, at: Date.now() };
  });
}
