import { notFound } from "next/navigation";
import { selectedPublicPlace, sharedMetadata, type SharedQuery } from "@/lib/shared-page";
import { MapPage } from "@/components/MapPage";

// Only a public place link needs resolution and distinct social metadata.
export const dynamic = "force-dynamic";
async function place(props:SharedQuery) {
  const item = await selectedPublicPlace(props);
  if (!item) notFound();
  return item;
}

export async function generateMetadata(props:SharedQuery) {
  return sharedMetadata(await place(props));
}

export default async function SharedMap(props:SharedQuery) {
  return <MapPage shared={await place(props)} />;
}
