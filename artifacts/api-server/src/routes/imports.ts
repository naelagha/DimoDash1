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
  questionStatsTable,
  channelStatsTable,
  countryStatsTable,
  type QuestionDistributionEntry,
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

/**
 * Loose numeric parser for ReviewPro rollup cells: strips a trailing "%",
 * a leading "+", and thousands separators; "-" (no prior comparison) and
 * blanks return null.
 */
function numLoose(v: unknown): number | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s || s === "-" || s === "–") return null;
  const cleaned = s.replace(/%$/, "").replace(/^\+/, "").replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * GRI/Index (and goal) on the 0-100 scale. ReviewPro workbooks are
 * inconsistent: some export "94.1%" (percent string), others a raw decimal
 * 0.941. numLoose already strips "%"; a surviving value in (0, 1] can only
 * be the raw-decimal form (a real hotel index below 1/100 doesn't happen),
 * so scale it up.
 */
function isPercentStr(v: unknown): boolean {
  return String(v ?? "").trim().endsWith("%");
}

function idx100(v: unknown): number | null {
  const n = numLoose(v);
  if (n == null) return null;
  // An explicit percent sign means the value is ALREADY on the 0-100 scale
  // ("1%" is 1, not 100); only unadorned decimals in (0, 1] get scaled.
  if (isPercentStr(v)) return n;
  return n > 0 && n <= 1 ? n * 100 : n;
}

/**
 * Change column companion to idx100: when the row's Index cell is in the
 * raw-decimal form (no "%", value in (0,1]), its Change cell shares that
 * scale and must be multiplied too — keeps CSV/API imports consistent with
 * the Excel workbook path (which normalizes sheet-wide client-side).
 */
function idxChange100(changeV: unknown, griV: unknown): number | null {
  const n = numLoose(changeV);
  if (n == null) return null;
  if (isPercentStr(changeV)) return n;
  const gri = numLoose(griV);
  const decimalRow = gri != null && !isPercentStr(griV) && gri > 0 && gri <= 1;
  return decimalRow ? n * 100 : n;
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
  // "31 Jul 2026" / "31 July 2026" — parse explicitly, no TZ conversion
  const mn = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
  if (mn) {
    const month = MONTHS[mn[2]!.slice(0, 3).toLowerCase()];
    const day = Number(mn[1]);
    if (month && day >= 1 && day <= 31) {
      return `${mn[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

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

/**
 * Hotel-name normalization — the SOLE matching key for every import feed.
 * Trims, collapses internal whitespace, lower-cases.
 */
function normName(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Aggressive form for close-match detection: letters+digits only. */
function squashName(s: string): string {
  return normName(s).replace(/[^a-z0-9]/g, "");
}

type PropRecord = typeof propertiesTable.$inferSelect;
type NameMatch = { prop: PropRecord } | { ambiguous: string[] } | null;

/**
 * Match an import row's hotel name against existing hotels.
 * 1. Exact normalized match (whitespace/case-insensitive).
 * 2. Close match: same name ignoring punctuation/spacing, or one name is
 *    the other plus a trailing descriptor ("Towers Rotana" vs
 *    "Towers Rotana Dubai") — matched only when exactly ONE hotel
 *    qualifies; two or more candidates → flagged ambiguous, never guessed.
 */
function matchPropertyByName(allProps: PropRecord[], raw: string): NameMatch {
  const n = normName(raw);
  if (!n) return null;
  const exact = allProps.filter((p) => normName(p.name) === n);
  if (exact.length === 1) return { prop: exact[0]! };
  if (exact.length > 1) return { ambiguous: exact.map((p) => p.name) };
  const sq = squashName(raw);
  const close = allProps.filter((p) => {
    const pn = normName(p.name);
    return squashName(p.name) === sq || pn.startsWith(`${n} `) || n.startsWith(`${pn} `);
  });
  if (close.length === 1) return { prop: close[0]! };
  if (close.length > 1) return { ambiguous: close.map((p) => p.name) };
  return null;
}

type ResolveResult = ResolvedProperty | { ambiguous: string[] } | null;

async function resolveProperty(
  name: string,
  areaName: string | null,
  cache: Map<string, ResolvedProperty>,
  user: AuthedUser,
): Promise<ResolveResult> {
  const key = normName(name);
  if (cache.has(key)) return cache.get(key)!;
  const all = await db.select().from(propertiesTable);
  const match = matchPropertyByName(all, name);
  if (match && "ambiguous" in match) return match;
  const found = match?.prop;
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
    .values({ name: name.trim().replace(/\s+/g, " "), areaId: areaId! })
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

interface GriSnapshotExtras {
  griChange?: number | null;
  reviewsCount?: number | null;
  reviewsChange?: number | null;
  mentionRate?: number | null;
  mentionRateChange?: number | null;
}

async function upsertGriSnapshot(
  propertyId: number | null, // null = portfolio-wide (group) rollup
  restaurantId: number | null,
  date: string,
  gri: number,
  extras: GriSnapshotExtras = {},
): Promise<{ created: boolean }> {
  const conds = [
    propertyId == null
      ? isNull(griSnapshotsTable.propertyId)
      : eq(griSnapshotsTable.propertyId, propertyId),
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
      .set({ gri, isSample: false, ...extras })
      .where(eq(griSnapshotsTable.id, existing[0].id));
    return { created: false };
  }
  await db.insert(griSnapshotsTable).values({
    propertyId,
    restaurantId,
    snapshotDate: date,
    gri,
    isSample: false,
    ...extras,
  });
  return { created: true };
}

/** Known question-title → semantic key/label mapping; unknown titles fall back to a slug */
const QUESTION_KEYS: Array<{ re: RegExp; key: string; label: string }> = [
  { re: /^problem\s*\??$/i, key: "problemIncidence", label: "Problem Incidence" },
  { re: /^problem\s+reported/i, key: "problemReported", label: "Problem Reported" },
  { re: /^problem\s+resolution/i, key: "problemResolution", label: "Problem Resolution" },
];

function questionKeyFor(title: string): { key: string; label: string } {
  const t = title.trim();
  for (const q of QUESTION_KEYS) if (q.re.test(t)) return { key: q.key, label: q.label };
  const slug = t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w, i) => (i === 0 ? w : w[0]!.toUpperCase() + w.slice(1)))
    .join("");
  return { key: slug || "unknownQuestion", label: t };
}

async function upsertQuestionStat(values: {
  propertyId: number | null;
  questionKey: string;
  questionLabel: string;
  kind: string;
  periodStart: string | null;
  periodEnd: string;
  score: number | null;
  scoreChange: number | null;
  pct: number | null;
  pctChange: number | null;
  responses: number | null;
  responsesChange: number | null;
  distribution: QuestionDistributionEntry[];
}): Promise<{ created: boolean }> {
  const conds = [
    values.propertyId == null
      ? isNull(questionStatsTable.propertyId)
      : eq(questionStatsTable.propertyId, values.propertyId),
    eq(questionStatsTable.questionKey, values.questionKey),
    eq(questionStatsTable.periodEnd, values.periodEnd),
  ];
  const existing = await db
    .select({ id: questionStatsTable.id })
    .from(questionStatsTable)
    .where(and(...conds));
  if (existing[0]) {
    await db
      .update(questionStatsTable)
      .set({ ...values, isSample: false })
      .where(eq(questionStatsTable.id, existing[0].id));
    return { created: false };
  }
  await db.insert(questionStatsTable).values({ ...values, isSample: false });
  return { created: true };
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

  // GRI Summary rollup: one row per hotel with aggregate stats (no
  // review/survey rows, no sentiment). Upserts the hotel by NAME (the sole
  // identifier — normalized, close-match aware), sets its GRI target from
  // "goal", and records a GRI snapshot.
  if (feedType === "griSummary") {
    const today = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const name = str(r["property"]);
      const gri = idx100(r["gri"]);
      if (!name) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing hotel name" });
        continue;
      }
      if (gri == null || gri < 0 || gri > 100) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing or unparseable Index (GRI) value" });
        continue;
      }

      // Group-wide portfolio total (e.g. "Rotana - All Hotels"): store as a
      // rollup snapshot with propertyId null — same pattern as the
      // surveyQuestions feed — NEVER as a hotel.
      if (/\ball hotels\b/i.test(name)) {
        if (user.role === "vp") {
          skipped++; // portfolio rollups are admin-scope only
          continue;
        }
        const { created } = await upsertGriSnapshot(null, null, isoDate(r["date"]) ?? today, gri, {
          griChange: idxChange100(r["griChange"], r["gri"]),
          reviewsCount: numLoose(r["reviews"]) != null ? Math.round(numLoose(r["reviews"])!) : null,
          reviewsChange: numLoose(r["reviewsChange"]) != null ? Math.round(numLoose(r["reviewsChange"])!) : null,
          mentionRate: numLoose(r["mentions"]),
          mentionRateChange: numLoose(r["mentionsChange"]),
        });
        if (created) inserted++;
        else updated++;
        continue;
      }

      // Resolve hotel by name only (auto-create like other feeds)
      const resolved = await resolveProperty(name, str(r["area"]), propCache, user);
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
      if ("ambiguous" in resolved) {
        skipped++;
        errors.push({
          row: i + 1,
          message: `Hotel name "${name}" is ambiguous — similar to: ${resolved.ambiguous.join(", ")}. Row skipped for manual review.`,
        });
        continue;
      }
      const propertyId = resolved.id;
      if (resolved.created) createdProps.add(resolved.name);
      else matchedProps.add(resolved.name);

      // Goal column = the hotel's real GRI target (replaces the default 85)
      const goal = idx100(r["goal"]);
      if (goal != null && goal >= 0 && goal <= 100) {
        const prop = (await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId)))[0]!;
        if (prop.targets.gri !== goal) {
          await db
            .update(propertiesTable)
            .set({ targets: { ...prop.targets, gri: goal } })
            .where(eq(propertiesTable.id, propertyId));
        }
      }

      const date = isoDate(r["date"]) ?? today;
      const { created } = await upsertGriSnapshot(propertyId, null, date, gri, {
        griChange: idxChange100(r["griChange"], r["gri"]),
        reviewsCount: numLoose(r["reviews"]) != null ? Math.round(numLoose(r["reviews"])!) : null,
        reviewsChange: numLoose(r["reviewsChange"]) != null ? Math.round(numLoose(r["reviewsChange"])!) : null,
        mentionRate: numLoose(r["mentions"]),
        mentionRateChange: numLoose(r["mentionsChange"]),
      });
      if (created) inserted++;
      else updated++;
    }
    res.json(
      ImportRowsResponse.parse({
        inserted,
        updated,
        skipped,
        propertiesCreated: [...createdProps],
        propertiesMatched: matchedProps.size,
        errors: errors.slice(0, 80),
      }),
    );
    return;
  }

  // "Sources" sheet of ReviewPro "Reviews / Results" workbooks: one row per
  // hotel per review channel (Google, Booking.com, ...). Hotels are matched
  // by NAME — this feed never creates hotels. Group-wide "All Hotels"
  // per-channel rows are skipped (defensively, never stored).
  if (feedType === "sourceBreakdown") {
    const today = new Date().toISOString().slice(0, 10);
    const allProps = await db.select().from(propertiesTable);
    const unmatchedHotels = new Set<string>();
    const hotelsUpdated = new Set<number>();
    const channelsSeen = new Set<string>();
    let groupRowsSkipped = 0;
    let periodEnd: string | null = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const name = str(r["property"]);
      const channel = str(r["channel"]);
      if (!channel) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing review channel (Source)" });
        continue;
      }
      if (!name) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing hotel name — row skipped" });
        continue;
      }
      // Portfolio-wide per-channel rows ("Rotana - All Hotels"): skip, never
      // create as hotels.
      if (/\ball hotels\b/i.test(name)) {
        groupRowsSkipped++;
        continue;
      }
      const match = matchPropertyByName(allProps, name);
      if (!match) {
        skipped++;
        unmatchedHotels.add(name);
        continue;
      }
      if ("ambiguous" in match) {
        skipped++;
        errors.push({
          row: i + 1,
          message: `Hotel name "${name}" is ambiguous — similar to: ${match.ambiguous.join(", ")}. Row skipped for manual review.`,
        });
        continue;
      }
      const prop = match.prop;
      if (user.role === "vp" && prop.areaId !== user.areaId) {
        skipped++;
        continue;
      }
      const date = isoDate(r["date"]) ?? today;
      periodEnd = date;
      const values = {
        propertyId: prop.id,
        channel,
        periodEnd: date,
        gri: idx100(r["gri"]),
        griChange: idxChange100(r["griChange"], r["gri"]),
        goal: idx100(r["goal"]),
        reviews: numLoose(r["reviews"]) != null ? Math.round(numLoose(r["reviews"])!) : null,
        reviewsChange: numLoose(r["reviewsChange"]) != null ? Math.round(numLoose(r["reviewsChange"])!) : null,
        positivePct: numLoose(r["positivePct"]),
        neutralPct: numLoose(r["neutralPct"]),
        negativePct: numLoose(r["negativePct"]),
        mentions: numLoose(r["mentions"]),
        mentionsChange: numLoose(r["mentionsChange"]),
      };
      // Atomic upsert on the unique key — safe under concurrent re-imports
      const upserted = await db
        .insert(channelStatsTable)
        .values(values)
        .onConflictDoUpdate({
          target: [channelStatsTable.propertyId, channelStatsTable.channel, channelStatsTable.periodEnd],
          set: values,
        })
        .returning({
          // Postgres: xmax = 0 on a freshly inserted row, non-zero when the
          // ON CONFLICT update path ran — reliable insert-vs-update signal.
          isInsert: sql<boolean>`(xmax = 0)`,
        });
      if (upserted[0]?.isInsert) inserted++;
      else updated++;
      hotelsUpdated.add(prop.id);
      channelsSeen.add(channel);
      matchedProps.add(prop.name);
    }
    res.json(
      ImportRowsResponse.parse({
        inserted,
        updated,
        skipped,
        propertiesCreated: [],
        propertiesMatched: matchedProps.size,
        errors: errors.slice(0, 80),
        sourcesSummary: {
          periodEnd,
          hotelsUpdated: hotelsUpdated.size,
          channels: channelsSeen.size,
          unmatchedHotels: [...unmatchedHotels].sort(),
          groupRowsSkipped,
        },
      }),
    );
    return;
  }

  // "Countries Areas" sheet of ReviewPro "Reviews / Results" workbooks: one
  // row per hotel per guest-origin country. Same conventions as Sources:
  // hotels matched by NAME, NEVER created. Each hotel's own "GRI" row
  // (duplicate of the Summary sheet index) is skipped; group-wide
  // "All Hotels" country rows are stored as the portfolio-wide reference
  // breakdown (propertyId null) for admins.
  if (feedType === "countryBreakdown") {
    const today = new Date().toISOString().slice(0, 10);
    const allProps = await db.select().from(propertiesTable);
    const unmatchedHotels = new Set<string>();
    const hotelsUpdated = new Set<number>();
    const countriesSeen = new Set<string>();
    let portfolioRowsStored = 0;
    let griRowsSkipped = 0;
    let periodEnd: string | null = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const name = str(r["property"]);
      const country = str(r["country"]);
      if (!country) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing Country/Area value" });
        continue;
      }
      // Each hotel's own "GRI" row inside this sheet duplicates the Summary
      // sheet's overall index — not country data, skip it.
      if (/^gri$/i.test(country)) {
        griRowsSkipped++;
        continue;
      }
      if (!name) {
        skipped++;
        errors.push({ row: i + 1, message: "Missing hotel name — row skipped" });
        continue;
      }
      const isGroupRow = /\ball hotels\b/i.test(name);
      let propertyId: number | null = null;
      if (isGroupRow) {
        if (user.role === "vp") {
          skipped++; // portfolio-wide reference is admin-scope only
          continue;
        }
      } else {
        const match = matchPropertyByName(allProps, name);
        if (!match) {
          skipped++;
          unmatchedHotels.add(name);
          continue;
        }
        if ("ambiguous" in match) {
          skipped++;
          errors.push({
            row: i + 1,
            message: `Hotel name "${name}" is ambiguous — similar to: ${match.ambiguous.join(", ")}. Row skipped for manual review.`,
          });
          continue;
        }
        const prop = match.prop;
        if (user.role === "vp" && prop.areaId !== user.areaId) {
          skipped++;
          continue;
        }
        propertyId = prop.id;
        hotelsUpdated.add(prop.id);
        matchedProps.add(prop.name);
      }
      const date = isoDate(r["date"]) ?? today;
      periodEnd = date;
      const values = {
        propertyId,
        country,
        periodEnd: date,
        gri: idx100(r["gri"]),
        griChange: idxChange100(r["griChange"], r["gri"]),
        reviews: numLoose(r["reviews"]) != null ? Math.round(numLoose(r["reviews"])!) : null,
        reviewsChange: numLoose(r["reviewsChange"]) != null ? Math.round(numLoose(r["reviewsChange"])!) : null,
        mentions: numLoose(r["mentions"]),
        mentionsChange: numLoose(r["mentionsChange"]),
      };
      const upserted = await db
        .insert(countryStatsTable)
        .values(values)
        .onConflictDoUpdate({
          // matches the NULLS NOT DISTINCT unique constraint
          target: [countryStatsTable.propertyId, countryStatsTable.country, countryStatsTable.periodEnd],
          set: values,
        })
        .returning({ isInsert: sql<boolean>`(xmax = 0)` });
      if (upserted[0]?.isInsert) inserted++;
      else updated++;
      if (isGroupRow) portfolioRowsStored++;
      countriesSeen.add(country);
    }
    res.json(
      ImportRowsResponse.parse({
        inserted,
        updated,
        skipped,
        propertiesCreated: [],
        propertiesMatched: matchedProps.size,
        errors: errors.slice(0, 80),
        countriesSummary: {
          periodEnd,
          hotelsUpdated: hotelsUpdated.size,
          countries: countriesSeen.size,
          unmatchedHotels: [...unmatchedHotels].sort(),
          portfolioRowsStored,
          griRowsSkipped,
        },
      }),
    );
    return;
  }

  // Survey "Results By Questions" export: pre-parsed block rows from the
  // client. Stat rows carry per-hotel aggregates for one question; comment
  // rows carry free-text guest feedback. Hotels are matched by NAME —
  // this feed NEVER creates hotels.
  if (feedType === "surveyQuestions") {
    const allProps = await db.select().from(propertiesTable);
    const metricHotels = new Map<string, { label: string; hotels: Set<number> }>();
    const unmatched = new Set<string>();
    let commentsInserted = 0;
    let commentsUpdated = 0;
    let periodStart: string | null = null;
    let periodEnd: string | null = null;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const rowKind = str(r["rowKind"]);
      const question = str(r["question"]) ?? "";
      const pStart = isoDate(r["periodStart"]);
      const pEnd = isoDate(r["periodEnd"]);
      if (pStart) periodStart = pStart;
      if (pEnd) periodEnd = pEnd;
      const hotelName = str(r["hotel"]);
      const isGroupTotal = !!hotelName && /all hotels/i.test(hotelName);

      // Resolve hotel by name (group totals resolve to null)
      let propertyId: number | null = null;
      if (!isGroupTotal) {
        if (!hotelName) {
          skipped++;
          if (rowKind === "stat")
            errors.push({ row: i + 1, message: "Missing hotel name — row skipped" });
          continue;
        }
        const match = matchPropertyByName(allProps, hotelName);
        if (!match) {
          skipped++;
          unmatched.add(hotelName);
          continue;
        }
        if ("ambiguous" in match) {
          skipped++;
          errors.push({
            row: i + 1,
            message: `Hotel name "${hotelName}" is ambiguous — similar to: ${match.ambiguous.join(", ")}. Row skipped for manual review.`,
          });
          continue;
        }
        const prop = match.prop;
        if (user.role === "vp" && prop.areaId !== user.areaId) {
          skipped++;
          continue;
        }
        propertyId = prop.id;
        matchedProps.add(prop.name);
      } else if (user.role !== "admin") {
        // Group-wide rollup rows are portfolio data; only admins store them
        skipped++;
        continue;
      }

      if (rowKind === "stat") {
        const kind = str(r["kind"]) === "score" ? "score" : "choice";
        const { key, label } = questionKeyFor(question);
        const end = pEnd ?? new Date().toISOString().slice(0, 10);
        const distribution: QuestionDistributionEntry[] = Array.isArray(r["distribution"])
          ? (r["distribution"] as Array<Record<string, unknown>>).map((d) => ({
              label: str(d["label"]) ?? "",
              count: numLoose(d["count"]),
              pct: numLoose(d["pct"]),
              pctChange: numLoose(d["pctChange"]),
            }))
          : [];
        const score = kind === "score" ? score5(numLoose(r["score"])) : null;
        if (kind === "score" && score == null) {
          skipped++;
          errors.push({ row: i + 1, message: `No score in "${question}" Total row` });
          continue;
        }
        const { created } = await upsertQuestionStat({
          propertyId,
          questionKey: key,
          questionLabel: label,
          kind,
          periodStart: pStart,
          periodEnd: end,
          score,
          scoreChange: kind === "score" ? numLoose(r["scoreChange"]) : null,
          pct: numLoose(r["pct"]),
          pctChange: numLoose(r["pctChange"]),
          responses:
            numLoose(r["responses"]) != null ? Math.round(numLoose(r["responses"])!) : null,
          responsesChange:
            numLoose(r["responsesChange"]) != null
              ? Math.round(numLoose(r["responsesChange"])!)
              : null,
          distribution,
        });
        if (created) inserted++;
        else updated++;
        if (propertyId != null) {
          const m = metricHotels.get(key) ?? { label, hotels: new Set<number>() };
          m.hotels.add(propertyId);
          metricHotels.set(key, m);
        }
      } else if (rowKind === "comment") {
        const comment = str(r["comment"]);
        if (propertyId == null || !comment) {
          skipped++;
          continue;
        }
        const date = isoDate(r["date"]) ?? pEnd;
        if (!date) {
          skipped++;
          errors.push({ row: i + 1, message: "Comment row has no parseable date" });
          continue;
        }
        const values = {
          propertyId,
          surveyDate: date,
          surveyType: "stay",
          nps: null,
          problemResolution: null,
          cleanliness: null,
          overallSatisfaction: null,
          indicatorScores: {},
          comment,
          sentiment: classifySentiment(comment),
          respondentId: null,
          reservationId: null,
          guestName: str(r["guestName"]),
          roomNumber: str(r["room"]),
          language: str(r["language"])?.toLowerCase() ?? null,
          problemReported: typeof r["problemReported"] === "boolean" ? r["problemReported"] : null,
          isSample: false,
        };
        // Dedupe re-imports: same hotel + date + guest + comment prefix
        const textKey = comment.slice(0, 80);
        const existing = await db
          .select()
          .from(surveysTable)
          .where(
            and(
              eq(surveysTable.propertyId, propertyId),
              eq(surveysTable.surveyDate, date),
            ),
          );
        const match = existing.find(
          (e) =>
            (e.comment ?? "").slice(0, 80) === textKey &&
            (e.guestName ?? "") === (values.guestName ?? ""),
        );
        if (match) {
          await db.update(surveysTable).set(values).where(eq(surveysTable.id, match.id));
          updated++;
          commentsUpdated++;
        } else {
          await db.insert(surveysTable).values(values);
          inserted++;
          commentsInserted++;
        }
      } else {
        skipped++;
        errors.push({ row: i + 1, message: "Unknown row kind" });
      }
    }

    res.json(
      ImportRowsResponse.parse({
        inserted,
        updated,
        skipped,
        propertiesCreated: [],
        propertiesMatched: matchedProps.size,
        errors: errors.slice(0, 80),
        questionSummary: {
          periodStart,
          periodEnd,
          metrics: [...metricHotels.entries()].map(([key, m]) => ({
            key,
            label: m.label,
            hotels: m.hotels.size,
          })),
          commentsInserted,
          commentsUpdated,
          unmatchedHotels: [...unmatched].sort(),
        },
      }),
    );
    return;
  }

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
    if ("ambiguous" in resolved) {
      skipped++;
      errors.push({
        row: i + 1,
        message: `Hotel name "${propertyName}" is ambiguous — similar to: ${resolved.ambiguous.join(", ")}. Row skipped for manual review.`,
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
