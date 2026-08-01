import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, areasTable, restaurantsTable, propertiesTable, channelStatsTable, countryStatsTable, type GriSnapshot, type Review, type Survey } from "@workspace/db";
import {
  GetOverviewResponse,
  GetPropertyScoresResponse,
  GetSentimentResponse,
  GetRestaurantPerformanceResponse,
  GetFacilitiesAnalyticsResponse,
  GetPropertyChannelsResponse,
  GetPropertyCountriesResponse,
} from "@workspace/api-zod";
import { requireAuth, currentUser } from "../middlewares/auth";
import {
  getAppSettings,
  getIndicators,
  hotelGriInRange,
  latestQuestionStatByProperty,
  parseAreaQuery,
  restaurantGriInRange,
  reviewsInRange,
  scopedProperties,
  surveysInRange,
} from "../lib/dataAccess";
import { getPeriodRange } from "../lib/period";
import {
  avg,
  bandStatus,
  cleanlinessOf,
  griFromReviews,
  griOf,
  griOrDerived,
  griSeriesValue,
  hotelGriFromReviews,
  indicatorAvgOf,
  npsBandOf,
  npsOf,
  problemResolutionOf,
  round1,
  statScoreChangeWeighted,
  statScoreWeighted,
  statusFor,
} from "../lib/metrics";
import { detectThemes, THEME_DEFS, themeLabel } from "../lib/themes";

const router: IRouter = Router();

function bucketize<T>(
  items: T[],
  dateOf: (t: T) => string,
  start: string,
  end: string,
  buckets: number,
): T[][] {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end) + 86399999;
  const span = Math.max(1, endMs - startMs);
  const out: T[][] = Array.from({ length: buckets }, () => []);
  for (const item of items) {
    const t = Date.parse(dateOf(item));
    if (Number.isNaN(t) || t < startMs || t > endMs) continue;
    const idx = Math.min(
      buckets - 1,
      Math.floor(((t - startMs) / span) * buckets),
    );
    out[idx]!.push(item);
  }
  return out;
}

function bucketDates(start: string, end: string, buckets: number): string[] {
  const startMs = Date.parse(start);
  const spanMs = Date.parse(end) - startMs;
  return Array.from({ length: buckets }, (_, i) =>
    new Date(startMs + (spanMs * i) / Math.max(1, buckets - 1))
      .toISOString()
      .slice(0, 10),
  );
}

const sparkOf = (vals: Array<number | null>): number[] => {
  // Carry the last known value forward so sparse buckets (e.g. weekly
  // GRI snapshots) don't render as dips to zero
  let last = 0;
  const first = vals.find((v) => v != null);
  if (first != null) last = round1(first)!;
  return vals.map((v) => {
    if (v != null) last = round1(v)!;
    return last;
  });
};

