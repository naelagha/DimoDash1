import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const areasTable = pgTable("areas", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  vpName: text("vp_name").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Area = typeof areasTable.$inferSelect;
