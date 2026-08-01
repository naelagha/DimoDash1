---
name: CSV import conventions (ReviewPro)
description: Durable rules for the Data Import feature — duplicate headers, hotel-name matching, date parsing.
---

- ReviewPro exports wrap data in a title/metadata block above the header and a footer block after a blank row. The uploader keeps blank lines (`skipEmptyLines: false`) and cuts data at the first fully-blank row after the header — don't "clean" that up.
- Rollup reports repeat header names (e.g. "Change" ×3). Duplicate headers are deduped as "Change", "Change (2)"… and must be mapped **by position** (closest preceding base column), never by name.
- **PMS IDs are dead (user-confirmed 2026-08-01): hotel NAME is the sole matching key** — normalized (trim, collapse whitespace, case-insensitive) plus a close-match rule (punctuation-squashed equality, or one name = other + trailing descriptor, matched only when exactly ONE candidate; 2+ candidates → flagged ambiguous and skipped). Never store, display, or match on `pms_id` (column left in schema, never written); no "PMS ID"/"PMS" wording anywhere in UI. **Why:** source-system PMS codes are broken/outdated per the client.
- Dates like "31 Jul 2026" must be parsed with the explicit day-month-name parser (server `isoDate`, client `parseDayMonthYear`) — never `new Date(...).toISOString()`, which shifts a day in TZs east of UTC.
- GRI Summary feed (`griSummary`) never feeds sentiment/themes — only GRI snapshots (with reviews/mentions volumes + change deltas) and per-hotel `targets.gri` from the Goal column.
- Any row whose hotel name contains "All Hotels" is the group total — store as a propertyId-null rollup (or skip per feed), never create a hotel.
- ReviewPro .xlsx workbooks are multi-sheet (Summary + Sources + Countries Areas); sheets are shape-detected with mutually exclusive header signatures keyed on Hotel/Property + feed-specific columns — a PMS ID header may be present but must never be REQUIRED (name-only exports must import), and never route on Hotel+Index alone; return unknown on ambiguity.
- Index values arrive as percent strings ("94.1%") or raw decimals (0.941). Percent-aware scaling: "%" means already 0-100 ("1%" is 1); unadorned values in (0,1] scale ×100, and a row's Change column shares its Index cell's scale (server `idx100`/`idxChange100`; client sheet-wide `normalizeIndexScale`).
