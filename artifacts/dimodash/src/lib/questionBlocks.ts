/**
 * Parser for ReviewPro "Surveys - Results By Questions" exports.
 *
 * Unlike flat-table exports, these files are a sequence of question blocks:
 *
 *   [title row, e.g. "Problem?"]
 *   [optional context row, e.g. "If answer is 'yes'"]
 *   (blank)
 *   [header row]                       <- "PMS ID", "Hotel", ...
 *   [group-wide "… All Hotels" rows]   <- Total + one row per answer choice
 *   (blank)
 *   [header row repeated]
 *   [per-hotel sub-sections]           <- Total row + distribution rows
 *
 * with title/metadata rows at the top and a copyright footer at the bottom.
 * Headers repeat throughout the file, so the parser scans for header rows
 * (any row containing both "PMS ID" and "Hotel") and treats the nearest
 * preceding title-candidate row as the block title. It is intentionally
 * generic: any choice/score/comment block for future questions (NPS,
 * Cleanliness, ...) parses the same way.
 */

export interface DistributionEntry {
  label: string;
  count: number | null;
  pct: number | null;
  pctChange: number | null;
}

export interface HotelStat {
  pmsId: string | null;
  hotel: string | null;
  isGroupTotal: boolean;
  score: number | null;
  scoreChange: number | null;
  responses: number | null;
  responsesChange: number | null;
  /** % of the primary answer (Yes) for choice questions */
  pct: number | null;
  pctChange: number | null;
  distribution: DistributionEntry[];
}

export interface CommentRow {
  pmsId: string | null;
  hotel: string | null;
  guestName: string | null;
  room: string | null;
  date: string | null; // raw, e.g. "29 Jul 2026" — server parses
  language: string | null;
  comment: string | null;
}

export interface QuestionBlock {
  title: string;
  context: string | null; // e.g. "If answer is 'yes'"
  kind: "choice" | "score" | "comment";
  stats: HotelStat[]; // choice/score blocks
  comments: CommentRow[]; // comment blocks
}

