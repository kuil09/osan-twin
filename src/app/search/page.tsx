import { SearchView } from "@/components/SearchView";
import { loadSearchData } from "@/lib/search-data";

export const dynamic = "force-dynamic";

export default async function SearchPage() {
  return <main><SearchView {...await loadSearchData()} /></main>;
}
