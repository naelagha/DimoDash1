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
  propertyId: integer("property_id")
    .notNull()
    .references(() => propertiesTable.id, { onDelete: "cascade" }),
  restaurantId: integer("restaurant_id").references(
    () => restaurantsTable.id,
    { onDelete: "cascade" },
  ),
  snapshotDate: date("snapshot_date", { mode: "string" }).notNull(),
  gri: real("gri").notNull(), // 0-100
  isSample: boolean("is_sample").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type GriSnapshot = typeof griSnapshotsTable.$inferSelect;
