import { haversineM } from "@/lib/format";
import archive from "@/lib/live/osaek-reviewed.json";
import { directoryEntry, makeStoreList, reviewDirectory } from "@/lib/live/osaek-directory";
import { activeMerchant, readRegister } from "@/lib/live/osaek-register";
import { providerJson, providerKey } from "@/lib/live/provider-request";
import { directoryRead } from "@/lib/live/public-directory";

export function payDirectory(day: string) {
  // The reviewed KST-day list satisfies the daily check even without a key.
  if (archive.asOf === day) return "reviewed" as const;
  const key = providerKey(process.env.GG_OPENAPI_KEY);
  if (!key) return;
  return directoryRead("pay", day, async () => {
    const { count, active } = await readRegister(key, {
      request: { json: (url, init) => providerJson("gg", "RegionMnyFacltStus", url, init) },
      project: row => directoryEntry(row, activeMerchant),
      signal: AbortSignal.timeout(42_000),
    });
    // Only a successful origin scan needs the building and district tables.
    const [{ default: apartments }, { default: addresses }, { homeDistrict }] = await Promise.all([
      import("../../../data/apt_profiles.json"), import("@/lib/home-addresses.json"), import("@/lib/home-candidate"),
    ]);
    return reviewDirectory({
      asOf: day, registrations: count,
      items: makeStoreList(active, addresses.rows, homeDistrict, haversineM),
    }, apartments.complexes, homeDistrict);
  });
}