router.get("/analytics/overview", requireAuth, async (req, res): Promise<void> => {
  const user = currentUser(res);
  const settings = await getAppSettings();
  const targets = settings.targets;
  const range = getPeriodRange(settings.reportingPeriod);
  const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
  const ids = props.map((p) => p.id);
  const indicators = await getIndicators();

  const [surveys, prevSurveys, reviews, prevReviews, gri, prevGri, prStats] =
    await Promise.all([
      surveysInRange(ids, range.start, range.end),
      surveysInRange(ids, range.prevStart, range.prevEnd),
      reviewsInRange(ids, range.start, range.end),
      reviewsInRange(ids, range.prevStart, range.prevEnd),
      hotelGriInRange(ids, range.start, range.end),
      hotelGriInRange(ids, range.prevStart, range.prevEnd),
      latestQuestionStatByProperty(ids, "problemResolution", range.start, range.end),
    ]);

  // Portfolio-level targets = mean of per-hotel targets in scope
  const tNps = avg(props.map((p) => p.targets.nps));
  const tPr = avg(props.map((p) => p.targets.problemResolution));
  const tClean = avg(props.map((p) => p.targets.cleanliness));
  const tGri = avg(props.map((p) => p.targets.gri));

  const buckets = 8;
  const sB = bucketize(surveys, (s) => s.surveyDate, range.start, range.end, buckets);
  const gB = bucketize(gri, (g) => g.snapshotDate, range.start, range.end, buckets);
  const rB = bucketize(reviews, (r) => r.reviewDate, range.start, range.end, buckets);

  const npsVal = npsOf(surveys);
  // Problem Resolution: imported per-hotel aggregates (Results By Questions)
  // take precedence over per-response survey means when present.
  const prStatList = [...prStats.values()];
  const prVal =
    statScoreWeighted(prStatList) ?? problemResolutionOf(surveys);
  const prDelta =
    (prStatList.length > 0 ? statScoreChangeWeighted(prStatList) : null) ??
    round1((problemResolutionOf(surveys) ?? 0) - (problemResolutionOf(prevSurveys) ?? 0));
  const cleanVal = cleanlinessOf(surveys);
  // GRI: explicit snapshots when present, otherwise derived from review
  // star ratings ((avg rating / 5) * 100).
  const griVal = griOrDerived(gri, reviews);

  const kpis = [
    {
      key: "nps",
      label: "NPS",
      value: round1(npsVal),
      target: round1(tNps),
      delta: round1((npsVal ?? 0) - (npsOf(prevSurveys) ?? 0)),
      scale: "nps",
      status: bandStatus(npsBandOf(npsVal, targets.npsBands)),
      spark: sparkOf(sB.map(npsOf)),
    },
    {
      key: "problemResolution",
      label: "Problem Resolution",
      value: round1(prVal),
      target: round1(tPr),
      delta: round1(prDelta ?? 0),
      scale: "five",
      status: statusFor(prVal, tPr, targets.amberMarginPct),
      spark: sparkOf(sB.map(problemResolutionOf)),
    },
    {
      key: "cleanliness",
      label: "Cleanliness & Hygiene",
      value: round1(cleanVal),
      target: round1(tClean),
      delta: round1((cleanVal ?? 0) - (cleanlinessOf(prevSurveys) ?? 0)),
      scale: "five",
      status: statusFor(cleanVal, tClean, targets.amberMarginPct),
      spark: sparkOf(sB.map(cleanlinessOf)),
    },
    {
      key: "gri",
      label: "Global Review Index",
      value: round1(griVal),
      target: round1(tGri),
      delta: round1((griVal ?? 0) - (griOrDerived(prevGri, prevReviews) ?? 0)),
      scale: "gri",
      status: statusFor(griVal, tGri, targets.amberMarginPct),
      spark: sparkOf(gB.map((snaps, i) => griSeriesValue(snaps) ?? hotelGriFromReviews(rB[i] ?? []))),
    },
  ];

  // Trends: independent series per metric (each has its own scale/axis)
  const tBuckets = settings.reportingPeriod === "7d" ? 7 : 15;
  const dates = bucketDates(range.start, range.end, tBuckets);
  const tS = bucketize(surveys, (s) => s.surveyDate, range.start, range.end, tBuckets);
  const tG = bucketize(gri, (g) => g.snapshotDate, range.start, range.end, tBuckets);
  const tR = bucketize(reviews, (r) => r.reviewDate, range.start, range.end, tBuckets);
  const series = (vals: Array<number | null>) =>
    dates.map((date, i) => ({ date, value: round1(vals[i] ?? null) }));
  const trends = {
    nps: series(tS.map(npsOf)),
    problemResolution: series(tS.map(problemResolutionOf)),
    cleanliness: series(tS.map(cleanlinessOf)),
    gri: series(tG.map((snaps, i) => griSeriesValue(snaps) ?? hotelGriFromReviews(tR[i] ?? []))),
  };

  const stay = surveys.filter((s) => s.surveyType === "stay" && s.nps != null);
  const promoters = stay.filter((s) => s.nps! >= 9).length;
  const detractors = stay.filter((s) => s.nps! <= 6).length;
  const npsComposition = {
    promoters,
    passives: stay.length - promoters - detractors,
    detractors,
  };

  // Review channels as secondary detail under GRI
  const channels = ["Google", "Booking.com", "TripAdvisor", "Expedia"];
  const channelBreakdown = channels
    .map((channel) => {
      const list = reviews.filter((r) => r.channel === channel && r.restaurantId == null);
      return {
        channel,
        avgRating: round1(avg(list.map((r) => r.rating))) ?? 0,
        count: list.length,
      };
    })
    .filter((c) => c.count > 0);

  // Supporting indicators, portfolio-wide
  const supportingIndicators = indicators.map((ind) => {
    const value = indicatorAvgOf(surveys, ind.key);
    const target =
      avg(
        props.map((p) => p.targets.indicators[ind.key] ?? ind.defaultTarget),
      ) ?? ind.defaultTarget;
    return {
      key: ind.key,
      label: ind.label,
      value: round1(value),
      target: round1(target)!,
      status: statusFor(value, target, targets.amberMarginPct),
    };
  });

  const allAreas = await db.select().from(areasTable);
  const leaderboard = allAreas
    .filter((a) => props.some((p) => p.areaId === a.id))
    .map((a) => {
      const areaProps = props.filter((p) => p.areaId === a.id);
      const pIds = new Set(areaProps.map((p) => p.id));
      const aS = surveys.filter((s) => pIds.has(s.propertyId));
      const aG = gri.filter((g) => g.propertyId != null && pIds.has(g.propertyId));
      const aR = reviews.filter((r) => pIds.has(r.propertyId));
      const aNps = npsOf(aS);
      return {
        areaId: a.id,
        areaName: a.name,
        vpName: a.vpName,
        nps: round1(aNps),
        npsBand: npsBandOf(aNps, targets.npsBands),
        gri: round1(griOrDerived(aG, aR)),
        propertyCount: areaProps.length,
      };
    })
    .sort((x, y) => (y.nps ?? -999) - (x.nps ?? -999));

  // Priority actions: hotels behind their own targets (feeds DMAIC starts)
  const priorityActions: Array<{
    propertyId: number;
    propertyName: string;
    metricKey: string;
    metricLabel: string;
    value: number;
    target: number;
    severity: "red" | "amber";
  }> = [];
  for (const p of props) {
    const ps = surveys.filter((s) => s.propertyId === p.id);
    const pg = gri.filter((g) => g.propertyId === p.id);
    const prR = reviews.filter((r) => r.propertyId === p.id);
    const prStat = prStats.get(p.id);
    if (ps.length < 3 && !prStat) continue;
    const checks: Array<[string, string, number | null, number, string]> = [
      ["nps", "NPS", npsOf(ps), p.targets.nps, "band"],
      ["problemResolution", "Problem Resolution", prStat?.score ?? problemResolutionOf(ps), p.targets.problemResolution, "num"],
      ["cleanliness", "Cleanliness & Hygiene", cleanlinessOf(ps), p.targets.cleanliness, "num"],
      ["gri", "Global Review Index", griOrDerived(pg, prR), p.targets.gri, "num"],
    ];
    for (const [key, label, value, target, kind] of checks) {
      if (value == null) continue;
      const st =
        kind === "band"
          ? bandStatus(npsBandOf(value, targets.npsBands))
          : statusFor(value, target, targets.amberMarginPct);
      if (st === "red" || st === "amber") {
        priorityActions.push({
          propertyId: p.id,
          propertyName: p.name,
          metricKey: key,
          metricLabel: label,
          value: round1(value)!,
          target: round1(target)!,
          severity: st === "red" ? "red" : "amber",
        });
      }
    }
  }
  priorityActions.sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === "red" ? -1 : 1,
  );

  res.json(
    GetOverviewResponse.parse({
      period: settings.reportingPeriod,
      kpis,
      trends,
      npsComposition,
      channelBreakdown,
      supportingIndicators,
      leaderboard,
      priorityActions: priorityActions.slice(0, 8),
      hasSampleData: surveys.some((s) => s.isSample) || reviews.some((r) => r.isSample),
    }),
  );
});

