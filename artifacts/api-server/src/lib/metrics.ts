import type {
  GriSnapshot,
  NpsBands,
  QuestionStat,
  Review,
  Survey,
} from "@workspace/db";

export function avg(values: Array<number | null | undefined>): number | null {
  const nums = values.filter((v): v is number => typeof v === "number");
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function round1(v: number | null | undefined): number | null {
  return v == null ? null : Math.round(v * 10) / 10;
}

function staySurveys(surveys: Survey[]): Survey[] {
  return surveys.filter((s) => s.surveyType === "stay");
}

/** NPS: % promoters (9-10) minus % detractors (0-6), -100..100 */
export function npsOf(surveys: Survey[]): number | null {
  const rated = staySurveys(surveys).filter((s) => s.nps != null);
  if (rated.length === 0) return null;
  const promoters = rated.filter((s) => s.nps! >= 9).length;
  const detractors = rated.filter((s) => s.nps! <= 6).length;
  return ((promoters - detractors) / rated.length) * 100;
}

export type Band = "below" | "on" | "exceeding" | "outstanding";
export type MetricStatus = "green" | "amber" | "red" | "blue" | "none";

/** Classify an NPS value against the globally configured bands. */
export function npsBandOf(
  value: number | null,
  bands: NpsBands | null | undefined,
): Band {
  if (value == null || bands == null) return "below";
  if (value > bands.outstanding) return "outstanding";
  if (value >= bands.exceeding) return "exceeding";
  if (value >= bands.onTarget) return "on";
  return "below";
}

export function bandStatus(band: Band): MetricStatus {
  switch (band) {
    case "outstanding":
      return "blue";
    case "exceeding":
      return "green";
    case "on":
      return "amber";
    default:
      return "red";
  }
}

/** "How satisfied are you with the actions taken to resolve your problem?" avg 1-5 */
export function problemResolutionOf(surveys: Survey[]): number | null {
  return avg(staySurveys(surveys).map((s) => s.problemResolution));
}

/** Responses-weighted mean of imported question-stat scores (1-5). */
export function statScoreWeighted(stats: QuestionStat[]): number | null {
  const scored = stats.filter((s) => s.score != null);
  if (scored.length === 0) return null;
  const totalW = scored.reduce((a, s) => a + (s.responses ?? 1), 0);
  if (totalW === 0) return avg(scored.map((s) => s.score));
  return scored.reduce((a, s) => a + s.score! * (s.responses ?? 1), 0) / totalW;
}

/** Responses-weighted mean of imported question-stat score changes. */
export function statScoreChangeWeighted(stats: QuestionStat[]): number | null {
  const scored = stats.filter((s) => s.scoreChange != null);
  if (scored.length === 0) return null;
  const totalW = scored.reduce((a, s) => a + (s.responses ?? 1), 0);
  if (totalW === 0) return avg(scored.map((s) => s.scoreChange));
  return (
    scored.reduce((a, s) => a + s.scoreChange! * (s.responses ?? 1), 0) / totalW
  );
}

/** "How would you rate our overall cleanliness and hygiene?" avg 1-5 */
export function cleanlinessOf(surveys: Survey[]): number | null {
  return avg(staySurveys(surveys).map((s) => s.cleanliness));
}

/** Supporting indicator average (1-5) by indicator key */
export function indicatorAvgOf(surveys: Survey[], key: string): number | null {
  if (key === "overallSatisfaction") {
    return avg(staySurveys(surveys).map((s) => s.overallSatisfaction));
  }
  return avg(staySurveys(surveys).map((s) => s.indicatorScores[key] ?? null));
}

/**
 * GRI over a set of snapshots: mean of the latest snapshot per entity
 * (hotel or restaurant), so mixed dates don't skew the aggregate.
 */
export function griOf(snaps: GriSnapshot[]): number | null {
  const latest = new Map<string, GriSnapshot>();
  for (const s of snaps) {
    const key = `${s.propertyId}:${s.restaurantId ?? 0}`;
    const cur = latest.get(key);
    if (!cur || s.snapshotDate > cur.snapshotDate) latest.set(key, s);
  }
  return avg([...latest.values()].map((s) => s.gri));
}

/** Simple time series of GRI values (avg per bucket) */
export function griSeriesValue(snaps: GriSnapshot[]): number | null {
  return avg(snaps.map((s) => s.gri));
}

/**
 * Reputation index derived from review star ratings when no explicit GRI
 * snapshot exists: (average rating / 5) * 100, e.g. 4.4 stars -> 88.
 */
export function griFromReviews(reviews: Review[]): number | null {
  const a = avg(reviews.map((r) => r.rating));
  return a == null ? null : (a / 5) * 100;
}

/**
 * Hotel-level derived GRI from a set of reviews: use non-restaurant
 * reviews when any exist, otherwise fall back to all reviews. Keeps
 * restaurant ratings from contaminating hotel GRI when both are present.
 */
export function hotelGriFromReviews(reviews: Review[]): number | null {
  const hotel = reviews.filter((r) => r.restaurantId == null);
  return griFromReviews(hotel.length > 0 ? hotel : reviews);
}

/**
 * Hotel-level GRI: prefer explicit snapshots; otherwise derive from the
 * property's hotel reviews (non-restaurant reviews when any exist,
 * falling back to all reviews for the property).
 */
export function griOrDerived(
  snaps: GriSnapshot[],
  reviews: Review[],
): number | null {
  const explicit = griOf(snaps);
  if (explicit != null) return explicit;
  return hotelGriFromReviews(reviews);
}

/** Target status for 1-5 and GRI metrics (higher is better). */
export function statusFor(
  value: number | null,
  target: number | null | undefined,
  amberMarginPct: number,
): MetricStatus {
  if (target == null) return "none";
  if (value == null) return "red";
  if (value >= target) return "green";
  const amberFloor = target - Math.abs(target) * (amberMarginPct / 100);
  return value >= amberFloor ? "amber" : "red";
}
