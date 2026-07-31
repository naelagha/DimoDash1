import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { areasTable } from "./areas";

export interface PropertyTargets {
  /** Per-hotel NPS target number (bands are configured globally) */
  nps: number;
  /** Problem Resolution target on the 1-5 scale (default 4.0 group-wide) */
  problemResolution: number;
  /** Cleanliness & Hygiene target on the 1-5 scale (set from previous year) */
  cleanliness: number;
  /** ReviewPro Global Review Index target, 0-100 */
  gri: number;
  /** Supporting indicator targets by indicator key (1-5 scale, 4.0-4.7) */
  indicators: Record<string, number>;
}

export const DEFAULT_PROPERTY_TARGETS: PropertyTargets = {
  nps: 50,
  problemResolution: 4.0,
  cleanliness: 4.5,
  gri: 85,
  indicators: {},
};

export const propertiesTable = pgTable("properties", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  /** ReviewPro/PMS hotel code (e.g. "AMR"); null when the source has none */
  pmsId: text("pms_id").unique(),
  areaId: integer("area_id")
    .notNull()
    .references(() => areasTable.id, { onDelete: "cascade" }),
  hasWellness: boolean("has_wellness").notNull().default(false),
  hasMeeting: boolean("has_meeting").notNull().default(false),
  hasRestaurant: boolean("has_restaurant").notNull().default(false),
  targets: jsonb("targets")
    .$type<PropertyTargets>()
    .notNull()
    .default(DEFAULT_PROPERTY_TARGETS),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Property = typeof propertiesTable.$inferSelect;