router.get(
  "/analytics/properties",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const settings = await getAppSettings();
    const targets = settings.targets;
    const range = getPeriodRange(settings.reportingPeriod);
    const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
    const ids = props.map((p) => p.id);
    const indicators = await getIndicators();
    const [surveys, reviews, gri, prStats] = await Promise.all([
      surveysInRange(ids, range.start, range.end),
      reviewsInRange(ids, range.start, range.end),
      hotelGriInRange(ids, range.start, range.end),
      latestQuestionStatByProperty(ids, "problemResolution", range.start, range.end),
    ]);
    const rows = props
      .map((p) => {
        const ps = surveys.filter((s) => s.propertyId === p.id);
        const pr = reviews.filter((r) => r.propertyId === p.id);
        const pg = gri.filter((g) => g.propertyId === p.id);
        const nps = npsOf(ps);
        // Imported per-hotel aggregate takes precedence over survey mean
        const prv = prStats.get(p.id)?.score ?? problemResolutionOf(ps);
        const cl = cleanlinessOf(ps);
        const g = griOrDerived(pg, pr);
        const indVals: Record<string, number | null> = {};
        const statuses: Record<string, string> = {
          nps: bandStatus(npsBandOf(nps, targets.npsBands)),
          problemResolution: statusFor(prv, p.targets.problemResolution, targets.amberMarginPct),
          cleanliness: statusFor(cl, p.targets.cleanliness, targets.amberMarginPct),
          gri: statusFor(g, p.targets.gri, targets.amberMarginPct),
        };
        for (const ind of indicators) {
          const v = indicatorAvgOf(ps, ind.key);
          indVals[ind.key] = round1(v);
          statuses[ind.key] = statusFor(
            v,
            p.targets.indicators[ind.key] ?? ind.defaultTarget,
            targets.amberMarginPct,
          );
        }
        return {
          propertyId: p.id,
          name: p.name,
          areaId: p.areaId,
          areaName: p.areaName,
          nps: round1(nps),
          npsTarget: p.targets.nps,
          npsBand: npsBandOf(nps, targets.npsBands),
          problemResolution: round1(prv),
          cleanliness: round1(cl),
          gri: round1(g),
          indicators: indVals,
          statuses,
          targets: p.targets,
          surveyCount: ps.length,
          reviewCount: pr.length,
          hasWellness: p.hasWellness,
          hasMeeting: p.hasMeeting,
          hasRestaurant: p.hasRestaurant,
        };
      })
      .sort((a, b) => (b.nps ?? -999) - (a.nps ?? -999));
    res.json(GetPropertyScoresResponse.parse(rows));
  },
);

