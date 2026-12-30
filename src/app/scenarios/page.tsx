import { ScenarioView } from "@/components/ScenarioView";
import { readDataJson } from "@/lib/data";

export default async function ScenariosPage() {
  const [segyo, flood, traffic, city] = await Promise.all([
    readDataJson<Record<string, unknown>>("scenario_segyo3.json"),
    readDataJson<Record<string, unknown>>("scenario_flood.json"),
    readDataJson<Record<string, unknown>>("scenario_traffic.json"),
    readDataJson<{ highway_traffic_2025: Record<string, unknown> }>("city_stats.json"),
  ]);
  return <ScenarioView segyo={segyo} flood={flood} traffic={traffic} highway={city.highway_traffic_2025} />;
}
