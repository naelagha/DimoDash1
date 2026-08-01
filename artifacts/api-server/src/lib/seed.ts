import bcrypt from "bcryptjs";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import {
  db,
  areasTable,
  propertiesTable,
  usersTable,
  surveysTable,
  reviewsTable,
  restaurantsTable,
  griSnapshotsTable,
  qiProjectsTable,
  questionStatsTable,
  channelStatsTable,
  systemFlagsTable,
  type PropertyTargets,
} from "@workspace/db";
import { getAppSettings, getIndicators } from "./dataAccess";
import { classifySentiment } from "./sentiment";
import { logger } from "./logger";

/** Deterministic PRNG so sample data is stable across reseeds. */
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AREAS = [
  { name: "Gulf", vpName: "Amina Al-Rashid" },
  { name: "Levant", vpName: "Karim Haddad" },
  { name: "Europe", vpName: "Elena Rossi" },
];

interface PropSpec {
  name: string;
  area: string;
  quality: number; // 0..1 shifts all scores
  hasWellness: boolean;
  hasMeeting: boolean;
  restaurants: string[];
}

const PROPERTIES: PropSpec[] = [
  { name: "Dimora Doha", area: "Gulf", quality: 0.85, hasWellness: true, hasMeeting: true, restaurants: ["Al Bahri Seafood", "Terrazza Rooftop"] },
  { name: "Dimora Dubai Marina", area: "Gulf", quality: 0.75, hasWellness: false, hasMeeting: true, restaurants: ["Marina Grill"] },
  { name: "Dimora Riyadh", area: "Gulf", quality: 0.6, hasWellness: true, hasMeeting: false, restaurants: [] },
  { name: "Dimora Beirut", area: "Levant", quality: 0.35, hasWellness: false, hasMeeting: false, restaurants: ["Cedar Table"] },
  { name: "Dimora Amman", area: "Levant", quality: 0.65, hasWellness: false, hasMeeting: true, restaurants: [] },
  { name: "Dimora Rome", area: "Europe", quality: 0.8, hasWellness: false, hasMeeting: true, restaurants: ["Osteria Dimora"] },
  { name: "Dimora Vienna", area: "Europe", quality: 0.9, hasWellness: true, hasMeeting: false, restaurants: [] },
  { name: "Dimora Lisbon", area: "Europe", quality: 0.55, hasWellness: false, hasMeeting: false, restaurants: [] },
];

function targetsFor(spec: PropSpec): PropertyTargets {
  // NPS target per hotel; Problem Resolution 4.0 everywhere;
  // Cleanliness target = prior-year achievement; GRI per hotel.
  const indicators: Record<string, number> = {
    colleagueService: 4.5,
    breakfastService: 4.3,
    overallSatisfaction: 4.4,
  };
  if (spec.hasWellness) indicators["wellnessSatisfaction"] = 4.3;
  if (spec.hasMeeting) indicators["meetingSatisfaction"] = 4.3;
  return {
    nps: Math.round(46 + spec.quality * 16), // ~48..61
    problemResolution: 4.0,
    cleanliness: Math.round((4.1 + spec.quality * 0.5) * 10) / 10, // prior-year based
    gri: Math.round(80 + spec.quality * 12),
    indicators,
  };
}

const COMMENT_BANK: Array<{ good: boolean; text: string }> = [
  { good: false, text: "Waited nearly 40 minutes at check-in, the front desk queue was unacceptable for this price point." },
  { good: false, text: "Check in was slow and the reception seemed understaffed on arrival." },
  { good: false, text: "Room was not clean on arrival - dust on surfaces and a stain on the linen. Housekeeping came late." },
  { good: false, text: "Found hair in the bathroom and the towels smelled damp. Cleanliness needs work." },
  { good: false, text: "Breakfast buffet was cold and the restaurant service was painfully slow at dinner." },
  { good: false, text: "The AC was broken the first night and maintenance took hours to respond. The shower had poor water pressure too." },
  { good: false, text: "Very noisy room, thin walls, could hear the elevator all night. Soundproofing is badly needed." },
  { good: false, text: "Wifi kept dropping in the room, impossible to work. Internet only usable in the lobby." },
  { good: false, text: "Overpriced for what you get, the resort fee felt like a hidden charge. Poor value for money." },
  { good: false, text: "Staff at the desk were rude when we asked for a late checkout. Service attitude needs attention." },
  { good: true, text: "Wonderful stay, the staff were friendly and the service was impeccable from arrival to checkout." },
  { good: true, text: "Beautifully clean room, housekeeping was spotless every single day." },
  { good: true, text: "Breakfast was outstanding and the restaurant team remembered our preferences." },
  { good: true, text: "Smooth quick check-in, we were in the room within minutes. Lovely welcome." },
  { good: true, text: "Great value, quiet comfortable room, excellent wifi. Will return." },
];

