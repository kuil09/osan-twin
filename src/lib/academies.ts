export type Academy = {
  id: string;
  name: string;
  lat?: number;
  lon?: number;
  site?: "complex" | "building";
  kind: "학원" | "교습소";
  category: string;
  course?: string;
  address: string;
  dong?: string;
  phone?: string;
  fees?: { name: string; won: number }[];
  loaded?: string;
  paused?: boolean;
};

export type AcademyFeed = { asOf: string; items: Academy[]; stale: boolean };
