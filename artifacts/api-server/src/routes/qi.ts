import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  qiProjectsTable,
  propertiesTable,
  areasTable,
  type QiProject,
} from "@workspace/db";
import {
  ListQiProjectsResponse,
  CreateQiProjectBody,
  CreateQiProjectResponse,
  GetQiProjectParams,
  GetQiProjectResponse,
  UpdateQiProjectParams,
  UpdateQiProjectBody,
  UpdateQiProjectResponse,
  DeleteQiProjectParams,
  GetQiControlChartParams,
  GetQiControlChartResponse,
} from "@workspace/api-zod";
import { requireAuth, currentUser, type AuthedUser } from "../middlewares/auth";
import {
  getAppSettings,
  getIndicators,
  hotelGriInRange,
  latestQuestionStatByProperty,
  surveysInRange,
} from "../lib/dataAccess";
import { getPeriodRange } from "../lib/period";
import {
  cleanlinessOf,
  griOf,
  griSeriesValue,
  indicatorAvgOf,
  npsOf,
  problemResolutionOf,
  round1,
} from "../lib/metrics";

const router: IRouter = Router();

async function metricLabelOf(metricKey: string): Promise<string> {
  if (metricKey === "nps") return "NPS";
  if (metricKey === "problemResolution") return "Problem Resolution";
  if (metricKey === "cleanliness") return "Cleanliness & Hygiene";
  if (metricKey === "gri") return "Global Review Index";
  if (metricKey.startsWith("indicator:")) {
    const key = metricKey.slice("indicator:".length);
    const inds = await getIndicators();
    return inds.find((i) => i.key === key)?.label ?? key;
  }
  return metricKey;
}

function scaleOf(metricKey: string): "nps" | "five" | "gri" {
  if (metricKey === "nps") return "nps";
  if (metricKey === "gri") return "gri";
  return "five";
}

/** Current metric value for a property over the active reporting period. */
async function currentMetricValue(
  propertyId: number,
  metricKey: string,
): Promise<number | null> {
  const settings = await getAppSettings();
  const range = getPeriodRange(settings.reportingPeriod);
  if (metricKey === "gri") {
    const snaps = await hotelGriInRange([propertyId], range.start, range.end);
    return round1(griOf(snaps));
  }
  const surveys = await surveysInRange([propertyId], range.start, range.end);
  if (metricKey === "nps") return round1(npsOf(surveys));
  if (metricKey === "problemResolution") {
    // Imported per-hotel aggregate takes precedence over survey mean
    const stats = await latestQuestionStatByProperty(
      [propertyId],
      "problemResolution",
      range.start,
      range.end,
    );
    return round1(stats.get(propertyId)?.score ?? problemResolutionOf(surveys));
  }
  if (metricKey === "cleanliness") return round1(cleanlinessOf(surveys));
  if (metricKey.startsWith("indicator:"))
    return round1(indicatorAvgOf(surveys, metricKey.slice("indicator:".length)));
  return null;
}

function defaultTargetFor(
  metricKey: string,
  targets: {
    nps: number;
    problemResolution: number;
    cleanliness: number;
    gri: number;
    indicators: Record<string, number>;
  },
): number | null {
  if (metricKey === "nps") return targets.nps;
  if (metricKey === "problemResolution") return targets.problemResolution;
  if (metricKey === "cleanliness") return targets.cleanliness;
  if (metricKey === "gri") return targets.gri;
  if (metricKey.startsWith("indicator:"))
    return targets.indicators[metricKey.slice("indicator:".length)] ?? 4.2;
  return null;
}

interface ProjectRow {
  project: QiProject;
  propertyName: string;
  areaId: number;
  areaName: string;
}

async function loadProject(
  id: number,
  user: AuthedUser,
): Promise<ProjectRow | null> {
  const rows = await db
    .select({
      project: qiProjectsTable,
      propertyName: propertiesTable.name,
      areaId: propertiesTable.areaId,
      areaName: areasTable.name,
    })
    .from(qiProjectsTable)
    .innerJoin(propertiesTable, eq(qiProjectsTable.propertyId, propertiesTable.id))
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id))
    .where(eq(qiProjectsTable.id, id));
  const row = rows[0];
  if (!row) return null;
  if (user.role === "vp" && row.areaId !== user.areaId) return null;
  return row;
}

async function toSummary(row: ProjectRow) {
  const p = row.project;
  const currentValue = await currentMetricValue(p.propertyId, p.metricKey);
  return {
    id: p.id,
    title: p.title,
    propertyId: p.propertyId,
    propertyName: row.propertyName,
    areaId: row.areaId,
    areaName: row.areaName,
    metricKey: p.metricKey,
    metricLabel: await metricLabelOf(p.metricKey),
    phase: p.phase,
    status: p.status,
    ownerName: p.ownerName,
    baseline: p.baseline,
    target: p.target,
    currentValue,
    atTarget:
      currentValue == null || p.target == null ? null : currentValue >= p.target,
    isSample: p.isSample,
    updatedAt: p.updatedAt.toISOString(),
  };
}

async function toFull(row: ProjectRow) {
  const summary = await toSummary(row);
  const p = row.project;
  return {
    ...summary,
    sponsor: p.sponsor,
    define: p.define,
    measure: p.measure,
    analyze: p.analyze,
    improve: p.improve,
    control: p.control,
  };
}

