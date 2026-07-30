import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import {
  db,
  areasTable,
  propertiesTable,
  restaurantsTable,
  indicatorsTable,
  DEFAULT_PROPERTY_TARGETS,
} from "@workspace/db";
import {
  ListAreasResponse,
  CreateAreaBody,
  CreateAreaResponse,
  UpdateAreaParams,
  UpdateAreaBody,
  UpdateAreaResponse,
  DeleteAreaParams,
  ListPropertiesResponse,
  CreatePropertyBody,
  CreatePropertyResponse,
  UpdatePropertyParams,
  UpdatePropertyBody,
  UpdatePropertyResponse,
  DeletePropertyParams,
  ListRestaurantsResponse,
  CreateRestaurantBody,
  CreateRestaurantResponse,
  UpdateRestaurantParams,
  UpdateRestaurantBody,
  UpdateRestaurantResponse,
  DeleteRestaurantParams,
  ListIndicatorsResponse,
  CreateIndicatorBody,
  CreateIndicatorResponse,
  UpdateIndicatorParams,
  UpdateIndicatorBody,
  UpdateIndicatorResponse,
  DeleteIndicatorParams,
} from "@workspace/api-zod";
import { requireAuth, requireAdmin, currentUser } from "../middlewares/auth";
import { getIndicators } from "../lib/dataAccess";

const router: IRouter = Router();

router.get("/areas", requireAuth, async (_req, res): Promise<void> => {
  const user = currentUser(res);
  const rows = await db
    .select({
      id: areasTable.id,
      name: areasTable.name,
      vpName: areasTable.vpName,
      propertyCount: sql<number>`count(${propertiesTable.id})::int`,
    })
    .from(areasTable)
    .leftJoin(propertiesTable, eq(propertiesTable.areaId, areasTable.id))
    .groupBy(areasTable.id)
    .orderBy(areasTable.name);
  const visible =
    user.role === "vp" ? rows.filter((r) => r.id === user.areaId) : rows;
  res.json(ListAreasResponse.parse(visible));
});

router.post("/areas", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateAreaBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const [area] = await db.insert(areasTable).values(parsed.data).returning();
  res.status(201).json(CreateAreaResponse.parse({ ...area, propertyCount: 0 }));
});

router.patch("/areas/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateAreaParams.safeParse(req.params);
  const body = UpdateAreaBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ message: "Invalid request" });
    return;
  }
  const [area] = await db
    .update(areasTable)
    .set(body.data)
    .where(eq(areasTable.id, params.data.id))
    .returning();
  if (!area) {
    res.status(404).json({ message: "Area not found" });
    return;
  }
  res.json(UpdateAreaResponse.parse({ ...area, propertyCount: undefined }));
});

router.delete("/areas/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = DeleteAreaParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const deleted = await db
    .delete(areasTable)
    .where(eq(areasTable.id, params.data.id))
    .returning();
  if (deleted.length === 0) {
    res.status(404).json({ message: "Area not found" });
    return;
  }
  res.json({ message: "Area deleted" });
});

async function propertyWithArea(id: number) {
  const rows = await db
    .select({ property: propertiesTable, areaName: areasTable.name })
    .from(propertiesTable)
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id))
    .where(eq(propertiesTable.id, id));
  const row = rows[0];
  if (!row) return null;
  return { ...row.property, areaName: row.areaName };
}

router.get("/properties", requireAuth, async (_req, res): Promise<void> => {
  const user = currentUser(res);
  const rows = await db
    .select({ property: propertiesTable, areaName: areasTable.name })
    .from(propertiesTable)
    .innerJoin(areasTable, eq(propertiesTable.areaId, areasTable.id))
    .orderBy(propertiesTable.name);
  const mapped = rows.map((r) => ({ ...r.property, areaName: r.areaName }));
  const visible =
    user.role === "vp" ? mapped.filter((r) => r.areaId === user.areaId) : mapped;
  res.json(ListPropertiesResponse.parse(visible));
});

router.post("/properties", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreatePropertyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const [prop] = await db
    .insert(propertiesTable)
    .values({
      ...parsed.data,
      targets: parsed.data.targets ?? DEFAULT_PROPERTY_TARGETS,
    })
    .returning();
  const full = await propertyWithArea(prop!.id);
  res.status(201).json(CreatePropertyResponse.parse(full));
});

router.patch(
  "/properties/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = UpdatePropertyParams.safeParse(req.params);
    const body = UpdatePropertyBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "Invalid request" });
      return;
    }
    const [prop] = await db
      .update(propertiesTable)
      .set(body.data)
      .where(eq(propertiesTable.id, params.data.id))
      .returning();
    if (!prop) {
      res.status(404).json({ message: "Property not found" });
      return;
    }
    const full = await propertyWithArea(prop.id);
    res.json(UpdatePropertyResponse.parse(full));
  },
);

router.delete(
  "/properties/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = DeletePropertyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const deleted = await db
      .delete(propertiesTable)
      .where(eq(propertiesTable.id, params.data.id))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ message: "Property not found" });
      return;
    }
    res.json({ message: "Property deleted" });
  },
);

