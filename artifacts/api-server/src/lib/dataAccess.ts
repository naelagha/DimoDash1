import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import {
  db,
  areasTable,
  propertiesTable,
  reviewsTable,
  surveysTable,
  griSnapshotsTable,
  indicatorsTable,
  questionStatsTable,
  appSettingsTable,
  type GriSnapshot,
  type Indicator,
  type Property,
  type Review,
  type Survey,
  type QuestionStat,
  type AppSettings,
  type TargetsConfig,
} from "@workspace/db";
import type { AuthedUser } from "../middlewares/auth";

export const DEFAULT_TARGETS: TargetsConfig = {
  npsBands: { onTarget: 50, exceeding: 53, outstanding: 60 },
  problemResolutionDefault: 4.0,
  responseRate: 85,
  responseSlaHours: 48,
  amberMarginPct: 5,
};

export const CORE_INDICATORS: Array<{
  key: string;
  label: string;
  defaultTarget: number;
}> = [
  { key: "colleagueService", label: "Colleague Service", defaultTarget: 4.5 },
  { key: "breakfastService", label: "Breakfast Service", defaultTarget: 4.3 },
  {
    key: "overallSatisfaction",
    label: "Overall Satisfaction",
    defaultTarget: 4.4,
  },
];

/**
 * Ensure a stored targets JSON matches the current shape. Older deployments
 * stored a flat targets object without `npsBands`; merge defaults over
 * anything missing so analytics never crash on a legacy row.
 */
function normalizeTargets(
  raw: (Partial<TargetsConfig> & { nps?: unknown }) | null | undefined,
): { targets: TargetsConfig; changed: boolean } {
  const t = raw ?? {};
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const bandsOk =
    num(t.npsBands?.onTarget) && num(t.npsBands?.exceeding) && num(t.npsBands?.outstanding);
  const changed =
    !bandsOk ||
    !num(t.problemResolutionDefault) ||
    !num(t.responseRate) ||
    !num(t.responseSlaHours) ||
    !num(t.amberMarginPct);
  // Legacy flat rows stored a single `nps` target; derive bands from it
  // using the same offsets as the defaults (on / +3 / +10).
  const legacyNps = !bandsOk && num(t.nps) ? t.nps : null;
  const npsBands = bandsOk
    ? {
        onTarget: t.npsBands!.onTarget,
        exceeding: t.npsBands!.exceeding,
        outstanding: t.npsBands!.outstanding,
      }
    : legacyNps != null
      ? { onTarget: legacyNps, exceeding: legacyNps + 3, outstanding: legacyNps + 10 }
      : { ...DEFAULT_TARGETS.npsBands };
  return {
    targets: {
      npsBands,
      problemResolutionDefault: num(t.problemResolutionDefault)
        ? t.problemResolutionDefault
        : DEFAULT_TARGETS.problemResolutionDefault,
      responseRate: num(t.responseRate) ? t.responseRate : DEFAULT_TARGETS.responseRate,
      responseSlaHours: num(t.responseSlaHours)
        ? t.responseSlaHours
        : DEFAULT_TARGETS.responseSlaHours,
      amberMarginPct: num(t.amberMarginPct)
        ? t.amberMarginPct
        : DEFAULT_TARGETS.amberMarginPct,
    },
    changed,
  };
}

export async function getAppSettings(): Promise<AppSettings> {
  const rows = await db.select().from(appSettingsTable).limit(1);
  if (rows[0]) {
    const { targets, changed } = normalizeTargets(rows[0].targets);
    if (!changed) return rows[0];
    // Only overwrite rows that are still legacy-shaped (no npsBands key),
    // so a concurrent admin save is never clobbered by this normalization.
    const updated = await db
      .update(appSettingsTable)
      .set({ targets })
      .where(
        and(
          eq(appSettingsTable.id, rows[0].id),
          sql`(${appSettingsTable.targets} -> 'npsBands') IS NULL`,
        ),
      )
      .returning();
    if (updated[0]) return updated[0];
    // Row changed concurrently or has a malformed-but-present npsBands:
    // serve normalized values for this request without persisting.
    return { ...rows[0], targets };
  }
  const inserted = await db
    .insert(appSettingsTable)
    .values({ targets: DEFAULT_TARGETS, reportingPeriod: "30d" })
    .returning();
  return inserted[0]!;
}

