import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { areasTable } from "./areas";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("vp"), // admin | vp
  areaId: integer("area_id").references(() => areasTable.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type User = typeof usersTable.$inferSelect;
