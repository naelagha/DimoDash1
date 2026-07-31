import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/** One answer-choice line of a question's distribution (e.g. "Yes", "Very Satisfied") */
export interface QuestionDistributionEntry {
  label: string;
  count: number | null;
  pct: number | null;
  pctChange: number | null;
}

/**
 * Aggregated per-hotel survey question results from ReviewPro
 * "Results By Questions" exports. One row per hotel + question + reporting
 * period. propertyId NULL = the group-wide "Rotana - All Hotels" rollup.
 *
 * kind "choice" questions carry pct (share of the primary answer, e.g. %
 * Yes); kind "score" questions carry a 1-5 score. Both keep the full
 * answer distribution for drill-down.
 */
export const questionStatsTable = pgTable("question_stats", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id").references(() => propertiesTable.id, {
    onDelete: "cascade",
  }),
  /** Semantic key: problemIncidence | problemReported | problemResolution | slug of future question titles */
  questionKey: text("question_key").notNull(),
  /** Original question title from the export, e.g. "Problem resolution" */
  questionLabel: text("question_label").notNull(),
  kind: text("kind").notNull(), // choice | score
  periodStart: date("period_start", { mode: "string" }),
  periodEnd: date("period_end", { mode: "string" }).notNull(),
  /** 1-5 score (score questions) */
  score: real("score"),
  scoreChange: real("score_change"),
  /** % of the primary answer, e.g. % Yes (choice questions) */
  pct: real("pct"),
  pctChange: real("pct_change"),
  responses: integer("responses"),
  responsesChange: integer("responses_change"),
  distribution: jsonb("distribution")
    .$type<QuestionDistributionEntry[]>()
    .notNull()
    .default([]),
  isSample: boolean("is_sample").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
},
(t) => [
  // One row per hotel + question + period end (NULL propertyId = group-wide)
  uniqueIndex("question_stats_prop_key_period_uniq").on(
    sql`COALESCE(${t.propertyId}, 0)`,
    t.questionKey,
    t.periodEnd,
  ),
]);

export type QuestionStat = typeof questionStatsTable.$inferSelect;
