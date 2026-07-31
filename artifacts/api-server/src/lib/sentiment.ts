/**
 * Lexicon-based sentiment for guest comments and review text.
 * Computed once at ingestion (import/seed) and stored on the row, so
 * analytics queries scale to thousands of comments without re-scoring.
 */

const POSITIVE = [
  "excellent",
  "amazing",
  "wonderful",
  "great",
  "fantastic",
  "perfect",
  "lovely",
  "friendly",
  "helpful",
  "delicious",
  "spotless",
  "beautiful",
  "comfortable",
  "impressed",
  "outstanding",
  "superb",
  "welcoming",
  "smooth",
  "quick",
  "clean and",
  "loved",
  "enjoyed",
  "recommend",
  "best",
  "thank",
  // French
  "magnifique",
  "très bien",
  "parfait",
  "merveilleux",
  "superbe",
  "agréable",
  "recommande",
  "génial",
  "merci",
  // Italian
  "ottimo",
  "eccellente",
  "perfetto",
  "bellissimo",
  "gentile",
  "pulito",
  "consiglio",
  "fantastico",
  "grazie",
  // Russian
  "отличн",
  "прекрасн",
  "замечательн",
  "хорош",
  "чисто",
  "вежлив",
  "рекоменду",
  "спасибо",
  "понравил",
  // Arabic
  "ممتاز",
  "رائع",
  "جميل",
  "نظيف",
  "شكرا",
  "جيد",
  "مريح",
];

const NEGATIVE = [
  "terrible",
  "awful",
  "horrible",
  "bad",
  "worst",
  "dirty",
  "rude",
  "slow",
  "broken",
  "disappointed",
  "disappointing",
  "unacceptable",
  "poor",
  "noisy",
  "smell",
  "stain",
  "cold food",
  "waited",
  "wait was",
  "long queue",
  "no one",
  "never again",
  "not clean",
  "not working",
  "unhelpful",
  "overpriced",
  "complaint",
  "problem",
  "issue",
  "leak",
  // French
  "mauvais",
  "sale",
  "déçu",
  "bruyant",
  "attente",
  "problème",
  "trop cher",
  "lent",
  // Italian
  "pessimo",
  "sporco",
  "deluso",
  "rumoroso",
  "problema",
  "lento",
  "maleducat",
  // Russian
  "плохо",
  "грязн",
  "ужасн",
  "разочарован",
  "шумно",
  "проблем",
  "медлен",
  "не работа",
  "никогда",
  "сломан",
  // Arabic
  "سيء",
  "قذر",
  "مشكلة",
  "بطيء",
  "ضوضاء",
  "مزعج",
  "للأسف",
];

export type Sentiment = "positive" | "neutral" | "negative";

/**
 * Score free text; an optional numeric hint (nps 0-10 or rating 1-5)
 * breaks ties and covers texts with no lexicon hits.
 */
export function classifySentiment(
  text: string | null | undefined,
  hint?: { nps?: number | null; rating?: number | null },
): Sentiment | null {
  const hasText = typeof text === "string" && text.trim().length > 0;
  if (!hasText && hint?.nps == null && hint?.rating == null) return null;

  let score = 0;
  if (hasText) {
    const lower = ` ${text.toLowerCase()} `;
    for (const w of POSITIVE) if (lower.includes(w)) score += 1;
    for (const w of NEGATIVE) if (lower.includes(w)) score -= 1;
  }
  if (hint?.nps != null) score += hint.nps >= 9 ? 1 : hint.nps <= 6 ? -1 : 0;
  if (hint?.rating != null)
    score += hint.rating >= 4 ? 1 : hint.rating <= 2.5 ? -1 : 0;

  if (score > 0) return "positive";
  if (score < 0) return "negative";
  return "neutral";
}