const CHANNELS = ["Google", "Booking.com", "TripAdvisor", "Expedia"];

/** Names of the seeded placeholder hotels (used to recognize/remove them). */
export const SAMPLE_PROPERTY_NAMES = new Set(
  PROPERTIES.map((p) => p.name.toLowerCase()),
);

async function hasRealDataForProperty(propertyId: number): Promise<boolean> {
  const checks = await Promise.all([
    db.select({ id: surveysTable.id }).from(surveysTable).where(eq(surveysTable.propertyId, propertyId)).limit(1),
    db.select({ id: reviewsTable.id }).from(reviewsTable).where(eq(reviewsTable.propertyId, propertyId)).limit(1),
    db.select({ id: griSnapshotsTable.id }).from(griSnapshotsTable).where(eq(griSnapshotsTable.propertyId, propertyId)).limit(1),
    db.select({ id: qiProjectsTable.id }).from(qiProjectsTable).where(eq(qiProjectsTable.propertyId, propertyId)).limit(1),
  ]);
  return checks.some((rows) => rows.length > 0);
}

/**
 * Remove all sample rows AND the seeded placeholder "Dimora ..." hotels,
 * as long as those hotels hold no real (uploaded) data. Real properties,
 * areas, and users are never touched.
 */
export async function purgeSampleData(): Promise<void> {
  await db.delete(surveysTable).where(eq(surveysTable.isSample, true));
  await db.delete(reviewsTable).where(eq(reviewsTable.isSample, true));
  await db.delete(griSnapshotsTable).where(eq(griSnapshotsTable.isSample, true));
  await db.delete(qiProjectsTable).where(eq(qiProjectsTable.isSample, true));

  const props = await db.select().from(propertiesTable);
  for (const prop of props) {
    if (!SAMPLE_PROPERTY_NAMES.has(prop.name.toLowerCase())) continue;
    // Keep any seeded hotel that has since accumulated real data
    if (await hasRealDataForProperty(prop.id)) continue;
    await db.delete(restaurantsTable).where(eq(restaurantsTable.propertyId, prop.id));
    await db.delete(propertiesTable).where(eq(propertiesTable.id, prop.id));
    logger.info({ property: prop.name }, "Removed seeded placeholder hotel");
  }
}

/**
 * One-time cleanup of legacy placeholder hotels that predate the real
 * ReviewPro "GRI Summary" import (July 2026). Idempotent and name-based:
 * runs on every boot, no-ops once the placeholders are gone or when the
 * PMS-backed target hotel does not exist yet.
 *
 * - Duplicate placeholders are MERGED into the PMS-ID-backed hotel (all
 *   attached surveys/reviews/snapshots/restaurants/QI projects are moved).
 * - Orphaned placeholders with no real counterpart are deleted along with
 *   their placeholder data (cascade).
 */
const PLACEHOLDER_MERGES: Array<{ from: string; toPmsId: string }> = [
  { from: "Beach Rotana Abu Dhabi", toPmsId: "AUHBR" }, // -> Beach Rotana
  { from: "Amwaj Rotana Dubai", toPmsId: "DXBAR" }, // -> Amwaj Rotana
];
const PLACEHOLDER_ORPHANS = [
  "Yas Island Rotana",
  "Centro Yas Island",
  "Media Rotana Dubai",
];