router.get("/qi/projects", requireAuth, async (_req, res): Promise<void> => {
  const user = currentUser(res);
  const rows = await db
    .select({
      project: qiProjectsTable,
      propertyName: propertiesTable.name,
      areaId: propertiesTable.areaId,
      areaName: areasTable.name,
    })
    .from(qiProjectsTable)
    .innerJoin(propertiesTable, eq(qiProjectsTable.propertyId, propertiesTable.id))
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id));
  const visible = rows.filter(
    (r) => user.role !== "vp" || r.areaId === user.areaId,
  );
  const out = await Promise.all(visible.map(toSummary));
  out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json(ListQiProjectsResponse.parse(out));
});

router.post("/qi/projects", requireAuth, async (req, res): Promise<void> => {
  const parsed = CreateQiProjectBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const user = currentUser(res);
  const propRows = await db
    .select()
    .from(propertiesTable)
    .where(eq(propertiesTable.id, parsed.data.propertyId));
  const prop = propRows[0];
  if (!prop || (user.role === "vp" && prop.areaId !== user.areaId)) {
    res.status(404).json({ message: "Property not found" });
    return;
  }
  const baseline = await currentMetricValue(prop.id, parsed.data.metricKey);
  const target =
    parsed.data.target ?? defaultTargetFor(parsed.data.metricKey, prop.targets);
  const [created] = await db
    .insert(qiProjectsTable)
    .values({
      propertyId: prop.id,
      metricKey: parsed.data.metricKey,
      title: parsed.data.title,
      ownerName: parsed.data.ownerName ?? "",
      sponsor: parsed.data.sponsor ?? "",
      baseline,
      target,
    })
    .returning();
  const row = await loadProject(created!.id, user);
  res.status(201).json(CreateQiProjectResponse.parse(await toFull(row!)));
});

router.get("/qi/projects/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetQiProjectParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const row = await loadProject(params.data.id, currentUser(res));
  if (!row) {
    res.status(404).json({ message: "Project not found" });
    return;
  }
  res.json(GetQiProjectResponse.parse(await toFull(row)));
});

router.patch(
  "/qi/projects/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = UpdateQiProjectParams.safeParse(req.params);
    const body = UpdateQiProjectBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "Invalid request" });
      return;
    }
    const user = currentUser(res);
    const row = await loadProject(params.data.id, user);
    if (!row) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    const d = body.data;
    const patch: Partial<QiProject> = {};
    if (d.title !== undefined) patch.title = d.title;
    if (d.phase !== undefined) patch.phase = d.phase;
    if (d.status !== undefined) patch.status = d.status;
    if (d.ownerName !== undefined) patch.ownerName = d.ownerName;
    if (d.sponsor !== undefined) patch.sponsor = d.sponsor;
    if (d.baseline !== undefined) patch.baseline = d.baseline;
    if (d.target !== undefined) patch.target = d.target;
    if (d.define !== undefined) patch.define = d.define;
    if (d.measure !== undefined) patch.measure = d.measure;
    if (d.analyze !== undefined) patch.analyze = d.analyze;
    if (d.improve !== undefined) patch.improve = d.improve;
    if (d.control !== undefined) patch.control = d.control;
    await db
      .update(qiProjectsTable)
      .set(patch)
      .where(eq(qiProjectsTable.id, row.project.id));
    const updated = await loadProject(row.project.id, user);
    res.json(UpdateQiProjectResponse.parse(await toFull(updated!)));
  },
);

router.delete(
  "/qi/projects/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DeleteQiProjectParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const row = await loadProject(params.data.id, currentUser(res));
    if (!row) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    await db.delete(qiProjectsTable).where(eq(qiProjectsTable.id, row.project.id));
    res.json({ message: "Project deleted" });
  },
);

router.get(
  "/qi/projects/:id/control-chart",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetQiControlChartParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const row = await loadProject(params.data.id, currentUser(res));
    if (!row) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    const p = row.project;

    // Weekly points over the last 12 weeks
    const end = new Date();
    const points: Array<{ date: string; value: number | null }> = [];
    for (let w = 11; w >= 0; w--) {
      const weekEnd = new Date(end);
      weekEnd.setUTCDate(weekEnd.getUTCDate() - w * 7);
      const weekStart = new Date(weekEnd);
      weekStart.setUTCDate(weekStart.getUTCDate() - 6);
      const startStr = weekStart.toISOString().slice(0, 10);
      const endStr = weekEnd.toISOString().slice(0, 10);
      let value: number | null = null;
      if (p.metricKey === "gri") {
        const snaps = await hotelGriInRange([p.propertyId], startStr, endStr);
        value = round1(griSeriesValue(snaps));
      } else {
        const surveys = await surveysInRange([p.propertyId], startStr, endStr);
        if (p.metricKey === "nps") value = round1(npsOf(surveys));
        else if (p.metricKey === "problemResolution") {
          const stats = await latestQuestionStatByProperty(
            [p.propertyId],
            "problemResolution",
            startStr,
            endStr,
          );
          value = round1(
            stats.get(p.propertyId)?.score ?? problemResolutionOf(surveys),
          );
        }
        else if (p.metricKey === "cleanliness")
          value = round1(cleanlinessOf(surveys));
        else if (p.metricKey.startsWith("indicator:"))
          value = round1(
            indicatorAvgOf(surveys, p.metricKey.slice("indicator:".length)),
          );
      }
      points.push({ date: endStr, value });
    }

    res.json(
      GetQiControlChartResponse.parse({
        metricKey: p.metricKey,
        metricLabel: await metricLabelOf(p.metricKey),
        scale: scaleOf(p.metricKey),
        target: p.target,
        baseline: p.baseline,
        points,
      }),
    );
  },
);

export default router;
