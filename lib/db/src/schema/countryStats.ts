import {
  date,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * Per-hotel, per-guest-origin-country reputation breakdown from the
 * "Countries Areas" sheet of ReviewPro "Reviews / Results" workbooks.
 * One row per hotel + country + reporting period. Rows with a NULL
 * propertyId are the portfolio-wide ("Rotana - All Hotels") reference
 * breakdown — never a hotel.
 */
export const countryStatsTable = pgTable(
  "country_stats",
  {
    id: serial("id").primaryKey(),
    /** null = portfolio-wide (group) breakdown */
    propertyId: integer("property_id").references(() => propertiesTable.id, {
      onDelete: "cascade",
    }),
    /** Guest home country/area as exported, e.g. "United Arab Emirates" */
    country: text("country").notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    /** Country GRI/Index 0-100 */
    gri: real("gri"),
    griChange: real("gri_change"),
    reviews: integer("reviews"),
    reviewsChange: integer("reviews_change"),
    mentions: real("mentions"),
    mentionsChange: real("mentions_change"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // nullsNotDistinct so the portfolio rows (property_id NULL) also upsert
    // instead of duplicating on re-import
    unique("country_stats_prop_country_period_uniq")
      .on(t.propertyId, t.country, t.periodEnd)
      .nullsNotDistinct(),
  ],
);

export type CountryStat = typeof countryStatsTable.$inferSelect;