export interface ParsedQuestionFile {
  periodStart: string | null; // YYYY-MM-DD
  periodEnd: string | null;
  blocks: QuestionBlock[];
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** TZ-safe "31 Jul 2026" / "31/07/2026" / ISO → YYYY-MM-DD */
export function parseAnyDate(s: string): string | null {
  const t = s.trim();
  const named = t.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2]!.slice(0, 3).toLowerCase()];
    const day = Number(named[1]);
    if (month && day >= 1 && day <= 31) {
      return `${named[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const numeric = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${numeric[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

function cellNorm(c: unknown): string {
  return String(c ?? "").trim();
}

function numLoose(v: string): number | null {
  const s = v.trim();
  if (!s || s === "-" || s === "–") return null;
  const cleaned = s.replace(/%$/, "").replace(/^\+/, "").replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function isBlankRow(row: string[]): boolean {
  return row.every((c) => cellNorm(c) === "");
}

function isHeaderRow(row: string[]): boolean {
  const norm = row.map((c) => cellNorm(c).toLowerCase());
  // Hotel column plus any per-question data column; "PMS ID" may or may not
  // be present (it is ignored — hotels are identified by name only).
  return (
    norm.includes("hotel") &&
    norm.some((c) => c === "pms id" || c === "score" || /^responses?$/.test(c) || c === "comment")
  );
}

/** Column roles derived from one header row, duplicates resolved by POSITION */
interface HeaderMap {
  pmsId: number;
  hotel: number;
  choice: number | null; // "Single Choice" / answer label column
  score: number | null;
  scoreChange: number | null;
  responses: number | null;
  responsesChange: number | null;
  pct: number | null;
  pctChange: number | null;
  // comment blocks
  name: number | null;
  room: number | null;
  date: number | null;
  language: number | null;
  comment: number | null;
}

function mapHeader(row: string[]): HeaderMap {
  const m: HeaderMap = {
    pmsId: -1, hotel: -1, choice: null, score: null, scoreChange: null,
    responses: null, responsesChange: null, pct: null, pctChange: null,
    name: null, room: null, date: null, language: null, comment: null,
  };
  // "Change" columns belong to the closest preceding base column
  let lastBase: "score" | "responses" | "pct" | null = null;
  row.forEach((raw, i) => {
    const h = cellNorm(raw).toLowerCase();
    if (!h) return;
    if (h === "pms id") m.pmsId = i;
    else if (h === "hotel") m.hotel = i;
    else if (/single choice|^answer/.test(h)) m.choice = i;
    else if (h === "score") { m.score = i; lastBase = "score"; }
    else if (/^responses?$/.test(h)) { m.responses = i; lastBase = "responses"; }
    else if (/^%|total ?%|%\/total/.test(h) || h === "total") { m.pct = i; lastBase = "pct"; }
    else if (/^change/.test(h)) {
      if (lastBase === "score") m.scoreChange = i;
      else if (lastBase === "responses") m.responsesChange = i;
      else if (lastBase === "pct") m.pctChange = i;
    } else if (h === "name") m.name = i;
    else if (h === "room") m.room = i;
    else if (h === "date") m.date = i;
    else if (/^lang/.test(h)) m.language = i;
    else if (/comment/.test(h)) m.comment = i;
  });
  return m;
}

function blockKind(h: HeaderMap): "choice" | "score" | "comment" {
  if (h.comment != null) return "comment";
  if (h.score != null) return "score";
  return "choice";
}

const at = (row: string[], i: number | null): string =>
  i == null || i < 0 ? "" : cellNorm(row[i]);

/** True for rows that look like a title/footer line (≤1 meaningful cell) */
function isTitleCandidate(row: string[]): boolean {
  return row.filter((c) => cellNorm(c) !== "").length === 1;
}

export function parseQuestionFile(rows: string[][]): ParsedQuestionFile {
  let periodStart: string | null = null;
  let periodEnd: string | null = null;

  // Period from metadata: "Date Range: 01 Jul 2026 - 31 Jul 2026" (the
  // first such line; "Previous Date Range" comes after and is ignored).
  for (const r of rows.slice(0, 12)) {
    const line = r.map(cellNorm).filter(Boolean).join(" ");
    const m = line.match(/^date\s*range\s*:?\s*(.+?)\s*[-–]\s*(.+)$/i);
    if (m) {
      periodStart = parseAnyDate(m[1]!);
      periodEnd = parseAnyDate(m[2]!);
      break;
    }
  }

  const blocks: QuestionBlock[] = [];
  let current: QuestionBlock | null = null;
  let header: HeaderMap | null = null;
  let pendingTitle: string | null = null;
  let pendingContext: string | null = null;
  // Carry-forward for distribution rows that omit PMS ID / hotel
  let curPms: string | null = null;
  let curHotel: string | null = null;
  let curStat: HotelStat | null = null;

  const flushStat = () => {
    if (curStat && current) current.stats.push(curStat);
    curStat = null;
  };

  for (const raw of rows) {
    const row = raw.map((c) => String(c ?? ""));
    if (isBlankRow(row)) continue;

    if (isHeaderRow(row)) {
      const h = mapHeader(row);
      if (pendingTitle != null) {
        // New block begins
        flushStat();
        current = {
          title: pendingTitle,
          context: pendingContext,
          kind: blockKind(h),
          stats: [],
          comments: [],
        };
        blocks.push(current);
        pendingTitle = null;
        pendingContext = null;
      }
      // Repeated header within the same block: just refresh column map
      header = h;
      curPms = null;
      curHotel = null;
      continue;
    }

    if (isTitleCandidate(row)) {
      const text = row.map(cellNorm).find((c) => c !== "") ?? "";
      // Skip obvious footer/metadata noise as titles; they are harmless
      // anyway (a title only matters if a header row follows it).
      if (/^if answer is/i.test(text)) {
        pendingContext = text;
      } else {
        flushStat();
        pendingTitle = text;
        pendingContext = null;
        // A title ends the current block's data
        header = null;
      }
      continue;
    }

    if (!current || !header) continue; // metadata rows before first block

    if (current.kind === "comment") {
      current.comments.push({
        pmsId: at(row, header.pmsId) || null,
        hotel: at(row, header.hotel) || null,
        guestName: at(row, header.name) || null,
        room: at(row, header.room) || null,
        date: at(row, header.date) || null,
        language: at(row, header.language) || null,
        comment: at(row, header.comment) || null,
      });
      continue;
    }

    // choice / score blocks
    const pms = at(row, header.pmsId) || null;
    const hotel = at(row, header.hotel) || null;
    const label = at(row, header.choice);
    if (pms || hotel) {
      curPms = pms;
      curHotel = hotel;
    }
    if (/^total$/i.test(label)) {
      // New hotel (or group) sub-section
      flushStat();
      curStat = {
        pmsId: curPms,
        hotel: curHotel,
        isGroupTotal: !!curHotel && /all hotels/i.test(curHotel),
        score: header.score != null ? numLoose(at(row, header.score)) : null,
        scoreChange:
          header.scoreChange != null ? numLoose(at(row, header.scoreChange)) : null,
        responses:
          header.responses != null ? numLoose(at(row, header.responses)) : null,
        responsesChange:
          header.responsesChange != null
            ? numLoose(at(row, header.responsesChange))
            : null,
        pct: null,
        pctChange: null,
        distribution: [],
      };
    } else if (label && curStat) {
      const entry: DistributionEntry = {
        label,
        count:
          header.responses != null ? numLoose(at(row, header.responses)) : null,
        pct: header.pct != null ? numLoose(at(row, header.pct)) : null,
        pctChange:
          header.pctChange != null ? numLoose(at(row, header.pctChange)) : null,
      };
      curStat.distribution.push(entry);
      // Primary answer for Yes/No questions is "Yes"
      if (/^yes$/i.test(label)) {
        curStat.pct = entry.pct;
        curStat.pctChange = entry.pctChange;
      }
    }
  }
  flushStat();

  // Drop stray "blocks" with no parsed content (e.g. footer titles)
  return {
    periodStart,
    periodEnd,
    blocks: blocks.filter((b) => b.stats.length > 0 || b.comments.length > 0),
  };
}

/** Flatten parsed blocks into API import rows for feedType "surveyQuestions". */
export function toImportRows(parsed: ParsedQuestionFile): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const period = { periodStart: parsed.periodStart, periodEnd: parsed.periodEnd };
  for (const block of parsed.blocks) {
    if (block.kind === "comment") {
      // "Reported problem: more info" → true; "Did not report…" → false
      const problemReported = /did not report/i.test(block.title)
        ? false
        : /reported problem/i.test(block.title)
          ? true
          : null;
      for (const c of block.comments) {
        rows.push({
          rowKind: "comment",
          question: block.title,
          ...period,
          hotel: c.hotel,
          guestName: c.guestName,
          room: c.room,
          date: c.date,
          language: c.language,
          comment: c.comment,
          problemReported,
        });
      }
    } else {
      for (const s of block.stats) {
        rows.push({
          rowKind: "stat",
          question: block.title,
          kind: block.kind,
          ...period,
          hotel: s.hotel,
          score: s.score,
          scoreChange: s.scoreChange,
          responses: s.responses,
          responsesChange: s.responsesChange,
          pct: s.pct,
          pctChange: s.pctChange,
          distribution: s.distribution,
        });
      }
    }
  }
  return rows;
}
