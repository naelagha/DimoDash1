import {
  boolean,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Supporting indicators (1-5 scale). Core ones seeded (colleague service,
 * breakfast service, overall satisfaction); admins can add more.
 */
export const indicatorsTable = pgTable("indicators", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(), // camelCase, used in indicatorScores & mapping
  label: text("label").notNull(),
  defaultTarget: real("default_target").notNull().default(4.2), // 4.0-4.7
  isCore: boolean("is_core").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Indicator = typeof indicatorsTable.$inferSelect;
