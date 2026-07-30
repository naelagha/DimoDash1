import { Router, type IRouter } from "express";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  db,
  areasTable,
  propertiesTable,
  restaurantsTable,
  reviewsTable,
  surveysTable,
  griSnapshotsTable,
  indicatorsTable,
} from "@workspace/db";
import {
  ImportRowsBody,
  ImportRowsResponse,
  GetDataStatusResponse,
} from "@workspace/api-zod";
import {
  requireAuth,
  requireAdmin,
  currentUser,
  type AuthedUser,
} from "../middlewares/auth";
import { classifySentiment } from "../lib/sentiment";
import { purgeSampleData } from "../lib/seed";

const router: IRouter = Router();

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Score expected on a 1-5 scale; tolerate 0-10 and 0-100 ReviewPro layouts */
function score5(v: unknown): number | null {
  const n = num(v);
  if (n == null) return null;
  if (n >= 0 && n <= 5) return n;
  if (n > 5 && n <= 10) return (n / 10) * 5;
  if (n > 10 && n <= 100) return (n / 100) * 5;
  return null;
}

function bool(v: unknown): boolean | null {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["true", "yes", "y", "1", "resolved", "responded"].includes(s))
    return true;
  if (["false", "no", "n", "0", "unresolved", "not responded"].includes(s))
    return false;
  return null;
}

function isoDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let [, a, b, y] = m as unknown as [string, string, string, string];
    if (y.length === 2) y = `20${y}`;
    const first = Number(a);
    const second = Number(b);
    const day = first > 12 ? first : second > 12 ? second : second;
    const month = first > 12 ? second : second > 12 ? first : first;
    const d = new Date(Date.UTC(Number(y), month - 1, day));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

const CHANNEL_ALIASES: Record<string, string> = {
  google: "Google",
  "booking.com": "Booking.com",
  booking: "Booking.com",
  tripadvisor: "TripAdvisor",
  "trip advisor": "TripAdvisor",
  expedia: "Expedia",
};

const SURVEY_TYPE_ALIASES: Record<string, string> = {
  stay: "stay",
  hotel: "stay",
  guest: "stay",
  wellness: "wellness",
  spa: "wellness",
  "wellness center": "wellness",
  meeting: "meeting",
  "meeting room": "meeting",
  mice: "meeting",
  event: "meeting",
};

/** Row keys that are NOT supporting-indicator scores */
const RESERVED_SURVEY_KEYS = new Set([
  "date",
  "property",
  "area",
  "respondentId",
  "reservationId",
  "guestName",
  "surveyType",
  "nps",
  "problemResolution",
  "cleanliness",
  "overallSatisfaction",
  "comment",
]);

interface ResolvedProperty {
  id: number;
  created: boolean;
  name: string;
}

async function resolveProperty(
  name: string,
  areaName: string | null,
  cache: Map<string, ResolvedProperty>,
  user: AuthedUser,
): Promise<ResolvedProperty | null> {
  const key = name.toLowerCase();
  if (cache.has(key)) return cache.get(key)!;
  const all = await db.select().from(propertiesTable);
  const found = all.find((p) => p.name.toLowerCase() === key);
  if (found) {
    // VPs may only import data for properties in their own area
    if (user.role === "vp" && found.areaId !== user.areaId) return null;
    const resolved = { id: found.id, created: false, name: found.name };
    cache.set(key, resolved);
    return resolved;
  }
  // Only admins may auto-create unknown properties/areas
  if (user.role !== "admin") return null;
  let areaId: number | null = null;
  if (areaName) {
    const areas = await db.select().from(areasTable);
    const area = areas.find(
      (a) => a.name.toLowerCase() === areaName.toLowerCase(),
    );
    if (area) areaId = area.id;
    else {
      const [created] = await db
        .insert(areasTable)
        .values({ name: areaName, vpName: "Unassigned" })
        .returning();
      areaId = created!.id;
    }
  } else {
    const areas = await db.select().from(areasTable);
    if (areas.length === 0) return null;
    areaId = areas[0]!.id;
  }
  const [prop] = await db
    .insert(propertiesTable)
    .values({ name, areaId: areaId! })
    .returning();
  const resolved = { id: prop!.id, created: true, name: prop!.name };
  cache.set(key, resolved);
  return resolved;
}

