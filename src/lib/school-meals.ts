// 경기도교육청(J10) 나이스 학교기본정보와 각 학교 주간식단 대조, 2027-01-01.
// 학교명, 표준학교코드, 화성오산교육지원청 홈페이지 식별자, 주간식단 메뉴 ID.
const schools: readonly [name: string, code: string, site: string, menu: string][] = [
  ["가수초등학교", "7679076", "gasu-e", "2388"],
  ["금암초등학교", "7679099", "geumam-e", "3706"],
  ["대호초등학교", "7679078", "dho-e", "4953"],
  ["문시초등학교", "7679280", "munsi-e", "6171"],
  ["성산초등학교", "7679080", "sungsan-e", "8840"],
  ["세마초등학교", "7679434", "sema-e", "17976"],
  ["수청초등학교", "7679082", "sucheong-e", "1718"],
  ["오산초등학교", "7679087", "osan-e", "5392"],
  ["오산대원초등학교", "7679084", "osdaewon1-e", "4086"],
  ["오산원일초등학교", "7679086", "osanwonil-e", "4609"],
  ["운암초등학교", "7679089", "unam-e", "6393"],
  ["원동초등학교", "7679091", "won-dong-e", "6931"],
  ["화성초등학교", "7679092", "hwaseong-e", "13683"],
  ["광성초등학교", "7679077", "kseong-e", "3382"],
  ["다온초등학교", "7679398", "daon-e", "4701"],
  ["매홀초등학교", "7679079", "maehol-e", "5860"],
  ["삼미초등학교", "7679430", "sammi-e", "7492"],
  ["성호초등학교", "7679081", "sungho-e", "17318"],
  ["세미초등학교", "7679321", "semi-e", "9064"],
  ["양산초등학교", "7679281", "yangs-e", "3040"],
  ["세담초등학교", "7679508", "sedam-e", "19786"],
  ["오산고현초등학교", "7679083", "osgh-e", "3964"],
  ["오산원당초등학교", "7679085", "o-dang-e", "4507"],
  ["운산초등학교", "7679088", "woonsan-e", "6085"],
  ["운천초등학교", "7679090", "uncheon-e", "6713"],
  ["필봉초등학교", "7679282", "philbong-e", "10367"],
  ["대호중학교", "7679104", "daeho-m", "10868"],
  ["문시중학교", "7679284", "munsi-m", "11596"],
  ["세마중학교", "7679285", "sema-m", "12697"],
  ["오산원일중학교", "7679117", "osw-m", "17822"],
  ["운천중학교", "7679120", "uncheon-m", "13964"],
  ["매홀중학교", "7679107", "maehol-m", "11521"],
  ["성호중학교", "7679114", "seongho-m", "12534"],
  ["오산중학교", "7679132", "osan-m", "15485"],
  ["운암중학교", "7679119", "woonam-m", "13903"],
  ["매홀고등학교", "7531139", "maehol-h", "16246"],
  ["세교고등학교", "7531046", "segyo-h", "11080"],
  ["오산고등학교", "7530198", "osan-h", "4810"],
  ["운암고등학교", "7530822", "unam-h", "9287"],
  ["성호고등학교", "7530086", "sungho-h", "12347"],
  ["세마고등학교", "7530936", "sema-h", "10825"],
  ["오산정보고등학교", "7530784", "osani-h", "9699"],
  ["운천고등학교", "7530572", "uncheon-h", "8525"],
  ["성심학교", "7530431", "seongsim-s", "3585"],
  ["경기오산소프트웨어고등학교", "7531602", "ggosansw-h", "23682"],
  ["가수중학교", "7679515", "gasu-m", "21779"],
  ["마루초등학교", "7679527", "maru-e", "22886"],
  ["마루고등학교", "7531603", "maru-h", "23775"],
];

export const mealSchools = schools.map(([name, code, site, menu]) => ({
  name, code,
  url: `https://${site}.goehs.kr/${site}/ad/fm/foodmenu/selectFoodMenuView.do?mi=${menu}`,
}));
export type MealSchool = (typeof mealSchools)[number];

export function schoolsAt(name: string) {
  return name.split(" · ").flatMap(part => mealSchools.filter(s => s.name === part));
}

