import { appTitle, appDescription, socialMeta } from "@/lib/shared-page";
import { publicOrigin } from "@/lib/share";
import { MapPage } from "@/components/MapPage";

// The default map is identical for every viewer. Live observations and
// private home settings are loaded in the browser after hydration.
export const metadata = socialMeta(appTitle, appDescription, publicOrigin + "/");

export default function HomePage() {
  return <MapPage />;
}
