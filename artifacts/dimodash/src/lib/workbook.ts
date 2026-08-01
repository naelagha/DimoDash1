import * as XLSX from "xlsx";
import { parseQuestionFile, toImportRows } from "./questionBlocks";

/**
 * Excel workbook support for the Data Import page.
 *
 * ReviewPro's native .xlsx exports often carry MULTIPLE sheets (e.g. a
 * "Reviews / Results" workbook has a "Summary" sheet — the per-hotel
 * Index/Reviews/Mentions/Goal table — plus a "Sources" sheet with a
 * per-hotel, per-review-channel breakdown). Each sheet is shape-detected
 * and routed to the matching importer; unrecognized sheets are skipped
 * gracefully and reported.
 */

export type SheetType =
  | "griSummary"
  | "sourceBreakdown"
  | "countryBreakdown"
  | "surveyQuestions"
  | "surveys"
  | "reviews"
  | "unknown";

export interface SheetPlan {
  name: string;
  type: SheetType;
  /** Rows ready to POST as { feedType, rows } — undefined for unknown sheets */
  rows?: Array<Record<string, unknown>>;
  rowCount: number;
  reportDate: string | null;
  note?: string;
}

export const SHEET_TYPE_LABELS: Record<SheetType, string> = {
  griSummary: "GRI Summary (per-hotel rollup)",
  sourceBreakdown: "Sources (per-hotel channel breakdown)",
  countryBreakdown: "Countries Areas (guest-origin breakdown)",
  surveyQuestions: "Survey Results by Question",
  surveys: "Post-Stay Surveys",
  reviews: "Public Reviews & GRI",
  unknown: "Unrecognized layout",
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** TZ-safe "31 Jul 2026" / "31/07/2026" / ISO date parsing (no Date object). */
export function parseDayMonthYear(s: string): string | null {
  const named = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2]!.slice(0, 3).toLowerCase()];
    const day = Number(named[1]);
    if (month && day >= 1 && day <= 31) {
      return `${named[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const numeric = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${numeric[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

export function isExcelFile(name: string): boolean {
  return /\.xlsx?$/i.test(name) || /\.xls$/i.test(name);
}

/** Read every sheet of an Excel file into 2D string arrays (Papa-like). */
export async function readWorkbook(
  file: File,
): Promise<Array<{ name: string; rows: string[][] }>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name]!;
    // raw:false renders cells as formatted strings (dates stay "31 Jul 2026"
    // instead of Excel serial numbers); defval keeps row widths aligned.
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: true,
    }).map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : []));
    return { name, rows };
  });
}

const compact = (c: string): string => c.toLowerCase().replace(/[^a-z0-9]/g, "");

function rowCompact(row: string[]): string[] {
  return row.map((c) => compact(c ?? ""));
}

/** Shape-detect one sheet's content. */
export function detectSheetType(rows: string[][]): SheetType {
  // Block-based "Results By Questions": the Hotel header repeats once per
  // question block (alongside per-question columns like Score/Responses).
  let repeatedHotelHeaders = 0;
  for (const r of rows) {
    const cells = rowCompact(r);
    if (
      cells.some((c) => c === "hotel" || c === "property") &&
      cells.some((c) => c === "pmsid" || c === "score" || c === "responses" || c === "comment")
    ) {
      repeatedHotelHeaders++;
    }
  }
  if (repeatedHotelHeaders >= 2) return "surveyQuestions";

  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const cells = rowCompact(rows[i]!);
    const nonEmpty = cells.filter((c) => c !== "").length;
    if (nonEmpty < 2) continue;
    const has = (...keys: string[]) => keys.some((k) => cells.includes(k));
    if (has("hotel", "property")) {
      // Mutually exclusive signatures — a bare Hotel + Index header is NOT
      // enough for either rollup shape (a flat per-review export can carry
      // those columns too). Sources needs the Source column plus the
      // sentiment split; the Summary rollup needs Index plus its companion
      // rollup metrics (Mentions/Goal) and the repeated Change columns.
      // (A PMS ID column may still be present in the file; it is ignored —
      // hotels are identified by name only.)
      const changeCols = cells.filter((c) => /^change/.test(c)).length;
      if (has("source") && has("positive") && has("negative")) return "sourceBreakdown";
      if (has("countryarea", "country", "countryregion", "nationality") && changeCols >= 1) {
        return "countryBreakdown";
      }
      if (has("index", "gri") && has("mentions", "goal", "target") && changeCols >= 1) {
        return "griSummary";
      }
      // Flat per-record exports also carry a Hotel/Property column
      if (has("nps", "recommend", "problemresolution") && has("date", "surveydate", "submitted")) {
        return "surveys";
      }
      if (has("rating", "reviewtext", "stars") && has("date", "reviewdate")) {
        return "reviews";
      }
      // Hotel header without a recognizable signature: ambiguous —
      // never guess (a wrong route would store bogus hotel snapshots).
      return "unknown";
    }
    if (has("nps", "recommend", "problemresolution") && has("date", "surveydate", "submitted")) {
      return "surveys";
    }
    if (has("rating", "reviewtext", "stars") && has("date", "reviewdate")) {
      return "reviews";
    }
  }
  return "unknown";
}

function findHeaderIndex(rows: string[][], required: string[][]): number {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const cells = rowCompact(rows[i]!);
    if (required.every((alts) => alts.some((a) => cells.includes(a)))) return i;
  }
  return -1;
}

/** "Date Range: 01 Jul 2026 - 31 Jul 2026" in metadata rows → period end. */
function detectReportDate(rows: string[][], beforeIndex: number): string | null {
  for (const r of rows.slice(0, Math.max(beforeIndex, 0))) {
    const line = r.map((c) => (c ?? "").trim()).filter(Boolean).join(" ");
    const m = line.match(/date\s*range\s*:?\s*(.+?)\s*[-–]\s*(.+)$/i);
    if (m) {
      const parsed = parseDayMonthYear(m[2]!.trim());
      if (parsed) return parsed;
    }
  }
  return null;
}

/** Data rows run until the first fully-blank row (footer cut-off). */
function bodyRows(rows: string[][], headerIndex: number): string[][] {
  const body: string[][] = [];
  for (const r of rows.slice(headerIndex + 1)) {
    if (r.every((c) => (c ?? "").trim() === "")) break;
    body.push(r);
  }
  return body;
}

/**
 * Positional column mapping shared by the two rollup shapes: repeated
 * "Change" headers belong to the closest preceding base column.
 */
function mapColumns(
  header: string[],
  bases: Record<string, string>, // compact header -> field (base columns)
  changeFor: Record<string, string>, // base field -> its change field
): Record<number, string> {
  const byIndex: Record<number, string> = {};
  let lastBase: string | null = null;
  header.forEach((h, i) => {
    const c = compact(h ?? "");
    if (!c) return;
    if (/^change/.test(c)) {
      if (lastBase && changeFor[lastBase]) byIndex[i] = changeFor[lastBase]!;
      return;
    }
    const field = bases[c];
    if (field) {
      byIndex[i] = field;
      if (changeFor[field]) lastBase = field;
    }
  });
  return byIndex;
}

function rowsFromMapping(
  body: string[][],
  byIndex: Record<number, string>,
  reportDate: string | null,
): Array<Record<string, unknown>> {
  return body
    .map((r) => {
      const obj: Record<string, unknown> = {};
      for (const [idxStr, field] of Object.entries(byIndex)) {
        const v = r[Number(idxStr)];
        if (v !== undefined) obj[field] = v;
      }
      if (reportDate) obj["date"] = reportDate;
      return obj;
    })
    .filter((obj) =>
      Object.entries(obj).some(([k, v]) => k !== "date" && String(v ?? "").trim() !== ""),
    );
}

const GRI_SUMMARY_BASES: Record<string, string> = {
  hotel: "property", property: "property", area: "area",
  index: "gri", gri: "gri", reviews: "reviews", mentions: "mentions",
  goal: "goal", target: "goal",
};
const GRI_SUMMARY_CHANGES: Record<string, string> = {
  gri: "griChange", reviews: "reviewsChange", mentions: "mentionsChange",
};

const SOURCES_BASES: Record<string, string> = {
  hotel: "property", property: "property",
  source: "channel", index: "gri", gri: "gri", goal: "goal", target: "goal",
  reviews: "reviews", positive: "positivePct", neutral: "neutralPct",
  negative: "negativePct", mentions: "mentions",
};
const SOURCES_CHANGES: Record<string, string> = {
  gri: "griChange", reviews: "reviewsChange", mentions: "mentionsChange",
};

const COUNTRIES_BASES: Record<string, string> = {
  hotel: "property", property: "property",
  countryarea: "country", country: "country", countryregion: "country",
  nationality: "country", index: "gri", gri: "gri",
  reviews: "reviews", mentions: "mentions",
};
const COUNTRIES_CHANGES: Record<string, string> = {
  gri: "griChange", reviews: "reviewsChange", mentions: "mentionsChange",
};

/**
 * ReviewPro workbooks are inconsistent about the Index scale: some export
 * percent strings ("93.1%"), others raw decimals (0.931). Detect the
 * raw-decimal form sheet-wide (every parseable Index ≤ 1) and scale Index,
 * goal AND their Change columns ×100 so the server always sees 0-100.
 */
function normalizeIndexScale(rows: Array<Record<string, unknown>>): void {
  const parse = (v: unknown): number | null => {
    const s = String(v ?? "").trim();
    if (!s || s === "-" || s === "–") return null;
    if (s.endsWith("%")) return null; // percent string → already 0-100
    const n = Number(s.replace(/^\+/, "").replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const griVals = rows.map((r) => parse(r["gri"])).filter((n): n is number => n != null);
  if (griVals.length === 0) return;
  const decimalForm = griVals.every((n) => Math.abs(n) <= 1) && griVals.some((n) => n > 0);
  if (!decimalForm) return;
  for (const r of rows) {
    for (const field of ["gri", "goal", "griChange"]) {
      const n = parse(r[field]);
      if (n != null) r[field] = String(Math.round(n * 1000) / 10);
    }
  }
}

/** Flat per-response survey / per-review sheets: simple alias mapping. */
const FLAT_ALIASES: Array<[RegExp, string]> = [
  [/^(respondeddate|responsedate|replydate|responsedon)/, "respondedDate"],
  [/^(surveydate|reviewdate|date|submitted)/, "date"],
  [/^(property|hotel|hotelname|propertyname|site)$/, "property"],
  [/^(area|region|cluster)$/, "area"],
  [/^(surveytype|type)$/, "surveyType"],
  [/^(nps|recommend|recommendation|likelihoodtorecommend)/, "nps"],
  [/^problemres/, "problemResolution"],
  [/^(clean|hygiene)/, "cleanliness"],
  [/^overall/, "overallSatisfaction"],
  [/^(comment|feedback|verbatim|remarks|reviewcomment)/, "comment"],
  [/^respondent/, "respondentId"],
  [/^(reservation|booking|confirmation)/, "reservationId"],
  [/^(guest|guestname|name)$/, "guestName"],
  [/^(channel|source)$/, "channel"],
  [/^(rating|score|stars)$/, "rating"],
  [/^reviewtext/, "reviewText"],
  [/^responded$/, "responded"],
  [/^(restaurant|outlet)$/, "restaurant"],
  [/^(gri|index)$/, "gri"],
];

const SURVEY_FIELDS = new Set([
  "date", "property", "area", "surveyType", "nps", "problemResolution",
  "cleanliness", "overallSatisfaction", "comment", "respondentId",
  "reservationId", "guestName",
]);
const REVIEW_FIELDS = new Set([
  "date", "property", "area", "channel", "rating", "reviewText",
  "responded", "respondedDate", "restaurant", "gri",
]);

function mapFlatSheet(
  rows: string[][],
  fields: Set<string>,
  allowIndicators: boolean,
): { rows: Array<Record<string, unknown>>; headerIndex: number } {
  const headerIndex = findHeaderIndex(rows, [["date", "surveydate", "reviewdate", "submitted"]]);
  const idx = headerIndex >= 0 ? headerIndex : 0;
  const header = rows[idx] ?? [];
  const byIndex: Record<number, string> = {};
  header.forEach((h, i) => {
    const c = compact(h ?? "");
    if (!c) return;
    for (const [re, field] of FLAT_ALIASES) {
      if (re.test(c) && fields.has(field)) {
        byIndex[i] = field;
        return;
      }
    }
    if (allowIndicators && /(colleague|staff|service|breakfast|wellness|spa|meeting)/.test(c)) {
      byIndex[i] = `indicator:${c}`;
    }
  });
  return { rows: rowsFromMapping(bodyRows(rows, idx), byIndex, null), headerIndex: idx };
}

/** Build the POST payload rows for one detected sheet. */
export function buildSheetPlan(name: string, rows: string[][]): SheetPlan {
  const type = detectSheetType(rows);
  if (type === "unknown") {
    return { name, type, rowCount: 0, reportDate: null, note: "Layout not recognized — sheet skipped" };
  }
  if (type === "surveyQuestions") {
    const parsed = parseQuestionFile(rows);
    const imp = toImportRows(parsed);
    return {
      name, type, rows: imp, rowCount: imp.length,
      reportDate: parsed.periodEnd ?? null,
      note: `${parsed.blocks.length} question block${parsed.blocks.length === 1 ? "" : "s"}`,
    };
  }
  if (type === "griSummary" || type === "sourceBreakdown" || type === "countryBreakdown") {
    const required =
      type === "sourceBreakdown"
        ? [["hotel", "property"], ["source"]]
        : type === "countryBreakdown"
          ? [["hotel", "property"], ["countryarea", "country", "countryregion", "nationality"]]
          : [["hotel", "property"], ["index", "gri"]];
    const headerIndex = findHeaderIndex(rows, required);
    const idx = headerIndex >= 0 ? headerIndex : 0;
    const reportDate = detectReportDate(rows, idx);
    const byIndex = mapColumns(
      rows[idx] ?? [],
      type === "sourceBreakdown" ? SOURCES_BASES : type === "countryBreakdown" ? COUNTRIES_BASES : GRI_SUMMARY_BASES,
      type === "sourceBreakdown" ? SOURCES_CHANGES : type === "countryBreakdown" ? COUNTRIES_CHANGES : GRI_SUMMARY_CHANGES,
    );
    const mapped = rowsFromMapping(bodyRows(rows, idx), byIndex, reportDate);
    normalizeIndexScale(mapped);
    return { name, type, rows: mapped, rowCount: mapped.length, reportDate };
  }
  // surveys / reviews flat shapes
  const fields = type === "surveys" ? SURVEY_FIELDS : REVIEW_FIELDS;
  const { rows: mapped } = mapFlatSheet(rows, fields, type === "surveys");
  return { name, type, rows: mapped, rowCount: mapped.length, reportDate: null };
}