const kinds = ["조식", "중식", "석식", "급식"] as const;
export type MealFact = { label: string; value: string };
export type Meal = {
  date: string;
  kind: (typeof kinds)[number];
  dishes: string[];
  kcal?: number;
  nutrients?: MealFact[];
  origins?: MealFact[];
};
export type SchoolMenu = {
  date: string;
  through: string;
  today: Meal[];
  next: Meal[];
  source: "neis";
};

export type MealResult = SchoolMenu | { source: "school-link"; date: string };

export function plusDays(date: string, days: number) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function dayMenus(rows: Meal[], date: string, through: string): SchoolMenu {
  const upcoming = rows.filter(r => r.date >= date && r.date <= through).sort((a, b) =>
    a.date.localeCompare(b.date) || kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  const nextDate = upcoming.find(m => m.date > date)?.date;
  return { date, through, source: "neis", today: upcoming.filter(m => m.date === date), next: upcoming.filter(m => m.date === nextDate) };
}

const entities: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ",
};

function dishText(line: string) {
  return line.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, k => entities[k])
    .replace(/\s+/g, " ").trim();
}

function dishes(text: string) {
  // Preserve the school's allergen notation. Some schools append a raw
  // energy/protein/calcium/iron total as a final slash-delimited line.
  return text.split(/<br\s*\/?>|\r?\n/i).map(dishText).filter(line =>
    line && !/^(?:\d+(?:\.\d+)?\s*\/\s*){3}\d+(?:\.\d+)?$/.test(line) &&
    !/^(?:[-.]+|급식\s*없음|미급식|(?:여름|겨울)?방학|휴업일|공휴일|휴일)$/.test(line));
}

function facts(field: unknown): MealFact[] {
  if (typeof field !== "string" || field.length > 5_000) return [];
  return field.split(/<br\s*\/?>|\r?\n/i).flatMap(part=>{
    const text = dishText(part);
    if (/[<>@]|https?:|01[016789][- .]?\d{3,4}[- .]?\d{4}/i.test(text)) return [];
    const pair = /^([^:：]{1,60})[:：]\s*(.{1,140})$/.exec(text);
    const label = pair?.[1].trim();
    const value = pair?.[2].trim();
    return label && value && !/^(?:null|-+)$/i.test(value) ? [{ label, value }] : [];
  });
}

type NeisMeals = {
  RESULT?: { CODE?: string };
  mealServiceDietInfo?: [
    { head: [{ list_total_count: number }, { RESULT: { CODE: string } }] },
    { row: Record<string, string>[] },
  ];
};

export function neisMenus(data: NeisMeals, school: MealSchool, from: string, to: string): Meal[] {
  if (data?.RESULT?.CODE === "INFO-200" && !data.mealServiceDietInfo) return [];
  const head = data?.mealServiceDietInfo?.[0]?.head;
  const rows = data?.mealServiceDietInfo?.[1]?.row;
  if (data?.RESULT || !Array.isArray(rows) || head?.[1]?.RESULT?.CODE !== "INFO-000" || head[0]?.list_total_count !== rows.length) {
    throw Error("Incomplete NEIS meal response");
  }
  return rows.flatMap(row => {
    const date = row.MLSV_YMD?.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
    const kind = kinds.find(value => value === row.MMEAL_SC_NM);
    if (row.ATPT_OFCDC_SC_CODE !== "J10" || row.SD_SCHUL_CODE !== school.code || row.SCHUL_NM !== school.name ||
      !kind || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to || plusDays(date, 0) !== date ||
      typeof row.DDISH_NM !== "string") throw Error("Unexpected NEIS meal");
    const items = dishes(row.DDISH_NM);
    const kcal = Number(/^([0-9]{1,4}(?:\.\d+)?)\s*kcal$/i.exec(row.CAL_INFO?.trim?.() ?? "")?.[1]);
    const nutrients = facts(row.NTR_INFO);
    const origins = facts(row.ORPLC_INFO);
    return items.length ? [{
      date, kind, dishes: items,
      ...(kcal > 0 ? { kcal } : {}),
      ...(nutrients.length ? { nutrients } : {}),
      ...(origins.length ? { origins } : {}),
    }] : [];
  });
}