router.get(
  "/analytics/sentiment",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const settings = await getAppSettings();
    const range = getPeriodRange(settings.reportingPeriod);
    const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
    const ids = props.map((p) => p.id);
    const [surveys, reviews] = await Promise.all([
      surveysInRange(ids, range.start, range.end),
      reviewsInRange(ids, range.start, range.end),
    ]);

    interface Doc {
      propertyId: number;
      sentiment: string | null;
      text: string | null;
    }
    const docs: Doc[] = [
      ...surveys
        .filter((s) => s.comment)
        .map((s) => ({ propertyId: s.propertyId, sentiment: s.sentiment, text: s.comment })),
      ...reviews
        .filter((r) => r.reviewText)
        .map((r) => ({ propertyId: r.propertyId, sentiment: r.sentiment, text: r.reviewText })),
    ];

    const breakdownOf = (list: Doc[]) => ({
      positive: list.filter((d) => d.sentiment === "positive").length,
      neutral: list.filter((d) => d.sentiment === "neutral" || d.sentiment == null).length,
      negative: list.filter((d) => d.sentiment === "negative").length,
    });

    const prioritiesOf = (list: Doc[]) => {
      const neg = list.filter((d) => d.sentiment === "negative");
      const negCounts = new Map<string, number>();
      const totCounts = new Map<string, number>();
      for (const d of list) {
        for (const t of detectThemes(d.text)) {
          totCounts.set(t, (totCounts.get(t) ?? 0) + 1);
        }
      }
      for (const d of neg) {
        for (const t of detectThemes(d.text)) {
          negCounts.set(t, (negCounts.get(t) ?? 0) + 1);
        }
      }
      const totalNeg = [...negCounts.values()].reduce((a, b) => a + b, 0);
      return THEME_DEFS.map((def) => ({
        theme: def.key,
        label: def.label,
        negativeMentions: negCounts.get(def.key) ?? 0,
        totalMentions: totCounts.get(def.key) ?? 0,
        share:
          totalNeg === 0
            ? 0
            : (round1(((negCounts.get(def.key) ?? 0) / totalNeg) * 100) ?? 0),
      }))
        .filter((t) => t.totalMentions > 0)
        .sort((a, b) => b.negativeMentions - a.negativeMentions);
    };

    const perProperty = props.map((p) => {
      const list = docs.filter((d) => d.propertyId === p.id);
      return {
        propertyId: p.id,
        name: p.name,
        breakdown: breakdownOf(list),
        topThemes: prioritiesOf(list).slice(0, 3),
      };
    });

    res.json(
      GetSentimentResponse.parse({
        period: settings.reportingPeriod,
        totalComments: docs.length,
        breakdown: breakdownOf(docs),
        priorities: prioritiesOf(docs),
        perProperty,
      }),
    );
  },
);

