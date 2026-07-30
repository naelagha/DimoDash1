import { jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

/** Global NPS band thresholds (per-hotel target numbers live on properties). */
export interface NpsBands {
  /** at or above = on target (amber/green) */
  onTarget: number;
  /** at or above = exceeding target (green) */
  exceeding: number;
  /** above = outstanding (blue highlight) */
  outstanding: number;
}

export interface TargetsConfig {
  npsBands: NpsBands;
  /** Group-wide default Problem Resolution target (1-5) */
  problemResolutionDefault: number;
  responseRate: number; // % of low reviews responded to
  responseSlaHours: number;
  /** % below a target treated as amber before red (for 1-5 & GRI metrics) */
  amberMarginPct: number;
}

export const appSettingsTable = pgTable("app_settings", {
  id: serial("id").primaryKey(),
  targets: jsonb("targets").$type<TargetsConfig>().notNull(),
  reportingPeriod: text("reporting_period").notNull().default("30d"), // 7d | 30d | 90d | qtd
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type AppSettings = typeof appSettingsTable.$inferSelect;
