import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * Six Sigma DMAIC improvement projects. Each phase stores its guided
 * workbook content as JSON (shapes owned by the frontend forms).
 */
export const qiProjectsTable = pgTable("qi_projects", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id")
    .notNull()
    .references(() => propertiesTable.id, { onDelete: "cascade" }),
  /** nps | problemResolution | cleanliness | gri | indicator:<key> */
  metricKey: text("metric_key").notNull(),
  title: text("title").notNull(),
  phase: text("phase").notNull().default("define"), // define|measure|analyze|improve|control|completed
  status: text("status").notNull().default("on_track"), // on_track|at_risk|off_track|completed
  ownerName: text("owner_name").notNull().default(""),
  sponsor: text("sponsor").notNull().default(""),
  /** Metric value when the project was opened */
  baseline: real("baseline"),
  /** Level to reach (goal statement) */
  target: real("target"),
  define: jsonb("define").$type<Record<string, unknown>>().notNull().default({}),
  measure: jsonb("measure").$type<Record<string, unknown>>().notNull().default({}),
  analyze: jsonb("analyze").$type<Record<string, unknown>>().notNull().default({}),
  improve: jsonb("improve").$type<Record<string, unknown>>().notNull().default({}),
  control: jsonb("control").$type<Record<string, unknown>>().notNull().default({}),
  isSample: boolean("is_sample").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type QiProject = typeof qiProjectsTable.$inferSelect;
