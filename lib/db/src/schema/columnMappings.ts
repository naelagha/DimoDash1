import { jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const columnMappingsTable = pgTable("column_mappings", {
  id: serial("id").primaryKey(),
  feedType: text("feed_type").notNull().unique(), // survey | review
  mapping: jsonb("mapping").$type<Record<string, string>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type ColumnMappingRow = typeof columnMappingsTable.$inferSelect;
