import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, appSettingsTable, columnMappingsTable } from "@workspace/db";
import {
  GetSettingsResponse,
  UpdateSettingsBody,
  UpdateSettingsResponse,
  GetMappingParams,
  GetMappingResponse,
  SaveMappingParams,
  SaveMappingBody,
  SaveMappingResponse,
} from "@workspace/api-zod";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import { getAppSettings } from "../lib/dataAccess";

const router: IRouter = Router();

router.get("/settings", requireAuth, async (_req, res): Promise<void> => {
  const settings = await getAppSettings();
  res.json(
    GetSettingsResponse.parse({
      targets: settings.targets,
      reportingPeriod: settings.reportingPeriod,
    }),
  );
});

router.put("/settings", requireAdmin, async (req, res): Promise<void> => {
  const parsed = UpdateSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const current = await getAppSettings();
  const [updated] = await db
    .update(appSettingsTable)
    .set({
      targets: parsed.data.targets ?? current.targets,
      reportingPeriod: parsed.data.reportingPeriod ?? current.reportingPeriod,
    })
    .where(eq(appSettingsTable.id, current.id))
    .returning();
  res.json(
    UpdateSettingsResponse.parse({
      targets: updated!.targets,
      reportingPeriod: updated!.reportingPeriod,
    }),
  );
});

router.get(
  "/mappings/:feedType",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetMappingParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid feed type" });
      return;
    }
    const [row] = await db
      .select()
      .from(columnMappingsTable)
      .where(eq(columnMappingsTable.feedType, params.data.feedType));
    res.json(
      GetMappingResponse.parse({
        feedType: params.data.feedType,
        mapping: row?.mapping ?? {},
      }),
    );
  },
);

router.put(
  "/mappings/:feedType",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = SaveMappingParams.safeParse(req.params);
    const body = SaveMappingBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "Invalid request" });
      return;
    }
    const [row] = await db
      .insert(columnMappingsTable)
      .values({ feedType: params.data.feedType, mapping: body.data.mapping })
      .onConflictDoUpdate({
        target: columnMappingsTable.feedType,
        set: { mapping: body.data.mapping },
      })
      .returning();
    res.json(
      SaveMappingResponse.parse({
        feedType: row!.feedType,
        mapping: row!.mapping,
      }),
    );
  },
);

export default router;
