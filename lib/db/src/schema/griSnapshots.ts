import {
  boolean,
  date,
  integer,
  pgTable,
  real,
  serial,
  timestamp,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";
import { restaurantsTable } from "./restaurants";

/**
 * ReviewPro Global Review Index (0-100) time series, per hotel and
 * optionally per restaurant (restaurantId set).
 */
export const griSnapshotsTable = pgTable("gri_snapshots", {
  id: serial("id").primaryKey(),
  /** null = portfolio-wide (group) rollup, e.g. "Rotana - All Hotels" */
  propertyId: integer("property_id").references(() => propertiesTable.id, {
    onDelete: "cascade",
  }),
  restaurantId: integer("restaurant_id").references(
    () => restaurantsTable.id,
    { onDelete: "cascade" },
  ),
  snapshotDate: date("snapshot_date", { mode: "string" }).notNull(),
  gri: real("gri").notNull(), // 0-100
  /** GRI point change vs prior period (null = no prior comparison) */
  griChange: real("gri_change"),
  /** Total review count in the reporting period (GRI Summary imports) */
  reviewsCount: integer("reviews_count"),
  reviewsChange: integer("reviews_change"),
  /** Mention rate percentage 0-100 (GRI Summary imports) */
  mentionRate: real("mention_rate"),
  mentionRateChange: real("mention_rate_change"),
  isSample: boolean("is_sample").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type GriSnapshot = typeof griSnapshotsTable.$inferSelect;
