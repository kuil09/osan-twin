import { ACADEMY_REVIEW_DAYS, type Academy } from "@/lib/academies";
import { PAY_REVIEW_DAYS, type RegisteredStore } from "@/lib/live/osaek-directory";
import { payKey } from "@/lib/osaek-search";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { shareCode, type SharedPlace } from "@/lib/share";

export function rentalId(place: { kind: string; name: string }) {
  return place.kind + "/" + place.name;
}

// Shared cards stop at the public building number. Never publish an apartment
// unit, a proprietor's name from a contact field or a full residential address.
export function sharedStreet(address: string) {
  const match = /^(?:(?:경기도?\s+)?오산시\s+)?([가-힣a-zA-Z0-9·ㆍ.\-]+[로길])\s+(\d+(?:-\d+)?)(?=$|[\s,(])/.exec(address);
  return match ? "경기도 오산시 " + match[1] + " " + match[2] : "";
}

type RecordRow = RegisteredStore | Academy;
type Archive = { asOf: string; items: readonly RecordRow[] };
type Kind = "pay" | "academy";
type Index = Map<string, RecordRow | undefined>;
const indexes = new WeakMap<Archive, Index>();
const alias = (row: RecordRow) => "id" in row ? row.id : payKey(row);

function index(kind: Kind, archive: Archive) {
  let entries = indexes.get(archive);
  if (!entries) {
    entries = new Map();
    for (const row of archive.items) {
      if (("id" in row) !== (kind === "academy")) throw Error("Unexpected directory");
      const code = shareCode(kind, alias(row));
      const address = sharedStreet(row.address);
      // A pay identifier contains its address. Refuse unsanitized source rows
      // even though the visible card would already have clipped the unit.
      const safe = address && (kind !== "pay" || address === "경기도 오산시 " + row.address);
      entries.set(code, entries.has(code) || !safe ? undefined : row);
    }
    indexes.set(archive, entries);
  }
  return entries;
}

function validThrough(kind: Kind, archive: Archive, today: string) {
  const start = Date.parse(archive.asOf);
  const end = start + (kind === "pay" ? PAY_REVIEW_DAYS : ACADEMY_REVIEW_DAYS) * DAY_MS;
  const day = Date.parse(today);
  if (day >= start && day <= end) return new Date(end).toISOString().slice(0, 10);
}

// Attach one expiry to the whole public feed and flag only exceptions. Do not
// modify rows in the shared live-feed cache or load a second list in the browser.
export function sharingFeed<T extends RecordRow>(kind: Kind, archive: Archive, items: T[], day: string) {
  const shareThrough = validThrough(kind, archive, day);
  if (!shareThrough) return { items };
  const entries = index(kind, archive);
  let output = items;
  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    const match = entries.get(shareCode(kind, alias(row)));
    if (match && alias(match) === alias(row) && match.name === row.name && match.address === row.address) continue;
    if (output === items) output = items.slice();
    output[i] = { ...row, shareable: false };
  }
  return { items: output, shareThrough };
}

export function canShareRow(through: string | undefined, row: RecordRow) {
  return !!through && seoulDay(new Date()).date <= through && !("shareable" in row && row.shareable === false);
}

export function archivedPlace(kind: Kind, archive: Archive, code: string): SharedPlace | undefined {
  if (!validThrough(kind, archive, seoulDay(new Date()).date)) return;
  const row = index(kind, archive).get(code);
  if (!row) return;
  const description = "id" in row ? row.kind + " · " + row.category : "오색전 가맹점";
  return { kind, id: alias(row), name: row.name, address: sharedStreet(row.address),
    description: description + " · " + archive.asOf + " 기준" };
}
