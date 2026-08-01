---
name: CSV import conventions (ReviewPro)
description: Durable rules for the Data Import feature — duplicate headers, PMS IDs, date parsing.
---

- ReviewPro exports wrap data in a title/metadata block above the header and a footer block after a blank row. The uploader keeps blank lines (`skipEmptyLines: false`) and cuts data at the first fully-blank row after the header — don't "clean" that up.
- Rollup reports repeat header names (e.g. "Change" ×3). Duplicate headers are deduped as "Change", "Change (2)"… and must be mapped **by position** (closest preceding base column), never by name.
- PMS IDs are canonicalized to trimmed UPPERCASE everywhere (lookup, backfill, DB unique constraint). **Why:** Postgres unique is case-sensitive; mixed-case IDs previously risked aborting a whole import batch on conflict.
- Dates like "31 Jul 2026" must be parsed with the explicit day-month-name parser (server `isoDate`, client `parseDayMonthYear`) — never `new Date(...).toISOString()`, which shifts a day in TZs east of UTC.
- GRI Summary feed (`griSummary`) never feeds sentiment/themes — only GRI snapshots (with reviews/mentions volumes + change deltas) and per-hotel `targets.gri` from the Goal column.

- ReviewPro GRI exports use PMS ID "-" as a placeholder (treat as absent, never match/backfill) and include a "Rotana - All Hotels" group-total row — store it as a propertyId-null rollup, never create a hotel.

- ReviewPro .xlsx workbooks are multi-sheet (Summary + Sources); sheets are shape-detected with mutually exclusive header signatures — never route on PMS ID+Index alone, return unknown on ambiguity.