router.get(
  "/analytics/restaurants",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const settings = await getAppSettings();
    const range = getPeriodRange(settings.reportingPeriod);
    const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
    const ids = props.map((p) => p.id);
    const propById = new Map(props.map((p) => [p.id, p]));
    const restaurants = (await db.select().from(restaurantsTable)).filter((r) =>
      propById.has(r.propertyId),
    );
    const [snaps, prevSnaps, reviews, prevReviews] = await Promise.all([
      restaurantGriInRange(ids, range.start, range.end),
      restaurantGriInRange(ids, range.prevStart, range.prevEnd),
      reviewsInRange(ids, range.start, range.end),
      reviewsInRange(ids, range.prevStart, range.prevEnd),
    ]);

    const rows = restaurants.map((rest) => {
      const cur = snaps.filter((s) => s.restaurantId === rest.id);
      const prev = prevSnaps.filter((s) => s.restaurantId === rest.id);
      const curReviews = reviews.filter((r) => r.restaurantId === rest.id);
      const prevRevs = prevReviews.filter((r) => r.restaurantId === rest.id);
      const buckets = bucketize(cur, (s: GriSnapshot) => s.snapshotDate, range.start, range.end, 8);
      const revBuckets = bucketize(curReviews, (r) => r.reviewDate, range.start, range.end, 8);
      // Prefer explicit GRI snapshots; otherwise derive from review ratings.
      const g = griSeriesValue(cur) ?? griFromReviews(curReviews);
      const pg = griSeriesValue(prev) ?? griFromReviews(prevRevs);
      return {
        restaurantId: rest.id,
        name: rest.name,
        propertyId: rest.propertyId,
        propertyName: propById.get(rest.propertyId)!.name,
        gri: round1(g),
        delta: g == null || pg == null ? null : round1(g - pg),
        spark: sparkOf(buckets.map((s, i) => griSeriesValue(s) ?? griFromReviews(revBuckets[i] ?? []))),
        reviewCount: curReviews.length,
      };
    });
    res.json(GetRestaurantPerformanceResponse.parse(rows));
  },
);