export async function cleanupPlaceholderHotels(): Promise<void> {
  const props = await db.select().from(propertiesTable);
  const byName = new Map(props.map((p) => [p.name.toLowerCase(), p]));
  const byPmsId = new Map(
    props.filter((p) => p.pmsId).map((p) => [p.pmsId!.toUpperCase(), p]),
  );

  for (const { from, toPmsId } of PLACEHOLDER_MERGES) {
    const src = byName.get(from.toLowerCase());
    const dst = byPmsId.get(toPmsId);
    // Only merge when both sides exist and are distinct rows
    if (!src || !dst || src.id === dst.id || src.pmsId) continue;
    await db.update(surveysTable).set({ propertyId: dst.id }).where(eq(surveysTable.propertyId, src.id));
    await db.update(reviewsTable).set({ propertyId: dst.id }).where(eq(reviewsTable.propertyId, src.id));
    await db.update(griSnapshotsTable).set({ propertyId: dst.id }).where(eq(griSnapshotsTable.propertyId, src.id));
    await db.update(restaurantsTable).set({ propertyId: dst.id }).where(eq(restaurantsTable.propertyId, src.id));
    await db.update(qiProjectsTable).set({ propertyId: dst.id }).where(eq(qiProjectsTable.propertyId, src.id));
    if (src.hasRestaurant && !dst.hasRestaurant) {
      await db.update(propertiesTable).set({ hasRestaurant: true }).where(eq(propertiesTable.id, dst.id));
    }
    await db.delete(propertiesTable).where(eq(propertiesTable.id, src.id));
    logger.info({ from: src.name, to: dst.name }, "Merged placeholder hotel into PMS-backed hotel");
  }

  for (const name of PLACEHOLDER_ORPHANS) {
    const prop = byName.get(name.toLowerCase());
    // Never touch a row that has since acquired a real PMS ID
    if (!prop || prop.pmsId) continue;
    await db.delete(propertiesTable).where(eq(propertiesTable.id, prop.id));
    logger.info({ property: prop.name }, "Deleted orphaned placeholder hotel");
  }
}

/**
 * One-time data-quality repair (idempotent):
 * 1. The GRI Summary importer used to create a bogus "Rotana - All Hotels"
 *    hotel from the file's group-total row (PMS ID "-"). Convert its GRI
 *    snapshots into portfolio-wide rollups (propertyId null) and delete the
 *    phantom property. Never touches a row with a real PMS code.
 * 2. Legacy placeholder demo surveys were merged onto Amwaj/Beach Rotana
 *    with isSample=false, so "Clear sample data" missed them. Fingerprint:
 *    no guest name, no comment, no language code, created before Aug 2026
 *    (real imported comments always carry name/comment/language).
 */
