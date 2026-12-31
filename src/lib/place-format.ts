export type Price = { service: string; price: string };
export type PlaceProfile = {
  category: string;
  designation?: string;
  asOf?: string;
  prices: Price[];
  description: string[];
  priceUnit?: string;
};

export function roadAddress(value = "") {
  return value.trim().replace(/^경기(?:도)?\s*오산시\s*/, "경기도 오산시 ")
    .replace(/(로|길)(\d+(?:-\d+)?)(?=\s|,|\(|$)/g, "$1 $2")
    .replace(/, *(?=\S)/g, ", ").replace(/([0-9층호])\(/g,"$1 (").replace(/\s+/g," ").trim();
}

export function distanceText(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "";
  return value < 1000 ? Math.round(value)+"m" : (value / 1000).toFixed(1)+"km";
}

export function paragraphs(input?: string | null) {
  return (input ?? "").split(/(?:\r?\n)+|(?<=[.!?])\s+(?=[가-힣A-Z0-9"'“‘(「])/)
    .map(s => s.trim()).filter(Boolean);
}

export function priceRows(raw: string) {
  // "원, " separates offers. A comma inside 14,000원 or an interval is part of the amount.
  const pieces = raw.replace(/^1게임 요금은\s*/, "").replace(/입니다\.?$/, "").split(/(?<=원),\s*|\s+·\s+/);
  const result: Price[] = [];
  for (const piece of pieces) {
    const m = piece.trim().match(/^(.+?)\s+(\d[\d,]*(?:\s*[~–-]\s*\d[\d,]*)?원)$/);
    if (!m) return []; // Keep an unrecognised offer as prose, never discard its qualifiers.
    result.push({service:m[1], price:m[2]});
  }
  return result;
}

export function placeProfile(item: {
  category?: string | null; official_designations?: string[] | null;
  specialty?: string | null; context_note?: string | null; visit_note?: string | null;
}): PlaceProfile {
  const category = item.category ?? "";
  const note = item.context_note ?? "";
  const specialty = item.specialty ?? "";
  const designation = item.official_designations?.find(t => t.includes("착한가격업소"));
  const date = designation && note.match(/(\d{4})년\s*(\d+)월\s*(\d+)일\s*기준/);
  const prices = designation ? priceRows(specialty) : [];
  const description = [
    ...paragraphs(item.visit_note),
    ...(!prices.length ? paragraphs(specialty) : []),
    ...(designation ? [] : paragraphs(note)),
    ...(item.official_designations ?? []).filter(d => d!==designation),
  ];
  return {
    category, designation, prices, description: [...new Set(description)],
    priceUnit:/^1게임 요금은/.test(specialty) ? "1게임" : undefined,
    asOf:date ? [date[1],date[2].padStart(2,"0"),date[3].padStart(2,"0")].join("-") : undefined,
  };
}