router.get(
  "/analytics/facilities",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const settings = await getAppSettings();
    const range = getPeriodRange(settings.reportingPeriod);
    const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
    const ids = props.map((p) => p.id);
    const surveys = await surveysInRange(ids, range.start, range.end);

    const facilityRows = (type: "wellness" | "meeting") =>
      props
        .filter((p) => (type === "wellness" ? p.hasWellness : p.hasMeeting))
        .map((p) => {
          const list = surveys.filter(
            (s) => s.propertyId === p.id && s.surveyType === type,
          );
          const sat = avg(list.map((s) => s.overallSatisfaction));
          const target =
            p.targets.indicators[`${type}Satisfaction`] ?? 4.3;
          return {
            propertyId: p.id,
            name: p.name,
            satisfaction: round1(sat),
            target: round1(target)!,
            status: statusFor(sat, target, settings.targets.amberMarginPct),
            responseCount: list.length,
          };
        });

    res.json(
      GetFacilitiesAnalyticsResponse.parse({
        wellness: facilityRows("wellness"),
        meeting: facilityRows("meeting"),
      }),
    );
  },
);

router.get(
  "/analytics/properties/:propertyId/channels",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const propertyId = Number(req.params["propertyId"]);
    if (!Number.isFinite(propertyId)) {
      res.status(400).json({ message: "Invalid property id" });
      return;
    }
    const prop = (
      await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId))
    )[0];
    if (!prop || (user.role === "vp" && prop.areaId !== user.areaId)) {
      res.status(404).json({ message: "Property not found" });
      return;
    }
    const all = await db
      .select()
      .from(channelStatsTable)
      .where(eq(channelStatsTable.propertyId, propertyId));
    // Latest reporting period only
    const periodEnd = all.reduce<string | null>(
      (max, r) => (max == null || r.periodEnd > max ? r.periodEnd : max),
      null,
    );
    const channels = all
      .filter((r) => r.periodEnd === periodEnd)
      .sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0))
      .map((r) => ({
        channel: r.channel,
        gri: r.gri,
        griChange: r.griChange,
        goal: r.goal,
        reviews: r.reviews,
        reviewsChange: r.reviewsChange,
        positivePct: r.positivePct,
        neutralPct: r.neutralPct,
        negativePct: r.negativePct,
        mentions: r.mentions,
        mentionsChange: r.mentionsChange,
      }));
    res.json(GetPropertyChannelsResponse.parse({ periodEnd, channels }));
  },
);

// Latest guest-origin (country/market) breakdown for one hotel, from the
// "Countries Areas" sheet imports. Latest reporting period only.
router.get(
  "/analytics/properties/:propertyId/countries",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const propertyId = Number(req.params["propertyId"]);
    if (!Number.isFinite(propertyId)) {
      res.status(400).json({ message: "Invalid property id" });
      return;
    }
    const prop = (
      await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId))
    )[0];
    if (!prop || (user.role === "vp" && prop.areaId !== user.areaId)) {
      res.status(404).json({ message: "Property not found" });
      return;
    }
    const all = await db
      .select()
      .from(countryStatsTable)
      .where(eq(countryStatsTable.propertyId, propertyId));
    const periodEnd = all.reduce<string | null>(
      (max, r) => (max == null || r.periodEnd > max ? r.periodEnd : max),
      null,
    );
    const countries = all
      .filter((r) => r.periodEnd === periodEnd)
      .sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0))
      .map((r) => ({
        country: r.country,
        gri: r.gri,
        griChange: r.griChange,
        reviews: r.reviews,
        reviewsChange: r.reviewsChange,
        mentions: r.mentions,
        mentionsChange: r.mentionsChange,
      }));
    res.json(GetPropertyCountriesResponse.parse({ periodEnd, countries }));
  },
);

export default router;
