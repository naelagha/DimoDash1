import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable, areasTable, type User } from "@workspace/db";

declare module "express-session" {
  interface SessionData {
    userId?: number;
  }
}

export interface AuthedUser extends User {
  areaName: string | null;
}

export async function loadUser(req: Request): Promise<AuthedUser | null> {
  const userId = req.session.userId;
  if (!userId) return null;
  const rows = await db
    .select({
      user: usersTable,
      areaName: areasTable.name,
    })
    .from(usersTable)
    .leftJoin(areasTable, eq(usersTable.areaId, areasTable.id))
    .where(eq(usersTable.id, userId));
  const row = rows[0];
  if (!row) return null;
  return { ...row.user, areaName: row.areaName ?? null };
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = await loadUser(req);
  if (!user) {
    res.status(401).json({ message: "Not logged in" });
    return;
  }
  res.locals["user"] = user;
  next();
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = await loadUser(req);
  if (!user) {
    res.status(401).json({ message: "Not logged in" });
    return;
  }
  if (user.role !== "admin") {
    res.status(403).json({ message: "Director access required" });
    return;
  }
  res.locals["user"] = user;
  next();
}

export function currentUser(res: Response): AuthedUser {
  return res.locals["user"] as AuthedUser;
}
