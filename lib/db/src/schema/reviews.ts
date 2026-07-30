import {
  boolean,
  date,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";
import { restaurantsTable } from "./restaurants";

export const reviewsTable = pgTable("reviews", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id")
    .notNull()
    .references(() => propertiesTable.id, { onDelete: "cascade" }),
  /** Set when the review belongs to one of the hotel's restaurants */
  restaurantId: integer("restaurant_id").references(
    () => restaurantsTable.id,
    { onDelete: "cascade" },
  ),
  reviewDate: date("review_date", { mode: "string" }).notNull(),
  channel: text("channel").notNull(), // Google | Booking.com | TripAdvisor | Expedia
  rating: real("rating").notNull(), // 1-5
  reviewText: text("review_text"),
  /** Derived at ingestion so analytics scale to thousands of comments */
  sentiment: text("sentiment"), // positive | neutral | negative
  responded: boolean("responded").notNull().default(false),
  respondedDate: date("responded_date", { mode: "string" }),
  isSample: boolean("is_sample").notNull().default(false),
  recoveryStatus: text("recovery_status").notNull().default("open"),
  recoveryOwner: text("recovery_owner"),
  recoveryDraft: text("recovery_draft"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Review = typeof reviewsTable.$inferSelect;
