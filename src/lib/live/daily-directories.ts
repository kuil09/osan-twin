import { seoulDay } from "@/lib/service-day";

type Status = "ok" | "partial" | "error" | "reviewed" | "missing" | "waiting";
type Result = { items: unknown[]; partial?: boolean } | "reviewed" | undefined | null;

async function check(read: () => Promise<Result>): Promise<Status> {
  try {
    const value = await read();
    if (value === "reviewed") return "reviewed";
    if (value === undefined) return "missing";
    if (value === null) return "waiting";
    return value.partial ? "partial" : "ok";
  } catch {
    return "error";
  }
}

// Join the public loaders directly. A scheduled check waits for publication
// instead of returning a reviewed HTTP fallback or issuing a second scan.
export async function refreshDirectories(now: number): Promise<Record<"academies" | "jobs" | "pay", Status>> {
  const day = seoulDay(new Date(now)).date;
  const [academies, jobs, pay] = await Promise.all([
    check(async () => (await import("./academy-feed")).academyDirectory(day)),
    check(async () => (await import("./jobaba")).jobabaDirectory(now)),
    check(async () => (await import("./osaek-feed")).payDirectory(day)),
  ]);
  return { academies, jobs, pay };
}
