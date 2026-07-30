import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  reviewsTable,
  surveysTable,
  propertiesTable,
  areasTable,
  type Review,
  type Survey,
} from "@workspace/db";
import {
  GetResponsesAnalyticsResponse,
  DraftResponseParams,
  DraftResponseBody,
  DraftResponseResponse,
  UpdateQueueItemParams,
  UpdateQueueItemBody,
} from "@workspace/api-zod";
import { requireAuth, currentUser, type AuthedUser } from "../middlewares/auth";
import {
  getAppSettings,
  parseAreaQuery,
  reviewsInRange,
  scopedProperties,
  surveysInRange,
} from "../lib/dataAccess";
import { getPeriodRange } from "../lib/period";
import { round1 } from "../lib/metrics";
import { primaryTheme, themeLabel } from "../lib/themes";
import { aiDraft, templateDraft, type DraftContext } from "../lib/drafts";

const router: IRouter = Router();

/**
 * Queue ids must be stable across surveys and reviews. Encode:
 * reviews => id * 2, surveys => id * 2 + 1
 */
function encodeId(sourceType: "survey" | "review", id: number): number {
  return sourceType === "review" ? id * 2 : id * 2 + 1;
}
function decodeId(qid: number): { sourceType: "survey" | "review"; id: number } {
  return qid % 2 === 0
    ? { sourceType: "review", id: qid / 2 }
    : { sourceType: "survey", id: (qid - 1) / 2 };
}

function summaryOf(text: string | null): string {
  const theme = themeLabel(primaryTheme(text));
  if (theme) return theme;
  const t = (text ?? "").trim();
  return t.length > 60 ? `${t.slice(0, 57)}...` : t || "Guest feedback";
}

function reviewToQueueItem(r: Review, propertyId: number, propertyName: string) {
  return {
    id: encodeId("review", r.id),
    sourceType: "review" as const,
    propertyId,
    propertyName,
    date: r.reviewDate,
    severity: r.rating <= 2 ? ("high" as const) : ("medium" as const),
    summary: summaryOf(r.reviewText),
    text: r.reviewText ?? "",
    sentiment: r.sentiment,
    channel: r.channel,
    rating: r.rating,
    nps: null,
    status: r.recoveryStatus as "open" | "responded",
    owner: r.recoveryOwner,
    draft: r.recoveryDraft,
  };
}

function surveyToQueueItem(s: Survey, propertyId: number, propertyName: string) {
  return {
    id: encodeId("survey", s.id),
    sourceType: "survey" as const,
    propertyId,
    propertyName,
    date: s.surveyDate,
    severity: s.nps != null && s.nps <= 3 ? ("high" as const) : ("medium" as const),
    summary: summaryOf(s.comment),
    text: s.comment ?? "",
    sentiment: s.sentiment,
    channel: null,
    rating: null,
    nps: s.nps,
    status: s.recoveryStatus as "open" | "responded",
    owner: s.recoveryOwner,
    draft: s.recoveryDraft,
  };
}

router.get(
  "/analytics/responses",
  requireAuth,
  async (req, res): Promise<void> => {
    const user = currentUser(res);
    const settings = await getAppSettings();
    const range = getPeriodRange(settings.reportingPeriod);
    const props = await scopedProperties(user, parseAreaQuery(req.query["areaId"]));
    const byId = new Map(props.map((p) => [p.id, p]));
    const ids = props.map((p) => p.id);
    const [surveys, reviews] = await Promise.all([
      surveysInRange(ids, range.start, range.end),
      reviewsInRange(ids, range.start, range.end),
    ]);

    const eligible = reviews.filter((r) => r.rating <= 3);
    const responseRate =
      eligible.length === 0
        ? 100
        : (eligible.filter((r) => r.responded).length / eligible.length) * 100;

    const hours = reviews
      .filter((r) => r.responded && r.respondedDate)
      .map(
        (r) =>
          (Date.parse(r.respondedDate!) - Date.parse(r.reviewDate)) / 3600000,
      )
      .filter((h) => h >= 0)
      .sort((a, b) => a - b);
    const medianResponseHours =
      hours.length === 0 ? 0 : hours[Math.floor(hours.length / 2)]!;

    const queue = [
      ...eligible
        .filter((r) => (r.reviewText ?? "").length > 0)
        .map((r) => {
          const p = byId.get(r.propertyId)!;
          return reviewToQueueItem(r, p.id, p.name);
        }),
      ...surveys
        .filter(
          (s) => s.nps != null && s.nps <= 6 && (s.comment ?? "").length > 0,
        )
        .map((s) => {
          const p = byId.get(s.propertyId)!;
          return surveyToQueueItem(s, p.id, p.name);
        }),
    ].sort((a, b) => {
      if (a.status !== b.status) return a.status === "open" ? -1 : 1;
      return b.date.localeCompare(a.date);
    });

    res.json(
      GetResponsesAnalyticsResponse.parse({
        responseRate: round1(responseRate) ?? 0,
        medianResponseHours: round1(medianResponseHours) ?? 0,
        slaHours: settings.targets.responseSlaHours,
        queue: queue.slice(0, 100),
      }),
    );
  },
);

