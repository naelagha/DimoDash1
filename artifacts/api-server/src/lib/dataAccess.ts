import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import {
  db,
  areasTable,
  propertiesTable,
  reviewsTable,
  surveysTable,
  griSnapshotsTable,
  indicatorsTable,
  appSettingsTable,
  type GriSnapshot,
  type Indicator,
  type Property,
  type Review,
  type Survey,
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

export async function getAppSettings(): Promise<AppSettings> {
  const rows = await db.select().from(appSettingsTable).limit(1);
  if (rows[0]) return rows[0];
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
