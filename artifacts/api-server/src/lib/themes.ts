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
    ],
  },
  {
    key: "noise",
    label: "Noise / Soundproofing",
    keywords: ["noise", "noisy", "loud", "soundproof", "thin wall", "hear"],
  },
  {
    key: "wifi",
    label: "Wi-Fi",
    keywords: ["wifi", "wi-fi", "internet", "connection dropped", "signal"],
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
