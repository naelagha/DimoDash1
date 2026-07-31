export interface ThemeDef {
  key: string;
  label: string;
  keywords: string[];
}

export const THEME_DEFS: ThemeDef[] = [
  {
    key: "checkin",
    label: "Check-in / Wait time",
    keywords: [
      "check-in",
      "check in",
      "checkin",
      "front desk",
      "reception",
      "wait",
      "waiting",
      "queue",
      "line at",
      "slow arrival",
      // fr / it / ru / ar
      "réception",
      "enregistrement",
      "accoglienza",
      "регистрац",
      "ресепшн",
      "استقبال",
      "تسجيل الوصول",
    ],
  },
  {
    key: "housekeeping",
    label: "Housekeeping / Cleanliness",
    keywords: [
      "clean",
      "dirty",
      "housekeeping",
      "dust",
      "stain",
      "towel",
      "linen",
      "sheets",
      "smell",
      "hair in",
      // fr / it / ru / ar
      "propre",
      "ménage",
      "pulizia",
      "pulito",
      "sporco",
      "чист",
      "грязн",
      "уборк",
      "полотенц",
      "نظافة",
      "نظيف",
      "قذر",
      "منشفة",
    ],
  },
  {
    key: "fnb",
    label: "F&B quality & service",
    keywords: [
      "breakfast",
      "restaurant",
      "food",
      "dinner",
      "lunch",
      "bar ",
      "buffet",
      "meal",
      "coffee",
      "menu",
      // fr / it / ru / ar
      "petit déjeuner",
      "colazione",
      "ristorante",
      "cibo",
      "завтрак",
      "ресторан",
      "еда",
      "فطور",
      "مطعم",
      "طعام",
      "الإفطار",
    ],
  },
  {
    key: "maintenance",
    label: "Room maintenance / AC",
    keywords: [
      "air condition",
      "a/c",
      " ac ",
      "broken",
      "repair",
      "maintenance",
      "leak",
      "shower",
      "water pressure",
      "tv ",
      "elevator",
      "lift ",
      // fr / it / ru / ar
      "climatisation",
      "douche",
      "aria condizionata",
      "doccia",
      "кондиционер",
      "сломан",
      "ремонт",
      "душ",
      "تكييف",
      "صيانة",
      "مكيف",
      "دش",
    ],
  },
  {
    key: "noise",
    label: "Noise / Soundproofing",
    keywords: [
      "noise",
      "noisy",
      "loud",
      "soundproof",
      "thin wall",
      "hear",
      // fr / it / ru / ar
      "bruit",
      "bruyant",
      "rumore",
      "rumoroso",
      "шум",
      "громк",
      "ضجيج",
      "ضوضاء",
    ],
  },
  {
    key: "wifi",
    label: "Wi-Fi",
    keywords: [
      "wifi",
      "wi-fi",
      "internet",
      "connection dropped",
      "signal",
      // ru / ar
      "интернет",
      "вай-фай",
      "انترنت",
      "الإنترنت",
      "واي فاي",
    ],
  },
  {
    key: "value",
    label: "Value for money",
    keywords: [
      "price",
      "expensive",
      "value",
      "overpriced",
      "charge",
      "fee",
      "cost",
      "worth",
      // fr / it / ru / ar
      "prix",
      "cher",
      "prezzo",
      "caro",
      "цена",
      "дорог",
      "سعر",
      "غالي",
    ],
  },
  {
    key: "staff",
    label: "Colleague service",
    keywords: [
      "staff",
      "service",
      "friendly",
      "rude",
      "helpful",
      "unhelpful",
      "manager",
      "attitude",
      "welcoming",
      // fr / it / ru / ar
      "personnel",
      "accueil",
      "servizio",
      "personale",
      "персонал",
      "сервис",
      "сотрудник",
      "موظف",
      "خدمة",
      "الموظفين",
    ],
  },
];

/** Return theme keys present in a free-text comment. */
export function detectThemes(text: string | null | undefined): string[] {
  if (!text) return [];
  const lower = ` ${text.toLowerCase()} `;
  const hits: string[] = [];
  for (const def of THEME_DEFS) {
    if (def.keywords.some((k) => lower.includes(k))) hits.push(def.key);
  }
  return hits;
}

export function primaryTheme(text: string | null | undefined): string | null {
  const hits = detectThemes(text);
  return hits[0] ?? null;
}

export function themeLabel(key: string | null): string | null {
  if (!key) return null;
  return THEME_DEFS.find((d) => d.key === key)?.label ?? null;
}
