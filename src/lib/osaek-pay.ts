import snapshot from "./osaek-pay-data.json";

// Provincial local-currency registrations are independent of Onnuri.
// This snapshot does not establish a particular terminal's payment methods.
export const osaekPayCheckedOn = snapshot.checkedOn;
export const osaekPayDirectory = "https://www.osan.go.kr/money/front/member/search.do";
export const osaekPaySource = "https://www.data.go.kr/data/15058640/openapi.do";

export type OsaekMerchant = {
  name: string;
  address: string;
};

function identity(name: string, address: string) {
  if (!name || !address) return;
  const title = name.normalize("NFC").replace(/\s+/g, "").toUpperCase();
  // Local market labels omit the city. Reject other cities and parcel numbers.
  const road = address.normalize("NFC").trim().replace(/^(?:경기(?:도)?\s*)?오산시\s*/, "");
  const parts = /^([가-힣0-9A-Za-z·.]+(?:로|길))\s*(\d+(?:-\d+)?)(?=$|[\s,(])(.*)$/.exec(road);
  if (!title || !parts || /^\s*-/.test(parts[3])) return;
  const tail = parts[3].replace(/\s/g, "").toUpperCase();
  const detail = (pattern: RegExp) => [...new Set(tail.match(pattern))].sort().join("/");
  return {
    key: JSON.stringify([title, parts[1], parts[2]]),
    units: [detail(/(?:지하|B)?\d+층/g), detail(/[A-Z]?\d+(?:-\d+)?호(?!선)/g), detail(/\d+동/g)],
  };
}

// Both sides must agree on every floor, building and suite they specify.
// Two registrations under the same name at the same building are ambiguous.
export function indexOsaekMerchants(rows: readonly OsaekMerchant[]) {
  const byLocation = new Map<string, { row: OsaekMerchant; units: string[] } | null>();
  for (const row of rows) {
    const key = identity(row.name, row.address);
    if (!key) continue;
    byLocation.set(key.key, byLocation.has(key.key) ? null : { row, units: key.units });
  }
  return (name: string, address: string) => {
    const place = identity(name, address);
    if (!place) return;
    const match = byLocation.get(place.key);
    if (!match || place.units.some((unit, i) => unit && match.units[i] && unit !== match.units[i])) return;
    return match.row;
  };
}

export const findOsaekPay = indexOsaekMerchants(snapshot.merchants);

export function osaekPayUrl(merchant: OsaekMerchant) {
  return osaekPayDirectory + "?keyword=" + encodeURIComponent(merchant.name);
}