router.get("/restaurants", requireAuth, async (_req, res): Promise<void> => {
  const user = currentUser(res);
  const rows = await db
    .select({
      id: restaurantsTable.id,
      propertyId: restaurantsTable.propertyId,
      propertyName: propertiesTable.name,
      areaId: propertiesTable.areaId,
      name: restaurantsTable.name,
    })
    .from(restaurantsTable)
    .innerJoin(propertiesTable, eq(restaurantsTable.propertyId, propertiesTable.id))
    .orderBy(restaurantsTable.name);
  const visible =
    user.role === "vp" ? rows.filter((r) => r.areaId === user.areaId) : rows;
  res.json(ListRestaurantsResponse.parse(visible));
});

router.post("/restaurants", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateRestaurantBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(restaurantsTable)
    .values(parsed.data)
    .returning();
  await db
    .update(propertiesTable)
    .set({ hasRestaurant: true })
    .where(eq(propertiesTable.id, parsed.data.propertyId));
  const propRows = await db
    .select({ name: propertiesTable.name })
    .from(propertiesTable)
    .where(eq(propertiesTable.id, created!.propertyId));
  res
    .status(201)
    .json(
      CreateRestaurantResponse.parse({
        ...created,
        propertyName: propRows[0]?.name ?? "",
      }),
    );
});

router.patch(
  "/restaurants/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = UpdateRestaurantParams.safeParse(req.params);
    const body = UpdateRestaurantBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "Invalid request" });
      return;
    }
    const [updated] = await db
      .update(restaurantsTable)
      .set(body.data)
      .where(eq(restaurantsTable.id, params.data.id))
      .returning();
    if (!updated) {
      res.status(404).json({ message: "Restaurant not found" });
      return;
    }
    const propRows = await db
      .select({ name: propertiesTable.name })
      .from(propertiesTable)
      .where(eq(propertiesTable.id, updated.propertyId));
    res.json(
      UpdateRestaurantResponse.parse({
        ...updated,
        propertyName: propRows[0]?.name ?? "",
      }),
    );
  },
);

router.delete(
  "/restaurants/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = DeleteRestaurantParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const deleted = await db
      .delete(restaurantsTable)
      .where(eq(restaurantsTable.id, params.data.id))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ message: "Restaurant not found" });
      return;
    }
    res.json({ message: "Restaurant deleted" });
  },
);

function keyFromLabel(label: string): string {
  const words = label
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .trim()
    .split(/\s+/);
  return words
    .map((w, i) =>
      i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join("");
}

router.get("/indicators", requireAuth, async (_req, res): Promise<void> => {
  const rows = await getIndicators();
  res.json(ListIndicatorsResponse.parse(rows));
});

router.post("/indicators", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateIndicatorBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }
  const target = parsed.data.defaultTarget ?? 4.2;
  if (target < 4.0 || target > 4.7) {
    res
      .status(400)
      .json({ message: "Supporting indicator targets must be 4.0-4.7" });
    return;
  }
  const key = keyFromLabel(parsed.data.label);
  if (!key) {
    res.status(400).json({ message: "Label must contain letters or numbers" });
    return;
  }
  const [created] = await db
    .insert(indicatorsTable)
    .values({ key, label: parsed.data.label, defaultTarget: target })
    .onConflictDoNothing()
    .returning();
  if (!created) {
    res.status(409).json({ message: "An indicator with this name exists" });
    return;
  }
  res.status(201).json(CreateIndicatorResponse.parse(created));
});

router.patch(
  "/indicators/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = UpdateIndicatorParams.safeParse(req.params);
    const body = UpdateIndicatorBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ message: "Invalid request" });
      return;
    }
    if (
      body.data.defaultTarget != null &&
      (body.data.defaultTarget < 4.0 || body.data.defaultTarget > 4.7)
    ) {
      res
        .status(400)
        .json({ message: "Supporting indicator targets must be 4.0-4.7" });
      return;
    }
    const [updated] = await db
      .update(indicatorsTable)
      .set(body.data)
      .where(eq(indicatorsTable.id, params.data.id))
      .returning();
    if (!updated) {
      res.status(404).json({ message: "Indicator not found" });
      return;
    }
    res.json(UpdateIndicatorResponse.parse(updated));
  },
);

router.delete(
  "/indicators/:id",
  requireAdmin,
  async (req, res): Promise<void> => {
    const params = DeleteIndicatorParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const rows = await db
      .select()
      .from(indicatorsTable)
      .where(eq(indicatorsTable.id, params.data.id));
    if (!rows[0]) {
      res.status(404).json({ message: "Indicator not found" });
      return;
    }
    if (rows[0].isCore) {
      res.status(400).json({ message: "Core indicators cannot be deleted" });
      return;
    }
    await db
      .delete(indicatorsTable)
      .where(eq(indicatorsTable.id, params.data.id));
    res.json({ message: "Indicator deleted" });
  },
);

export default router;