export async function getIndicators(): Promise<Indicator[]> {
  const rows = await db
    .select()
    .from(indicatorsTable)
    .orderBy(indicatorsTable.id);
  if (rows.length > 0) return rows;
  const inserted = await db
    .insert(indicatorsTable)
    .values(CORE_INDICATORS.map((c) => ({ ...c, isCore: true })))
    .onConflictDoNothing()
    .returning();
  return inserted.length > 0
    ? inserted
    : db.select().from(indicatorsTable).orderBy(indicatorsTable.id);
}

export interface PropertyWithArea extends Property {
  areaName: string;
}

/**
 * Properties visible to the user, optionally narrowed to one area.
 * VPs are always limited to their own area regardless of the area filter.
 */
export async function scopedProperties(
  user: AuthedUser,
  areaFilter?: number,
): Promise<PropertyWithArea[]> {
  const rows = await db
    .select({ property: propertiesTable, areaName: areasTable.name })
    .from(propertiesTable)
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id));
  return rows
    .map((r) => ({ ...r.property, areaName: r.areaName }))
    .filter((p) => {
      if (user.role === "vp") {
        if (user.areaId == null) return false;
        if (p.areaId !== user.areaId) return false;
      }
      if (areaFilter != null && p.areaId !== areaFilter) return false;
      return true;
    });
}

export async function surveysInRange(
  propertyIds: number[],
  start: string,
  end: string,
): Promise<Survey[]> {
  if (propertyIds.length === 0) return [];
  return db
    .select()
    .from(surveysTable)
    .where(
      and(
        inArray(surveysTable.propertyId, propertyIds),
        gte(surveysTable.surveyDate, start),
        lte(surveysTable.surveyDate, end),
      ),
    );
}

export async function reviewsInRange(
  propertyIds: number[],
  start: string,
  end: string,
): Promise<Review[]> {
  if (propertyIds.length === 0) return [];
  return db
    .select()
    .from(reviewsTable)
    .where(
      and(
        inArray(reviewsTable.propertyId, propertyIds),
        gte(reviewsTable.reviewDate, start),
        lte(reviewsTable.reviewDate, end),
      ),
    );
}

/** Hotel-level GRI snapshots (restaurantId null) in range */
export async function hotelGriInRange(
  propertyIds: number[],
  start: string,
  end: string,
): Promise<GriSnapshot[]> {
  if (propertyIds.length === 0) return [];
  return db
    .select()
    .from(griSnapshotsTable)
    .where(
      and(
        inArray(griSnapshotsTable.propertyId, propertyIds),
        isNull(griSnapshotsTable.restaurantId),
        gte(griSnapshotsTable.snapshotDate, start),
        lte(griSnapshotsTable.snapshotDate, end),
      ),
    );
}

/**
 * Latest imported per-hotel aggregate for one survey question (e.g.
 * "problemResolution" from Results By Questions exports) whose reporting
 * period ends within the range. Returned as a map keyed by propertyId;
 * real aggregates take precedence over per-response survey means.
 */
export async function latestQuestionStatByProperty(
  propertyIds: number[],
  questionKey: string,
  start: string,
  end: string,
): Promise<Map<number, QuestionStat>> {
  if (propertyIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(questionStatsTable)
    .where(
      and(
        inArray(questionStatsTable.propertyId, propertyIds),
        eq(questionStatsTable.questionKey, questionKey),
        gte(questionStatsTable.periodEnd, start),
        lte(questionStatsTable.periodEnd, end),
      ),
    );
  const latest = new Map<number, QuestionStat>();
  for (const r of rows) {
    if (r.propertyId == null) continue;
    const cur = latest.get(r.propertyId);
    if (!cur || r.periodEnd > cur.periodEnd) latest.set(r.propertyId, r);
  }
  return latest;
}

/** Restaurant-level GRI snapshots in range */
export async function restaurantGriInRange(
  propertyIds: number[],
  start: string,
  end: string,
): Promise<GriSnapshot[]> {
  if (propertyIds.length === 0) return [];
  const rows = await db
    .select()
    .from(griSnapshotsTable)
    .where(
      and(
        inArray(griSnapshotsTable.propertyId, propertyIds),
        gte(griSnapshotsTable.snapshotDate, start),
        lte(griSnapshotsTable.snapshotDate, end),
      ),
    );
  return rows.filter((r) => r.restaurantId != null);
}

export function parseAreaQuery(value: unknown): number | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
