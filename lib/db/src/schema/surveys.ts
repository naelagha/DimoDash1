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
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * ReviewPro survey responses. surveyType distinguishes the main stay survey
 * from the separate Wellness Center and Meeting Room surveys.
 */
export const surveysTable = pgTable("surveys", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id")
    .notNull()
    .references(() => propertiesTable.id, { onDelete: "cascade" }),
  surveyDate: date("survey_date", { mode: "string" }).notNull(),
  surveyType: text("survey_type").notNull().default("stay"), // stay | wellness | meeting
  nps: integer("nps"), // 0-10, stay surveys only
  /** "How satisfied are you with the actions taken to resolve your problem?" 1-5 */
  problemResolution: real("problem_resolution"),
  /** "How would you rate our overall cleanliness and hygiene?" 1-5 */
  cleanliness: real("cleanliness"),
  /** Main objective for wellness/meeting surveys; supporting indicator for stay */
  overallSatisfaction: real("overall_satisfaction"),
  /** Supporting indicator scores by indicator key (1-5) */
  indicatorScores: jsonb("indicator_scores")
    .$type<Record<string, number>>()
    .notNull()
    .default({}),
  comment: text("comment"),
  /** Derived at ingestion so analytics scale to thousands of comments */
  sentiment: text("sentiment"), // positive | neutral | negative
  respondentId: text("respondent_id"),
  /** OPERA PMS linkage (respondent-level extracts) */
  reservationId: text("reservation_id"),
  guestName: text("guest_name"),
  /** Room number (Results By Questions comment imports) */
  roomNumber: text("room_number"),
  /** ISO-639 language code of the comment, e.g. "en", "ar", "ru" */
  language: text("language"),
  /** Guest had a problem: did they report it to staff? (null = unknown/NA) */
  problemReported: boolean("problem_reported"),
  isSample: boolean("is_sample").notNull().default(false),
  recoveryStatus: text("recovery_status").notNull().default("open"), // open | responded
  recoveryOwner: text("recovery_owner"),
  recoveryDraft: text("recovery_draft"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Survey = typeof surveysTable.$inferSelect;