async function resolveRestaurant(
  propertyId: number,
  name: string,
  cache: Map<string, number>,
): Promise<number> {
  const key = `${propertyId}:${name.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key)!;
  const existing = await db
    .select()
    .from(restaurantsTable)
    .where(eq(restaurantsTable.propertyId, propertyId));
  const found = existing.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (found) {
    cache.set(key, found.id);
    return found.id;
  }
  const [created] = await db
    .insert(restaurantsTable)
    .values({ propertyId, name })
    .returning();
  await db
    .update(propertiesTable)
    .set({ hasRestaurant: true })
    .where(eq(propertiesTable.id, propertyId));
  cache.set(key, created!.id);
  return created!.id;
}

async function upsertGriSnapshot(
  propertyId: number,
  restaurantId: number | null,
  date: string,
  gri: number,
): Promise<void> {
  const conds = [
    eq(griSnapshotsTable.propertyId, propertyId),
    eq(griSnapshotsTable.snapshotDate, date),
    restaurantId == null
      ? isNull(griSnapshotsTable.restaurantId)
      : eq(griSnapshotsTable.restaurantId, restaurantId),
  ];
  const existing = await db
    .select({ id: griSnapshotsTable.id })
    .from(griSnapshotsTable)
    .where(and(...conds));
  if (existing[0]) {
    await db
      .update(griSnapshotsTable)
      .set({ gri, isSample: false })
      .where(eq(griSnapshotsTable.id, existing[0].id));
  } else {
    await db.insert(griSnapshotsTable).values({
      propertyId,
      restaurantId,
      snapshotDate: date,
      gri,
      isSample: false,
    });
  }
}

router.post("/imports", requireAuth, async (req, res): Promise<void> => {
  const parsed = ImportRowsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const user = currentUser(res);
  const { feedType, rows } = parsed.data;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: Array<{ row: number; message: string }> = [];
  const propCache = new Map<string, ResolvedProperty>();
  const restCache = new Map<string, number>();
  const createdProps = new Set<string>();
  const matchedProps = new Set<string>();

  // Known indicator keys for normalizing mapped indicator columns
  // ("indicator:colleagueservice" -> "colleagueService")
  const knownIndicators = await db.select().from(indicatorsTable);
  const indicatorKeyByLower = new Map(
    knownIndicators.map((ind) => [ind.key.toLowerCase(), ind.key]),
  );
  const normalizeIndicatorKey = (raw: string): string => {
    const stripped = raw.startsWith("indicator:")
      ? raw.slice("indicator:".length)
      : raw;
    const compact = stripped.toLowerCase().replace(/[\s_-]+/g, "");
    const exact = indicatorKeyByLower.get(compact);
    if (exact) return exact;
    // Prefix match ("breakfast" -> "breakfastService") — only when exactly
    // one indicator matches, so ambiguous names are never silently guessed.
    const candidates: string[] = [];
    for (const [lower, key] of indicatorKeyByLower) {
      if (lower.startsWith(compact) || compact.startsWith(lower)) {
        candidates.push(key);
      }
    }
    return candidates.length === 1 ? candidates[0]! : stripped;
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as Record<string, unknown>;
    const date = isoDate(r["date"]);
    const propertyName = str(r["property"]);
    if (!date || !propertyName) {
      skipped++;
      errors.push({
        row: i + 1,
        message: !date ? "Missing or unparseable date" : "Missing property",
      });
      continue;
    }
    const resolved = await resolveProperty(
      propertyName,
      str(r["area"]),
      propCache,
      user,
    );
    if (!resolved) {
      skipped++;
      errors.push({
        row: i + 1,
        message:
          user.role === "vp"
            ? "Property not found in your area"
            : "Could not resolve property/area",
      });
      continue;
    }
    const propertyId = resolved.id;
    if (resolved.created) createdProps.add(resolved.name);
    else matchedProps.add(resolved.name);

    if (feedType === "surveys") {
      const surveyTypeRaw = str(r["surveyType"])?.toLowerCase() ?? "stay";
      const surveyType = SURVEY_TYPE_ALIASES[surveyTypeRaw] ?? "stay";
      const nps = num(r["nps"]);
      if (surveyType === "stay" && (nps == null || nps < 0 || nps > 10)) {
        skipped++;
        errors.push({ row: i + 1, message: "NPS must be a number 0-10" });
        continue;
      }
      // Any unreserved numeric column on a 1-5 scale is a supporting indicator
      const indicatorScores: Record<string, number> = {};
      for (const [k, v] of Object.entries(r)) {
        if (RESERVED_SURVEY_KEYS.has(k)) continue;
        const s = score5(v);
        if (s != null) indicatorScores[normalizeIndicatorKey(k)] = s;
      }
      const comment = str(r["comment"]);
      const values = {
        propertyId,
        surveyDate: date,
        surveyType,
        nps: surveyType === "stay" && nps != null ? Math.round(nps) : null,
        problemResolution: score5(r["problemResolution"]),
        cleanliness: score5(r["cleanliness"]),
        overallSatisfaction: score5(r["overallSatisfaction"]),
        indicatorScores,
        comment,
        sentiment: classifySentiment(comment, { nps }),
        respondentId: str(r["respondentId"]),
        reservationId: str(r["reservationId"]),
        guestName: str(r["guestName"]),
        isSample: false,
      };
      if (values.respondentId) {
        // Dedupe on a stable response instance: same respondent + property +
        // survey type AND same reservation (when present) or same survey date.
        // This prevents a returning guest's new response from silently
        // overwriting their historical one.
        const instanceCond = values.reservationId
          ? eq(surveysTable.reservationId, values.reservationId)
          : eq(surveysTable.surveyDate, values.surveyDate);
        const existing = await db
          .select({ id: surveysTable.id })
          .from(surveysTable)
          .where(
            and(
              eq(surveysTable.respondentId, values.respondentId),
              eq(surveysTable.propertyId, propertyId),
              eq(surveysTable.surveyType, surveyType),
              instanceCond,
            ),
          );
        if (existing[0]) {
          await db
            .update(surveysTable)
            .set(values)
            .where(eq(surveysTable.id, existing[0].id));
          updated++;
          continue;
        }
      }
      await db.insert(surveysTable).values(values);
      inserted++;
    } else {
      // reviews feed; rows may also carry a GRI snapshot value
      const restaurantName = str(r["restaurant"]);
      const restaurantId = restaurantName
        ? await resolveRestaurant(propertyId, restaurantName, restCache)
        : null;

      const gri = num(r["gri"]);
      const rating = num(r["rating"]);
      const channelRaw = str(r["channel"]);

      // GRI-only rows (no rating/channel) update the GRI time series
      if (rating == null && gri != null) {
        if (gri < 0 || gri > 100) {
          skipped++;
          errors.push({ row: i + 1, message: "GRI must be 0-100" });
          continue;
        }
        await upsertGriSnapshot(propertyId, restaurantId, date, gri);
        updated++;
        continue;
      }

      if (rating == null || rating < 1 || rating > 5) {
        skipped++;
        errors.push({ row: i + 1, message: "Rating must be a number 1-5" });
        continue;
      }
      if (!channelRaw) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing channel" });
        continue;
      }
      const channel = CHANNEL_ALIASES[channelRaw.toLowerCase()] ?? channelRaw;
      const reviewText = str(r["reviewText"]);
      const values = {
        propertyId,
        restaurantId,
        reviewDate: date,
        channel,
        rating,
        reviewText,
        sentiment: classifySentiment(reviewText, { rating }),
        // A blank respondedDate is normal (most reviews get no reply) and
        // must never skip the row; it simply means responded = false.
        responded: bool(r["responded"]) ?? isoDate(r["respondedDate"]) != null,
        respondedDate: isoDate(r["respondedDate"]),
        isSample: false,
      };
      const textKey = (reviewText ?? "").slice(0, 80);
      const existing = await db
        .select()
        .from(reviewsTable)
        .where(
          and(
            eq(reviewsTable.propertyId, propertyId),
            eq(reviewsTable.reviewDate, date),
            eq(reviewsTable.channel, channel),
            eq(reviewsTable.rating, rating),
          ),
        );
      const match = existing.find(
        (e) => (e.reviewText ?? "").slice(0, 80) === textKey,
      );
      if (match) {
        await db
          .update(reviewsTable)
          .set(values)
          .where(eq(reviewsTable.id, match.id));
        updated++;
      } else {
        await db.insert(reviewsTable).values(values);
        inserted++;
      }
      if (gri != null && gri >= 0 && gri <= 100) {
        await upsertGriSnapshot(propertyId, restaurantId, date, gri);
      }
    }
  }

  res.json(
    ImportRowsResponse.parse({
      inserted,
      updated,
      skipped,
      propertiesCreated: [...createdProps],
      propertiesMatched: matchedProps.size,
      errors: errors.slice(0, 50),
    }),
  );
});

router.get("/data-status", requireAuth, async (_req, res): Promise<void> => {
  const [s] = await db
    .select({
      sample: sql<number>`count(*) filter (where ${surveysTable.isSample})::int`,
      uploaded: sql<number>`count(*) filter (where not ${surveysTable.isSample})::int`,
    })
    .from(surveysTable);
  const [r] = await db
    .select({
      sample: sql<number>`count(*) filter (where ${reviewsTable.isSample})::int`,
      uploaded: sql<number>`count(*) filter (where not ${reviewsTable.isSample})::int`,
    })
    .from(reviewsTable);
  res.json(
    GetDataStatusResponse.parse({
      sampleSurveys: s!.sample ?? 0,
      sampleReviews: r!.sample ?? 0,
      uploadedSurveys: s!.uploaded ?? 0,
      uploadedReviews: r!.uploaded ?? 0,
    }),
  );
});

router.delete("/sample-data", requireAdmin, async (_req, res): Promise<void> => {
  await purgeSampleData();
  res.json({ message: "Sample data cleared" });
});

export default router;
