import { WelfareView } from "@/components/WelfareView";
import { loadNeighborhood } from "@/lib/local-data";
import { readDataJson } from "@/lib/data";

export default async function WelfarePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const [data, life] = await Promise.all([
    readDataJson<{
      source: string;
      scope_note: string;
      count: number;
      programs: Array<{
        id: string;
        title: string;
        summary: string;
        url: string;
        ministry: string;
        department: string;
        contact: string;
        scope_label: string;
      }>;
    }>("welfare.json"),
    loadNeighborhood(),
  ]);

  return (
    <WelfareView
      initialQuery={q ?? ""}
      source={data.source}
      programs={data.programs}
      localPrograms={life.programs.map((item) => ({
        id: item.id,
        title: item.title,
        summary: item.summary,
        url: item.url,
        source: item.source,
      }))}
    />
  );
}