async function loadQueueSource(
  qid: number,
  user: AuthedUser,
): Promise<
  | { sourceType: "review"; review: Review; propertyId: number; propertyName: string }
  | { sourceType: "survey"; survey: Survey; propertyId: number; propertyName: string }
  | null
> {
  const { sourceType, id } = decodeId(qid);
  if (sourceType === "review") {
    const rows = await db
      .select({ review: reviewsTable, property: propertiesTable })
      .from(reviewsTable)
      .innerJoin(propertiesTable, eq(reviewsTable.propertyId, propertiesTable.id))
      .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id))
      .where(eq(reviewsTable.id, id));
    const row = rows[0];
    if (!row) return null;
    if (user.role === "vp" && row.property.areaId !== user.areaId) return null;
    return {
      sourceType,
      review: row.review,
      propertyId: row.property.id,
      propertyName: row.property.name,
    };
  }
  const rows = await db
    .select({ survey: surveysTable, property: propertiesTable })
    .from(surveysTable)
    .innerJoin(propertiesTable, eq(surveysTable.propertyId, propertiesTable.id))
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id))
    .where(eq(surveysTable.id, id));
  const row = rows[0];
  if (!row) return null;
  if (user.role === "vp" && row.property.areaId !== user.areaId) return null;
  return {
    sourceType,
    survey: row.survey,
    propertyId: row.property.id,
    propertyName: row.property.name,
  };
}

router.post("/queue/:id/draft", requireAuth, async (req, res): Promise<void> => {
  const params = DraftResponseParams.safeParse(req.params);
  const body = DraftResponseBody.safeParse(req.body ?? {});
  if (!params.success) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const user = currentUser(res);
  const source = await loadQueueSource(params.data.id, user);
  if (!source) {
    res.status(404).json({ message: "Queue item not found" });
    return;
  }
  const regenerate = body.success
    ? Boolean((body.data as { tone?: string }).tone)
    : false;

  const ctx: DraftContext =
    source.sourceType === "review"
      ? {
          sourceType: "review",
          channel: source.review.channel,
          propertyName: source.propertyName,
          rating: source.review.rating,
          nps: null,
          text: source.review.reviewText ?? "",
          detectedTheme: primaryTheme(source.review.reviewText),
          variant: regenerate,
        }
      : {
          sourceType: "survey",
          channel: null,
          propertyName: source.propertyName,
          rating: null,
          nps: source.survey.nps,
          text: source.survey.comment ?? "",
          detectedTheme: primaryTheme(source.survey.comment),
          variant: regenerate,
        };

  const ai = await aiDraft(ctx);
  const draft = ai ?? templateDraft(ctx);
  const generatedBy = ai ? "ai" : "template";

  if (source.sourceType === "review") {
    await db
      .update(reviewsTable)
      .set({ recoveryDraft: draft })
      .where(eq(reviewsTable.id, source.review.id));
  } else {
    await db
      .update(surveysTable)
      .set({ recoveryDraft: draft })
      .where(eq(surveysTable.id, source.survey.id));
  }

  res.json(DraftResponseResponse.parse({ draft, generatedBy }));
});

router.patch("/queue/:id", requireAuth, async (req, res): Promise<void> => {
  const params = UpdateQueueItemParams.safeParse(req.params);
  const body = UpdateQueueItemBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ message: "Invalid request" });
    return;
  }
  const user = currentUser(res);
  const source = await loadQueueSource(params.data.id, user);
  if (!source) {
    res.status(404).json({ message: "Queue item not found" });
    return;
  }
  const patch: Record<string, unknown> = {};
  if (body.data.status !== undefined) patch["recoveryStatus"] = body.data.status;
  if (body.data.owner !== undefined) patch["recoveryOwner"] = body.data.owner;
  if (body.data.draft !== undefined) patch["recoveryDraft"] = body.data.draft;

  if (source.sourceType === "review") {
    const extra: Partial<Review> = {};
    if (body.data.status === "responded") {
      extra.responded = true;
      extra.respondedDate = new Date().toISOString().slice(0, 10);
    }
    await db
      .update(reviewsTable)
      .set({ ...patch, ...extra })
      .where(eq(reviewsTable.id, source.review.id));
  } else {
    await db
      .update(surveysTable)
      .set(patch)
      .where(eq(surveysTable.id, source.survey.id));
  }
  res.json({ message: "Queue item updated" });
});

export default router;
