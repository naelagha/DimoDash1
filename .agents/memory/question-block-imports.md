---
name: ReviewPro "Results By Questions" block imports
description: How block-structured survey exports are parsed/stored and how Problem Resolution precedence works
---

- ReviewPro "Results By Questions" exports are block-structured (title → optional "If answer is…" context → repeating header rows → group + per-hotel sub-sections). They are parsed client-side by the generic block parser (frontend lib `questionBlocks.ts`), which scans for header rows ("PMS ID" + "Hotel") rather than assuming one header; single-non-empty-cell rows are treated as titles/footers, never data.
- Parsed rows go to the API as feedType `surveyQuestions` with rowKind `stat` | `comment`. Hotels are matched STRICTLY by PMS ID; this feed never creates hotels. Blank-PMS "… All Hotels" rows are group-wide rollups stored with propertyId NULL (admin only).
- Aggregates land in `question_stats` (unique on COALESCE(property_id,0) + question_key + period_end — the index is declared in the Drizzle schema so publish creates it in prod). Known keys: problemIncidence, problemReported, problemResolution; unknown question titles fall back to a slug, so future per-question exports (NPS, Cleanliness…) import without code changes.
- **Precedence rule:** imported problemResolution aggregates override per-response survey means everywhere current values are shown (Overview KPI = responses-weighted; Properties scorecard/priority actions/QI = per-hotel stat). Sparklines/trend series intentionally stay survey-based.
- Comment rows insert into `surveys` (surveyType stay, nps null) with roomNumber/language/problemReported columns; sentiment/themes lexicons include Arabic, Russian, French, Italian keywords — don't assume English-only when extending them.
- **Why:** Rotana sends one export per survey question in this shape; the parser and questionKey slugging exist so each new question file is data, not new code.
