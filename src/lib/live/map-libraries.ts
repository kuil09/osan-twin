import { readDataJson, type EventsFile } from "../data";
import { cached } from "./cache";

export function mapLibraries() {
  return cached("civic:map:libraries",86_400_000,async()=>
      (await readDataJson<EventsFile>("events.json")).verified_services?.libraries ?? []);
}
