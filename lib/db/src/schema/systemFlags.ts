import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * One-time system flags (e.g. data-reset markers) so destructive startup
 * routines run exactly once per environment.
 */
export const systemFlagsTable = pgTable("system_flags", {
  key: text("key").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SystemFlag = typeof systemFlagsTable.$inferSelect;