export async function cleanupImportArtifacts(): Promise<void> {
  const phantoms = await db
    .select()
    .from(propertiesTable)
    .where(
      and(
        sql`lower(${propertiesTable.name}) ~ '\\mall hotels\\M'`,
        or(isNull(propertiesTable.pmsId), eq(propertiesTable.pmsId, "-")),
      ),
    );
  for (const p of phantoms) {
    // Safety: a phantom created by the importer bug can only carry GRI
    // snapshots. If ANY other data is attached (surveys, reviews,
    // restaurants, QI projects), skip and log for manual review instead
    // of cascading a delete over real records.
    const [s, rv, rs, qi] = await Promise.all([
      db.select({ id: surveysTable.id }).from(surveysTable).where(eq(surveysTable.propertyId, p.id)).limit(1),
      db.select({ id: reviewsTable.id }).from(reviewsTable).where(eq(reviewsTable.propertyId, p.id)).limit(1),
      db.select({ id: restaurantsTable.id }).from(restaurantsTable).where(eq(restaurantsTable.propertyId, p.id)).limit(1),
      db.select({ id: qiProjectsTable.id }).from(qiProjectsTable).where(eq(qiProjectsTable.propertyId, p.id)).limit(1),
    ]);
    if (s.length || rv.length || rs.length || qi.length) {
      logger.warn({ property: p.name }, "Phantom group-total hotel has non-GRI data attached - skipped, review manually");
      continue;
    }
    // Preserve its group totals as portfolio rollups before deleting
    await db
      .update(griSnapshotsTable)
      .set({ propertyId: null })
      .where(eq(griSnapshotsTable.propertyId, p.id));
    await db.delete(propertiesTable).where(eq(propertiesTable.id, p.id));
    logger.info({ property: p.name }, "Removed phantom group-total hotel; kept its GRI as portfolio rollup");
  }

  // Scope strictly to the two hotels the placeholder merge landed on
  // (Amwaj Rotana DXBAR, Beach Rotana AUHBR) so an anonymous score-only
  // survey on any other hotel can never match.
  const mergeTargets = await db
    .select({ id: propertiesTable.id })
    .from(propertiesTable)
    .where(or(eq(propertiesTable.pmsId, "DXBAR"), eq(propertiesTable.pmsId, "AUHBR")));
  const purged = mergeTargets.length
    ? await db
        .delete(surveysTable)
        .where(
          and(
            sql`${surveysTable.propertyId} IN (${sql.join(mergeTargets.map((t) => sql`${t.id}`), sql`, `)})`,
            eq(surveysTable.isSample, false),
            or(isNull(surveysTable.guestName), eq(surveysTable.guestName, "")),
            // NOTE: no comment condition — the fabricated July 30 batch
            // carries canned comment texts but no language code, while every
            // genuine ReviewPro comment import stamps a language. The
            // creation window below is the exact write burst that produced
            // both the 83 score-only placeholders and the 18 canned-comment
            // demo rows (verified against production), so a legitimate
            // anonymous import can never be caught: anything imported from
            // now on has a later created_at, and nothing else was written
            // to these hotels in that window.
            isNull(surveysTable.language),
            sql`${surveysTable.createdAt} >= '2026-07-30T12:00:00Z' AND ${surveysTable.createdAt} < '2026-07-31T23:59:59Z'`,
          ),
        )
        .returning({ id: surveysTable.id })
    : [];
  if (purged.length > 0) {
    logger.info({ count: purged.length }, "Purged legacy placeholder surveys mis-flagged as real data");
  }
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * FULL DATA RESET requested by the Corporate Director of Operations
 * (2026-08-01, live control-room session): wipe all hotel/property data so
 * fresh real exports start from a clean slate. Runs exactly once per
 * environment (guarded by a system_flags marker). Explicitly preserved:
 * users/auth, areas & AVP names, app settings (targets/thresholds/SLA),
 * indicator definitions, column mappings, and all import functionality.
 */
const FULL_RESET_FLAG = "full_data_reset_2026_08_01";

export async function runFullDataResetOnce(): Promise<boolean> {
  const done = await db
    .select({ key: systemFlagsTable.key })
    .from(systemFlagsTable)
    .where(eq(systemFlagsTable.key, FULL_RESET_FLAG))
    .limit(1);
  if (done.length > 0) return true;

  logger.warn("FULL DATA RESET: wiping all hotel/property data (one-time)...");
  // Deleting properties cascades to surveys, reviews, restaurants,
  // gri_snapshots, question_stats, channel_stats, and qi_projects. The
  // explicit deletes below also clear rows NOT tied to a property
  // (portfolio-wide rollups with property_id NULL) and are idempotent.
  const counts: Record<string, number> = {
    channel_stats: (await db.delete(channelStatsTable).returning({ id: channelStatsTable.id })).length,
    question_stats: (await db.delete(questionStatsTable).returning({ id: questionStatsTable.id })).length,
    gri_snapshots: (await db.delete(griSnapshotsTable).returning({ id: griSnapshotsTable.id })).length,
    surveys: (await db.delete(surveysTable).returning({ id: surveysTable.id })).length,
    reviews: (await db.delete(reviewsTable).returning({ id: reviewsTable.id })).length,
    qi_projects: (await db.delete(qiProjectsTable).returning({ id: qiProjectsTable.id })).length,
    restaurants: (await db.delete(restaurantsTable).returning({ id: restaurantsTable.id })).length,
    properties: (await db.delete(propertiesTable).returning({ id: propertiesTable.id })).length,
  };

  await db.insert(systemFlagsTable).values({ key: FULL_RESET_FLAG });
  logger.warn({ deleted: counts }, "FULL DATA RESET complete");
  return true;
}

export async function seedIfEmpty(): Promise<void> {
  const rand = mulberry32(42);

  // One-time full data reset (control-room clean slate). Once it has run,
  // the portfolio stays empty until real exports are uploaded — sample
  // hotels/data must NEVER be re-seeded.
  const resetDone = await runFullDataResetOnce();

  // --- Portfolio structure (idempotent) ---
  let areaRows = await db.select().from(areasTable);
  if (areaRows.length === 0) {
    areaRows = await db.insert(areasTable).values(AREAS).returning();
  }
  const areaByName = new Map(areaRows.map((a) => [a.name, a]));

  let propRows = await db.select().from(propertiesTable);
  const freshInstall = propRows.length === 0 && !resetDone;
  if (propRows.length === 0 && !resetDone) {
    propRows = await db
      .insert(propertiesTable)
      .values(
        PROPERTIES.map((p) => ({
          name: p.name,
          areaId: areaByName.get(p.area)!.id,
        })),
      )
      .returning();
  }
  const specByName = new Map(PROPERTIES.map((p) => [p.name, p]));

  const existingUsers = await db.select().from(usersTable).limit(1);
  if (existingUsers.length === 0) {
    const passwordHash = await bcrypt.hash("dimora2026", 10);
    await db.insert(usersTable).values([
      {
        email: "director@dimora.com",
        passwordHash,
        name: "Corporate Director of Operations",
        role: "admin",
        areaId: null,
      },
      ...areaRows.map((a) => ({
        email: `${a.name.toLowerCase()}.vp@dimora.com`,
        passwordHash,
        name: `${a.vpName} (AVP ${a.name})`,
        role: "vp",
        areaId: a.id,
      })),
    ]);
  }

  await getAppSettings(); // creates default settings/NPS bands row
  await getIndicators(); // seeds the core supporting indicators

  // One-time merge/removal of legacy placeholder hotels (post-real-import)
  await cleanupPlaceholderHotels();

  // One-time repair of import artifacts (phantom group-total hotel,
  // mis-flagged placeholder surveys)
  await cleanupImportArtifacts();

  // --- Purge legacy-format sample data (pre-metric-overhaul rows have no
  // sentiment classification and no GRI snapshots), then reseed fresh ---
  const legacy = await db
    .select({ id: surveysTable.id })
    .from(surveysTable)
    .where(and(eq(surveysTable.isSample, true), isNull(surveysTable.sentiment)))
    .limit(1);
  const sampleSnaps = await db
    .select({ id: griSnapshotsTable.id })
    .from(griSnapshotsTable)
    .where(eq(griSnapshotsTable.isSample, true))
    .limit(1);
  if (legacy.length > 0 && sampleSnaps.length === 0) {
    logger.info("Legacy sample data detected - purging and reseeding...");
    await db.delete(surveysTable).where(eq(surveysTable.isSample, true));
    await db.delete(reviewsTable).where(eq(reviewsTable.isSample, true));
    await db.delete(griSnapshotsTable).where(eq(griSnapshotsTable.isSample, true));
  }

  // --- Self-heal: once real (uploaded) data exists, sample data and the
  // seeded placeholder hotels must never linger or come back ---
  const realSurvey = await db
    .select({ id: surveysTable.id })
    .from(surveysTable)
    .where(eq(surveysTable.isSample, false))
    .limit(1);
  const realReview = await db
    .select({ id: reviewsTable.id })
    .from(reviewsTable)
    .where(eq(reviewsTable.isSample, false))
    .limit(1);
  if (realSurvey.length > 0 || realReview.length > 0) {
    await purgeSampleData();
    return;
  }

  // --- Sample data (only on a fresh install with no surveys yet; a cleared
  // database that still has properties is respected, not re-seeded) ---
  const existingSurveys = await db.select().from(surveysTable).limit(1);
  if (existingSurveys.length > 0) return;
  if (!freshInstall) return;

  logger.info("Seeding DimoDash sample data (ReviewPro model)...");

  // Per-hotel targets + facility flags
  for (const prop of propRows) {
    const spec = specByName.get(prop.name);
    if (!spec) continue;
    await db
      .update(propertiesTable)
      .set({
        targets: targetsFor(spec),
        hasWellness: spec.hasWellness,
        hasMeeting: spec.hasMeeting,
        hasRestaurant: spec.restaurants.length > 0,
      })
      .where(eq(propertiesTable.id, prop.id));
  }

  // Restaurants
  const restaurantIds = new Map<string, number>();
  for (const prop of propRows) {
    const spec = specByName.get(prop.name);
    if (!spec) continue;
    const existing = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.propertyId, prop.id));
    for (const name of spec.restaurants) {
      const found = existing.find((r) => r.name === name);
      if (found) {
        restaurantIds.set(`${prop.id}:${name}`, found.id);
        continue;
      }
      const [created] = await db
        .insert(restaurantsTable)
        .values({ propertyId: prop.id, name })
        .returning();
      restaurantIds.set(`${prop.id}:${name}`, created!.id);
    }
  }

  const today = new Date();
  const surveys: (typeof surveysTable.$inferInsert)[] = [];
  const reviews: (typeof reviewsTable.$inferInsert)[] = [];
  const snapshots: (typeof griSnapshotsTable.$inferInsert)[] = [];
  let respondent = 1000;

  const clamp5 = (v: number) => Math.max(1, Math.min(5, Math.round(v * 10) / 10));

  for (const prop of propRows) {
    const spec = specByName.get(prop.name);
    if (!spec) continue;
    const q = spec.quality;

    for (let day = 180; day >= 0; day--) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - day);
      const dateStr = fmt(d);
      // gentle improvement for strong hotels, decline for weak ones
      const drift = ((180 - day) / 180) * (q - 0.5) * 0.2;
      const base = 0.42 + q * 0.5 + drift; // 0..1 quality factor for the day
      const noise = () => (rand() - 0.5) * 0.9;
      const s5 = (offset = 0) => clamp5(3.1 + base * 1.8 + offset + noise());

      // Stay surveys (~1-2/day)
      const surveysToday = rand() < 0.75 ? 1 : rand() < 0.4 ? 2 : 0;
      for (let i = 0; i < surveysToday; i++) {
        // Mix of promoters/passives/detractors so per-hotel NPS lands
        // in a realistic 15-70 range instead of pinned extremes
        const nps = Math.max(
          0,
          Math.min(10, Math.round(6.2 + base * 3.4 + (rand() - 0.5) * 4.6)),
        );
        const bad = nps <= 6;
        const comment =
          rand() < (bad ? 0.85 : 0.4)
            ? COMMENT_BANK.filter((c) => c.good !== bad)[
                Math.floor(rand() * (bad ? 10 : 5))
              ]?.text ?? null
            : null;
        surveys.push({
          propertyId: prop.id,
          surveyDate: dateStr,
          surveyType: "stay",
          nps,
          problemResolution: rand() < 0.55 ? s5(-0.25) : null,
          cleanliness: s5(0.15),
          overallSatisfaction: s5(0.05),
          indicatorScores: {
            colleagueService: s5(0.2),
            breakfastService: s5(-0.15),
          },
          comment,
          sentiment: classifySentiment(comment, { nps }),
          respondentId: `SMPL-${respondent++}`,
          isSample: true,
        });
      }

      // Wellness / meeting surveys for flagged hotels (~2/week)
      for (const type of ["wellness", "meeting"] as const) {
        const flagged = type === "wellness" ? spec.hasWellness : spec.hasMeeting;
        if (!flagged || rand() >= 0.3) continue;
        const sat = s5(type === "wellness" ? 0.25 : 0.1);
        const comment =
          rand() < 0.25
            ? COMMENT_BANK.filter((c) => c.good === sat >= 3.5)[
                Math.floor(rand() * 5)
              ]?.text ?? null
            : null;
        surveys.push({
          propertyId: prop.id,
          surveyDate: dateStr,
          surveyType: type,
          nps: null,
          overallSatisfaction: sat,
          indicatorScores: {},
          comment,
          sentiment: classifySentiment(comment, { rating: sat }),
          respondentId: `SMPL-${respondent++}`,
          isSample: true,
        });
      }

      // OTA reviews (~1 every 2 days); some tied to restaurants
      if (rand() < 0.45) {
        const restKeys = spec.restaurants;
        const forRestaurant = restKeys.length > 0 && rand() < 0.25;
        const restName = forRestaurant
          ? restKeys[Math.floor(rand() * restKeys.length)]!
          : null;
        const rating = Math.max(
          1,
          Math.min(5, Math.round(base * 5.4 + (rand() - 0.5) * 2.4)),
        );
        const badReview = rating <= 3;
        const pool = COMMENT_BANK.filter((c) => c.good !== badReview);
        const text = pool[Math.floor(rand() * pool.length)]!.text;
        const responded = rand() < 0.55 + q * 0.3;
        const respDate = new Date(d);
        respDate.setUTCDate(respDate.getUTCDate() + 1 + Math.floor(rand() * 5));
        reviews.push({
          propertyId: prop.id,
          restaurantId: restName
            ? restaurantIds.get(`${prop.id}:${restName}`) ?? null
            : null,
          reviewDate: dateStr,
          channel: CHANNELS[Math.floor(rand() * CHANNELS.length)]!,
          rating,
          reviewText: text,
          sentiment: classifySentiment(text, { rating }),
          responded,
          respondedDate: responded ? fmt(respDate) : null,
          isSample: true,
        });
      }

      // Weekly GRI snapshots (hotel + each restaurant)
      if (day % 7 === 0) {
        const gri = Math.max(
          55,
          Math.min(98, Math.round((72 + base * 26 + (rand() - 0.5) * 4) * 10) / 10),
        );
        snapshots.push({
          propertyId: prop.id,
          restaurantId: null,
          snapshotDate: dateStr,
          gri,
          isSample: true,
        });
        for (const restName of spec.restaurants) {
          const rGri = Math.max(
            50,
            Math.min(98, Math.round((66 + base * 28 + (rand() - 0.5) * 8) * 10) / 10),
          );
          snapshots.push({
            propertyId: prop.id,
            restaurantId: restaurantIds.get(`${prop.id}:${restName}`)!,
            snapshotDate: dateStr,
            gri: rGri,
            isSample: true,
          });
        }
      }
    }
  }

  for (let i = 0; i < surveys.length; i += 500) {
    await db.insert(surveysTable).values(surveys.slice(i, i + 500));
  }
  for (let i = 0; i < reviews.length; i += 500) {
    await db.insert(reviewsTable).values(reviews.slice(i, i + 500));
  }
  for (let i = 0; i < snapshots.length; i += 500) {
    await db.insert(griSnapshotsTable).values(snapshots.slice(i, i + 500));
  }

  // --- Sample DMAIC quality-improvement projects ---
  const propByName = new Map(propRows.map((p) => [p.name, p]));
  const beirut = propByName.get("Dimora Beirut");
  const riyadh = propByName.get("Dimora Riyadh");
  const lisbon = propByName.get("Dimora Lisbon");
  const existingQi = await db.select().from(qiProjectsTable).limit(1);
  if (existingQi.length === 0 && beirut && riyadh && lisbon) {
    await db.insert(qiProjectsTable).values([
      {
        propertyId: beirut.id,
        metricKey: "nps",
        title: "Lift Beirut NPS out of the red band",
        phase: "analyze",
        status: "at_risk",
        ownerName: "Layla Khoury (Hotel Manager)",
        sponsor: "Karim Haddad (AVP Levant)",
        baseline: 31,
        target: 50,
        isSample: true,
        define: {
          problemStatement:
            "Dimora Beirut NPS has averaged 31 over the last quarter, well below the on-target band (50). Detractors cite slow check-in and room cleanliness, and the hotel ranks last in the portfolio.",
          scopeIn: "Front office arrival experience and housekeeping room readiness for all transient guests.",
          scopeOut: "Group/MICE business, F&B outlets, pricing.",
          goal: "Reach NPS ≥ 50 (on-target band) within 90 days and hold it for 4 consecutive weeks.",
          sipoc: {
            suppliers: "Reservations, OTA partners, housekeeping supplies vendor",
            inputs: "Arrival lists, room status data, staffing rosters",
            process: "Guest books → pre-arrival prep → check-in → room delivery → stay → survey",
            outputs: "Ready rooms at arrival, sub-5-minute check-in, clean rooms",
            customers: "Transient leisure and business guests",
          },
          team: ["Front Office Manager", "Executive Housekeeper", "Quality Champion"],
        },
        measure: {
          baselineNote:
            "Baseline NPS 31 (last 90 days, 118 stay surveys). Check-in mentions appear in 41% of detractor comments; cleanliness in 33%.",
          dataCollectionPlan:
            "Daily NPS from ReviewPro stay surveys; weekly check-in queue time sampling at peak (18:00-21:00); housekeeping inspection scores per floor.",
          operationalDefinitions:
            "Check-in time = queue join to key handover. Room ready = passed 20-point inspection before 15:00.",
        },
        analyze: {
          fiveWhys: [
            "Why is NPS low? Detractors cite long check-in waits and rooms not ready.",
            "Why are check-ins slow? Only 2 of 4 desk stations staffed at evening peak.",
            "Why understaffed? Shift plan follows a fixed template, not arrival forecasts.",
            "Why fixed template? No process links reservations forecast to rostering.",
            "Why no link? Front office and HR plan rosters in separate tools with no handoff.",
          ],
          fishbone: {
            people: "Evening shift understaffed; new hires not fully trained on PMS",
            process: "No forecast-based rostering; room inspections start too late",
            equipment: "One kiosk out of order for 6 weeks",
            environment: "Lobby layout funnels all guests to one queue",
          },
          rootCauses: [
            "Rostering ignores arrival forecast peaks",
            "Housekeeping inspection cycle starts after 14:00, so late rooms cascade",
          ],
        },
        improve: {
          countermeasures: [
            { action: "Forecast-based evening rostering (4 desks at peak)", owner: "Front Office Manager", dueDate: "2026-08-15", status: "in_progress", expectedImpact: "Cut average peak check-in from 18 to 6 minutes" },
            { action: "Shift housekeeping inspections to rolling 10:00 start", owner: "Executive Housekeeper", dueDate: "2026-08-08", status: "in_progress", expectedImpact: "95% of rooms ready by 15:00" },
            { action: "Repair kiosk and add mobile check-in for loyalty guests", owner: "IT Coordinator", dueDate: "2026-08-30", status: "open", expectedImpact: "Divert 20% of arrivals from the desk" },
          ],
          pilot: "Two-week pilot on floors 3-5 starting 2026-08-01; compare inspection pass rate and check-in times vs floors 6-8.",
        },
        control: {},
      },
      {
        propertyId: riyadh.id,
        metricKey: "cleanliness",
        title: "Riyadh cleanliness back to prior-year standard",
        phase: "define",
        status: "on_track",
        ownerName: "Fahad Al-Otaibi (Exec Housekeeper)",
        sponsor: "Amina Al-Rashid (AVP Gulf)",
        baseline: 3.9,
        target: 4.4,
        isSample: true,
        define: {
          problemStatement:
            "Cleanliness & Hygiene has slipped to 3.9 against the prior-year target of 4.4, with recurring detractor comments about bathroom readiness.",
          goal: "Restore Cleanliness & Hygiene to ≥ 4.4 within one quarter.",
        },
        measure: {},
        analyze: {},
        improve: {},
        control: {},
      },
      {
        propertyId: lisbon.id,
        metricKey: "gri",
        title: "Hold Lisbon GRI above target after OTA response overhaul",
        phase: "control",
        status: "on_track",
        ownerName: "Sofia Pereira (GM)",
        sponsor: "Elena Rossi (AVP Europe)",
        baseline: 82,
        target: 87,
        isSample: true,
        define: {
          problemStatement:
            "Lisbon GRI sat 5 points below target driven by unanswered negative OTA reviews and outdated listing content.",
          goal: "Reach and hold GRI ≥ 87 for 8 consecutive weeks.",
        },
        measure: {
          baselineNote: "Baseline GRI 82; OTA response rate 38%; median response time 96h.",
        },
        analyze: {
          rootCauses: [
            "No owner for OTA responses — replies happened ad hoc",
            "Listing photos and amenity content 3+ years old on two channels",
          ],
        },
        improve: {
          countermeasures: [
            { action: "Daily 30-min OTA response block owned by duty manager", owner: "Duty Managers", dueDate: "2026-06-01", status: "done", expectedImpact: "Response rate > 90% within 48h" },
            { action: "Refresh listing content on Booking.com and Expedia", owner: "Marketing", dueDate: "2026-06-15", status: "done", expectedImpact: "+0.2 channel rating uplift" },
          ],
        },
        control: {
          controlPlan:
            "Weekly GRI review in ops meeting; response-rate KPI on duty manager scorecard; alert if GRI dips below 85 for two consecutive weeks.",
          sop: "OTA Response SOP v2 published to front office handbook.",
          monitoringCadence: "weekly",
        },
      },
    ]);
  }

  logger.info(
    { surveys: surveys.length, reviews: reviews.length, snapshots: snapshots.length },
    "Sample data seeded",
  );
}
