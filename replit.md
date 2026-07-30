# DimoDash

Guest-experience command center for Dimora Hotels — an eight-property, three-area hotel group. Admin (Corporate Director) sees the whole portfolio; Area VPs are scoped to their own area. Web app at `/`, Express API at `/api`.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL`, `SESSION_SECRET`

## Demo credentials (seeded on empty DB)

- Admin: `director@dimora.com` / `dimora2026`
- VPs: `gulf.vp@` / `levant.vp@` / `europe.vp@dimora.com` / `dimora2026`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + express-session (Postgres store) + bcryptjs
- DB: PostgreSQL + Drizzle ORM
- Frontend: React + Vite + wouter + TanStack Query + Recharts + shadcn/ui
- API codegen: Orval (from OpenAPI spec); AI drafts via Replit AI Integrations (OpenAI)

## Where things live

- OpenAPI contract: `lib/api-spec/openapi.yaml` (source of truth for all endpoints)
- DB schema: `lib/db/src/schema/` (one file per table; `isSample` flags seeded rows)
- API server: `artifacts/api-server/src/routes/{auth,portfolio,settings,imports,analytics,queue,qi}.ts`; analytics math in `src/lib/metrics.ts`; sentiment lexicon in `src/lib/sentiment.ts`; keyword theme detection in `src/lib/themes.ts`; shared queries in `src/lib/dataAccess.ts`; AI/template reply drafts in `src/lib/drafts.ts`; sample seeding in `src/seed.ts`
- Frontend pages: `artifacts/dimodash/src/pages/{login,overview,properties,sentiment,restaurants,facilities,responses,upload,settings}.tsx` and `quality/{index,project}.tsx` (DMAIC workbook)
- Theme (blue primary, light/dark): `artifacts/dimodash/src/index.css`

## Architecture decisions

- Session auth (email/password, bcrypt) with Postgres session store; session regenerated on login. The session table is created at server startup (connect-pg-simple's own bootstrap breaks under esbuild bundling).
- VP scoping enforced server-side on every data endpoint (analytics, queue, areas/properties lists, imports).
- CSV/Excel parsed client-side (papaparse/xlsx); canonical-field JSON rows sent to `POST /api/imports`. Re-uploads upsert (surveys by respondent+property+surveyType+reservation-or-date; reviews by property+date+channel+rating+text prefix). Only admins auto-create unknown properties/areas or edit column mappings.
- QI projects: `qi_projects` table, phases define→control, status on_track|at_risk|off_track|completed; baseline auto-computed from metric history; metricKey supports `indicator:<key>`.
- Recovery queue ids encode source type: review = id*2, survey = id*2+1.
- AI reply drafts use Replit AI Integrations (OpenAI) with a channel-aware prompt and a deterministic template fallback (`generatedBy: "template"`).

## Product

ReviewPro-style metric model:
- KPOs: NPS (bands: <50 red, 50–52 amber, 53–60 green, >60 blue — bands admin-editable), Problem Resolution (1–5, target 4.0), Cleanliness & Hygiene (1–5, per-hotel prior-year target); GRI 0–100 with OTA channel breakdown secondary.
- Supporting indicators (1–5, targets 4.0–4.7, admin can add/remove; core indicators undeletable).
- Never plot two scales on one axis — single-metric trend with a toggle.
- Restaurants get GRI with NO target coloring; wellness/meeting satisfaction only for flagged hotels.
- Sentiment (positive/neutral/negative, classified at ingestion) + Pareto priority themes.

Pages: Overview (KPI tiles, trend toggle, NPS composition, channels, indicators, leaderboard, priority actions), Properties scorecard, Sentiment, Restaurants, Facilities, Responses (service-recovery queue + AI drafts), Quality Improvement (guided DMAIC workbook: Define/Measure/Analyze/Improve/Control, auto baseline, 12-week control chart, VP area-scoped), Upload (mapping tolerant of ReviewPro/OPERA exports; mapping edits admin-only), admin-only Settings (per-hotel targets, NPS bands, facility flags, indicators & restaurants CRUD). Sample data is flagged and clearable.

## User preferences

- Keep the DimoDash visual style: card-based, top tab bar, light/dark toggle, blue primary; green/amber/red reserved for status only.

## Gotchas

- In `lib/api-spec/openapi.yaml`, always use `type: number` (never `integer`) — Orval emits zod-v4-only `zod.int()` that breaks with workspace zod 3.25.76.
- Analytics composition/breakdown fields (NPS promoters/passives/detractors, sentiment) are raw COUNTS — compute percentages client-side.
- `drizzle push` is interactive in this env; apply schema changes with manual SQL (quote reserved words like `"analyze"`).
- api-server dev = build+run: restart its workflow after backend changes; the Vite frontend hot-reloads.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
