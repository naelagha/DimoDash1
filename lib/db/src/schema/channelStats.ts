import {
  date,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * Per-hotel, per-review-channel reputation breakdown from the "Sources"
 * sheet of ReviewPro "Reviews / Results" workbooks. One row per hotel +
 * channel (Google, Booking.com, Tripadvisor, ...) + reporting period.
 * Group-wide "All Hotels" rows are never stored (skipped at import).
 */
export const channelStatsTable = pgTable("channel_stats", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id")
    .notNull()
    .references(() => propertiesTable.id, { onDelete: "cascade" }),
  /** Review channel name as exported, e.g. "Booking.com" */
  channel: text("channel").notNull(),
  periodEnd: date("period_end", { mode: "string" }).notNull(),
  /** Channel GRI/Index 0-100 */
  gri: real("gri"),
  griChange: real("gri_change"),
  goal: real("goal"),
  reviews: integer("reviews"),
  reviewsChange: integer("reviews_change"),
  positivePct: real("positive_pct"),
  neutralPct: real("neutral_pct"),
  negativePct: real("negative_pct"),
  mentions: real("mentions"),
  mentionsChange: real("mentions_change"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
},
(t) => [
  uniqueIndex("channel_stats_prop_channel_period_uniq").on(
    t.propertyId,
    t.channel,
    t.periodEnd,
  ),
]);

export type ChannelStat = typeof channelStatsTable.$inferSelect;
