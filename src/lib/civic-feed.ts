export const reviewed = "2026-12-31";
export const terms = {
  "오산시장": ["2026-07-01", "2030-06-30"],
  "국회의원": ["2024-05-30", "2028-05-29"],
  "시의회": ["2026-07-01", "2030-06-30"],
} as const;
export type Entry = {
  role: string; title: string; date: string; source: string; url: string; summary: string;
  quote?: string; stage: string; meeting?: boolean; time?: string; also?: string; areas?: string[]; topics?: string[];
  relatedUrl?: string; relatedLabel?: string;
};
export type Feed = { refreshAt?:number; mpBlog?:Entry[]; partial?:boolean; mayorRefreshed?:boolean; items: Entry[]; refreshed: boolean; councilRefreshed: boolean; checkedAt: string };

export function duringTerm(role: string, date: string) {
  const term = terms[role as keyof typeof terms];
  return !!term && date >= term[0] && date <= term[1];
}

export function combine(updates: Entry[], today: string, reviewedItems: Entry[]) {
  const valid = (item: Entry) => item.date <= today && duringTerm(item.role, item.date) &&
    duringTerm(item.role, today) && !!item.title.trim();
  const byUrl = new Map<string, Entry>();
  for (const item of [...updates, ...reviewedItems]) if (valid(item)) byUrl.set(item.url, item);
  // One council session may also have a press release. Keep both originals
  // on the same card, including when filtering by the mayor's participation.
  for (const item of byUrl.values()) if (item.relatedUrl) byUrl.delete(item.relatedUrl);
  return [...byUrl.values()].sort((a,b) => b.date.localeCompare(a.date) ||
    (b.time ?? "").localeCompare(a.time ?? "") || a.title.localeCompare(b.title, "ko"));
}

export function filterActivities(items: Entry[], role: string, topic: string, area: string) {
  return items.filter(item => (role === "전체" || item.role === role || item.also === role) &&
    (!area || item.areas?.includes(area)) &&
    (!topic || item.topics?.includes(topic) || [item.title, item.summary, item.stage].join(" ").includes(topic)));
}
