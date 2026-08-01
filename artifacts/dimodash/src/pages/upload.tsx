import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useGetMapping, getGetMappingQueryKey, useSaveMapping, useImportRows, useGetDataStatus, getGetDataStatusQueryKey, useGetOverview, getGetOverviewQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import Papa from "papaparse";
import { Upload, FileSpreadsheet, CheckCircle2, AlertTriangle } from "lucide-react";
import { parseQuestionFile, toImportRows, type ParsedQuestionFile } from "@/lib/questionBlocks";
import {
  isExcelFile,
  readWorkbook,
  buildSheetPlan,
  SHEET_TYPE_LABELS,
  type SheetPlan,
} from "@/lib/workbook";

type FeedType = "surveys" | "reviews" | "griSummary" | "surveyQuestions";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parse "31 Jul 2026" / "31 July 2026" / "31/07/2026" style dates into a
 * YYYY-MM-DD string WITHOUT going through Date/UTC conversion (which can
 * shift the day depending on the browser's time zone).
 */
function parseDayMonthYear(s: string): string | null {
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

export default function UploadPage() {
  const [feedType, setFeedType] = useState<FeedType>("surveys");
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedData, setParsedData] = useState<any[]>([]);
  const [localMapping, setLocalMapping] = useState<Record<string, string>>({});
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [reportDate, setReportDate] = useState<string | null>(null);
  const [questionFile, setQuestionFile] = useState<ParsedQuestionFile | null>(null);
  const [workbookPlans, setWorkbookPlans] = useState<SheetPlan[] | null>(null);
  const [sheetResults, setSheetResults] = useState<Array<{
    name: string;
    typeLabel: string;
    result?: any;
    note?: string;
  }> | null>(null);
  
  const { data: mappingData } = useGetMapping(feedType, { query: { queryKey: getGetMappingQueryKey(feedType) } });
  const saveMapping = useSaveMapping();
  const importRows = useImportRows();
  const queryClient = useQueryClient();

  const [importResult, setImportResult] = useState<any>(null);

  // Schema options based on feed type
  const surveyFields = [
    "date", "property", "area", "surveyType", "nps", 
    "problemResolution", "cleanliness", "overallSatisfaction", 
    "comment", "respondentId", "reservationId", "guestName"
  ];
  const reviewFields = [
    "date", "property", "area", "channel", "rating", 
    "reviewText", "responded", "respondedDate", "restaurant", "gri"
  ];
  const griSummaryFields = [
    "property", "area", "gri", "griChange", "reviews",
    "reviewsChange", "mentions", "mentionsChange", "goal", "date"
  ];
  const targetFields =
    feedType === "surveys" ? surveyFields :
    feedType === "reviews" ? reviewFields : griSummaryFields;

  /** Best-effort auto-mapping of a CSV header to a schema field. */
  const autoMapHeader = (header: string): string | null => {
    const h = header.toLowerCase().replace(/[^a-z0-9]/g, "");
    const aliases: Array<[RegExp, string]> = [
      // Response/responded date must be checked BEFORE the generic date
      // alias, otherwise a "Response Date" column steals the main date slot.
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
      [/^gri/, "gri"],
      [/^(reviews|reviewcount|totalreviews)$/, "reviews"],
      [/^(mentions|mentionrate)$/, "mentions"],
      [/^(goal|target|gritarget)$/, "goal"],
    ];
    for (const [re, field] of aliases) {
      if (re.test(h) && targetFields.includes(field)) return field;
    }
    // Known supporting indicators
    if (feedType === "surveys" && /(colleague|staff|service|breakfast|wellness|spa|meeting)/.test(h)) {
      return `indicator:${h}`;
    }
    return null;
  };

  /**
   * Find the most plausible header row within the first few rows.
   * Exports from tools like ReviewPro often start with a title/banner line
   * (e.g. "Reviews / Results") with mostly empty cells — that must not be
   * mistaken for the header.
   */
  const detectHeaderRow = (rows: string[][]): number => {
    const limit = Math.min(rows.length, 15);
    for (let i = 0; i < limit; i++) {
      const cells = rows[i].map(c => (c ?? "").trim());
      const nonEmpty = cells.filter(c => c !== "").length;
      if (cells.length === 0 || nonEmpty === 0) continue;
      const majorityFilled = nonEmpty >= Math.max(2, Math.ceil(cells.length / 2));
      const hasKnownField = cells.some(c => c !== "" && autoMapHeader(c) !== null);
      if (majorityFilled && hasKnownField) return i;
    }
    return 0;
  };

  /** Build headers + row objects treating rows[index] as the header row. */
  const applyHeaderRow = (rows: string[][], index: number) => {
    const headerCells = (rows[index] ?? []).map(c => (c ?? "").trim());
    // Ensure non-empty, unique header names
    const seen = new Map<string, number>();
    const fields = headerCells.map((c, i) => {
      let name = c !== "" ? c : `Column ${i + 1}`;
      const count = seen.get(name) ?? 0;
      seen.set(name, count + 1);
      if (count > 0) name = `${name} (${count + 1})`;
      return name;
    });

    // Data ends at the first fully-blank row after the header — anything
    // beyond it is a footer block (repeated title, copyright, "Generated
    // by ..." lines) and must not be imported.
    const body: string[][] = [];
    for (const r of rows.slice(index + 1)) {
      const isBlank = r.every(c => (c ?? "").trim() === "");
      if (isBlank) break;
      body.push(r);
    }
    const dataRows = body.map(r => {
      const obj: Record<string, any> = {};
      fields.forEach((f, i) => { obj[f] = r[i] ?? ""; });
      return obj;
    });

    // Metadata rows above the header often carry the report period, e.g.
    // "Date Range: 01 Jul 2026 - 31 Jul 2026" — use its end date as the
    // snapshot date for rollup (GRI Summary) imports.
    let detectedDate: string | null = null;
    for (const r of rows.slice(0, index)) {
      const line = r.map(c => (c ?? "").trim()).filter(Boolean).join(" ");
      const m = line.match(/date\s*range\s*:?\s*(.+?)\s*[-–]\s*(.+)$/i);
      if (m) {
        const parsed = parseDayMonthYear(m[2]!.trim());
        if (parsed) {
          detectedDate = parsed;
          break;
        }
      }
    }
    setReportDate(detectedDate);

    setHeaderRowIndex(index);
    setHeaders(fields);
    setParsedData(dataRows);

    // Init mapping: saved mapping first, then auto-map the rest
    const mapping: Record<string, string> = {};
    // Rollup reports repeat "Change" three times (after Index, Reviews and
    // Mentions), so duplicate headers must be resolved by POSITION: each
    // Change column belongs to the closest preceding base column.
    let lastBase: string | null = null;
    for (const header of fields) {
      const compact = header.toLowerCase().replace(/\s*\(\d+\)$/, "").replace(/[^a-z0-9]/g, "");
      const saved = mappingData?.mapping?.[header];
      const auto = autoMapHeader(header);
      if (feedType === "griSummary" && /^change/.test(compact)) {
        const target =
          lastBase === "gri" ? "griChange" :
          lastBase === "reviews" ? "reviewsChange" :
          lastBase === "mentions" ? "mentionsChange" : null;
        if (target) mapping[header] = target;
        continue;
      }
      // A previously saved mapping could have wrongly captured a
      // "Response Date" column as the main date; the auto-mapper now
      // knows better, so let it correct that specific stale case.
      const staleSavedDate = saved === "date" && auto === "respondedDate";
      if (saved && saved !== "ignore" && !staleSavedDate) mapping[header] = saved;
      else if (auto) mapping[header] = auto;
      if (auto && ["gri", "reviews", "mentions"].includes(auto)) lastBase = auto;
    }
    setLocalMapping(mapping);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = e.target.files?.[0];
    if (!uploaded) return;
    setFile(uploaded);
    setImportResult(null);
    setWorkbookPlans(null);
    setSheetResults(null);

    // Native Excel workbooks: read ALL sheets and shape-detect each one —
    // ReviewPro exports often carry a "Summary" AND a "Sources" sheet that
    // would be lost in a single-CSV conversion.
    if (isExcelFile(uploaded.name)) {
      setHeaders([]);
      setParsedData([]);
      setQuestionFile(null);
      readWorkbook(uploaded)
        .then((sheets) => {
          setWorkbookPlans(sheets.map((s) => buildSheetPlan(s.name, s.rows)));
        })
        .catch((err) => {
          console.error(err);
          setWorkbookPlans([{
            name: uploaded.name, type: "unknown", rowCount: 0, reportDate: null,
            note: "Could not read this Excel file",
          }]);
        });
      return;
    }

    Papa.parse<string[]>(uploaded, {
      header: false,
      // Keep blank lines: the first fully-blank row after the data marks
      // where a trailing footer block begins.
      skipEmptyLines: false,
      complete: (results) => {
        const rows = (results.data as string[][]).filter(r => Array.isArray(r));
        setRawRows(rows);
        if (rows.length === 0) {
          setHeaders([]);
          setParsedData([]);
          setQuestionFile(null);
          return;
        }
        if (feedType === "surveyQuestions") {
          // Block-structured "Results By Questions" export: repeating
          // headers and sub-sections — no single header row to map.
          setHeaders([]);
          setParsedData([]);
          setQuestionFile(parseQuestionFile(rows));
          return;
        }
        setQuestionFile(null);
        applyHeaderRow(rows, detectHeaderRow(rows));
      }
    });
  };

  const handleMappingChange = (header: string, targetField: string) => {
    setLocalMapping(prev => ({ ...prev, [header]: targetField }));
  };

  const handleImportQuestions = async () => {
    if (!questionFile) return;
    try {
      const result = await importRows.mutateAsync({
        data: { feedType: "surveyQuestions", rows: toImportRows(questionFile) },
      });
      setImportResult(result);
      setQuestionFile(null);
      queryClient.invalidateQueries({ queryKey: getGetDataStatusQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetOverviewQueryKey({}) });
    } catch (err) {
      console.error(err);
    }
  };

  const handleImportWorkbook = async () => {
    if (!workbookPlans) return;
    const results: Array<{ name: string; typeLabel: string; result?: any; note?: string }> = [];
    for (const plan of workbookPlans) {
      if (plan.type === "unknown" || !plan.rows || plan.rows.length === 0) {
        results.push({
          name: plan.name,
          typeLabel: SHEET_TYPE_LABELS[plan.type],
          note: plan.note ?? "No importable rows found",
        });
        continue;
      }
      try {
        const result = await importRows.mutateAsync({
          data: { feedType: plan.type, rows: plan.rows },
        });
        results.push({ name: plan.name, typeLabel: SHEET_TYPE_LABELS[plan.type], result });
      } catch (err: any) {
        results.push({
          name: plan.name,
          typeLabel: SHEET_TYPE_LABELS[plan.type],
          note: `Import failed: ${err?.message ?? "unknown error"}`,
        });
      }
    }
    setSheetResults(results);
    setWorkbookPlans(null);
    queryClient.invalidateQueries({ queryKey: getGetDataStatusQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetOverviewQueryKey({}) });
  };

  const handleImport = async () => {
    // 1. Save mapping
    await saveMapping.mutateAsync({ 
      feedType, 
      data: { mapping: localMapping } 
    });

    // 2. Transform rows based on mapping
    const mappedRows = parsedData
      .map(row => {
        const mappedRow: Record<string, any> = {};
        Object.entries(localMapping).forEach(([header, target]) => {
          if (target && target !== "ignore" && row[header] !== undefined) {
            mappedRow[target] = row[header];
          }
        });
        // Rollup imports: stamp each row with the report period's end date
        // (detected from the file's "Date Range" metadata) when the file
        // itself has no date column.
        if (feedType === "griSummary" && !mappedRow.date && reportDate) {
          mappedRow.date = reportDate;
        }
        return mappedRow;
      })
      // Drop rows where every mapped cell is empty (stray separators)
      .filter(row => Object.entries(row).some(([k, v]) => k !== "date" && String(v ?? "").trim() !== ""));

    // 3. Send to API
    try {
      const result = await importRows.mutateAsync({
        data: { feedType, rows: mappedRows }
      });
      setImportResult(result);
      queryClient.invalidateQueries({ queryKey: getGetDataStatusQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetOverviewQueryKey({}) });
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Data Import</h1>
        <p className="text-muted-foreground mt-1">Upload flat files to update metrics and sentiment history.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>1. Select Source Type</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex gap-4">
            <Button 
              variant={feedType === "surveys" ? "default" : "outline"}
              onClick={() => { setFeedType("surveys"); setFile(null); setHeaders([]); setImportResult(null); }}
              className="w-48"
            >
              Post-Stay Surveys
            </Button>
            <Button 
              variant={feedType === "reviews" ? "default" : "outline"}
              onClick={() => { setFeedType("reviews"); setFile(null); setHeaders([]); setImportResult(null); }}
              className="w-48"
            >
              Public Reviews & GRI
            </Button>
            <Button 
              variant={feedType === "griSummary" ? "default" : "outline"}
              onClick={() => { setFeedType("griSummary"); setFile(null); setHeaders([]); setImportResult(null); setQuestionFile(null); }}
              className="w-48"
            >
              GRI Summary
            </Button>
            <Button
              variant={feedType === "surveyQuestions" ? "default" : "outline"}
              onClick={() => { setFeedType("surveyQuestions"); setFile(null); setHeaders([]); setImportResult(null); setQuestionFile(null); }}
              className="w-48"
            >
              Survey Results by Question
            </Button>
          </div>
          {feedType === "surveyQuestions" && (
            <p className="text-sm text-muted-foreground mt-3">
              ReviewPro "Results By Questions" export: question blocks with repeating headers and
              per-hotel sub-sections. Hotels are matched by hotel name (never created). Updates
              question metrics (e.g. Problem Resolution) and imports guest comments into sentiment analysis.
            </p>
          )}
          {feedType === "griSummary" && (
            <p className="text-sm text-muted-foreground mt-3">
              Hotel-level rollup report (one row per hotel: Index, Reviews, Mentions, Goal). Updates each
              hotel's GRI score, volumes and GRI target — no review text or sentiment.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Upload File</CardTitle>
          <CardDescription>
            Supports .csv and native Excel (.xlsx) exports from ReviewPro or similar reporting tools.
            Excel workbooks are read whole: every sheet is detected and imported — including
            multi-sheet reports like "Summary" + "Sources".
          </CardDescription>
        </CardHeader>
        <CardContent>
           <div className="flex items-center justify-center w-full">
            <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 bg-card border-border transition-colors">
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <FileSpreadsheet className="w-8 h-8 mb-3 text-muted-foreground" />
                <p className="mb-2 text-sm text-muted-foreground"><span className="font-semibold text-foreground">Click to upload</span> or drag and drop</p>
                <p className="text-xs text-muted-foreground">{file ? file.name : "CSV or Excel (.xlsx / .xls)"}</p>
              </div>
              <Input type="file" className="hidden" accept=".csv,.xlsx,.xls" onChange={handleFileUpload} />
            </label>
          </div>
        </CardContent>
      </Card>

      {workbookPlans && !sheetResults && (
        <Card>
          <CardHeader>
            <CardTitle>3. Detected Sheets</CardTitle>
            <CardDescription>
              Every sheet in the workbook was analyzed — recognized sheets are routed to the
              matching importer automatically; unrecognized sheets are skipped.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border rounded-md overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Sheet</TableHead>
                    <TableHead>Detected As</TableHead>
                    <TableHead className="text-right">Rows</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workbookPlans.map((p, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium text-sm">{p.name}</TableCell>
                      <TableCell className={`text-sm ${p.type === "unknown" ? "text-amber-600 dark:text-amber-400" : ""}`}>
                        {SHEET_TYPE_LABELS[p.type]}
                      </TableCell>
                      <TableCell className="text-right text-sm">{p.rowCount}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {[p.note, p.reportDate ? `Period end: ${p.reportDate}` : null].filter(Boolean).join(" · ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex justify-end">
              <Button
                onClick={handleImportWorkbook}
                size="lg"
                disabled={importRows.isPending || workbookPlans.every((p) => p.type === "unknown" || !p.rows?.length)}
              >
                <Upload className="h-4 w-4 mr-2" />
                {importRows.isPending ? "Importing..." : "Process Import"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {sheetResults && (
        <Card className="border-emerald-200 dark:border-emerald-900 overflow-hidden">
          <div className="bg-emerald-50 dark:bg-emerald-950/40 p-6">
            <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400 mb-4">
              <CheckCircle2 className="h-6 w-6" />
              <h2 className="text-xl font-bold tracking-tight">Workbook Import Complete</h2>
            </div>
            <div className="space-y-4">
              {sheetResults.map((s, i) => (
                <div key={i} className="bg-emerald-100/50 dark:bg-emerald-900/50 p-4 rounded-lg text-sm text-emerald-800 dark:text-emerald-300">
                  <p className="font-semibold">
                    {s.name} <span className="font-normal opacity-80">— {s.typeLabel}</span>
                  </p>
                  {s.note && <p className="mt-1 text-amber-700 dark:text-amber-400">{s.note}</p>}
                  {s.result && (
                    <div className="mt-1 space-y-1">
                      <p>
                        Inserted <span className="font-semibold">{s.result.inserted}</span>
                        {" · "}Updated <span className="font-semibold">{s.result.updated}</span>
                        {" · "}Skipped <span className="font-semibold">{s.result.skipped}</span>
                        {" · "}Hotels matched <span className="font-semibold">{s.result.propertiesMatched ?? 0}</span>
                        {s.result.propertiesCreated?.length > 0 && (
                          <> {" · "}Created <span className="font-semibold">{s.result.propertiesCreated.length}</span></>
                        )}
                      </p>
                      {s.result.sourcesSummary && (
                        <p>
                          <span className="font-semibold">{s.result.sourcesSummary.hotelsUpdated}</span> hotels across{" "}
                          <span className="font-semibold">{s.result.sourcesSummary.channels}</span> review channels
                          {s.result.sourcesSummary.groupRowsSkipped > 0 && (
                            <> {" · "}group rows skipped: <span className="font-semibold">{s.result.sourcesSummary.groupRowsSkipped}</span></>
                          )}
                          {s.result.sourcesSummary.unmatchedHotels?.length > 0 && (
                            <span className="text-amber-700 dark:text-amber-400">
                              {" · "}unmatched hotels: {s.result.sourcesSummary.unmatchedHotels.join(", ")}
                            </span>
                          )}
                        </p>
                      )}
                      {s.result.countriesSummary && (
                        <p>
                          <span className="font-semibold">{s.result.countriesSummary.hotelsUpdated}</span> hotels across{" "}
                          <span className="font-semibold">{s.result.countriesSummary.countries}</span> guest countries
                          {s.result.countriesSummary.portfolioRowsStored > 0 && (
                            <> {" · "}portfolio rows stored: <span className="font-semibold">{s.result.countriesSummary.portfolioRowsStored}</span></>
                          )}
                          {s.result.countriesSummary.griRowsSkipped > 0 && (
                            <> {" · "}per-hotel GRI rows skipped: <span className="font-semibold">{s.result.countriesSummary.griRowsSkipped}</span></>
                          )}
                          {s.result.countriesSummary.unmatchedHotels?.length > 0 && (
                            <span className="text-amber-700 dark:text-amber-400">
                              {" · "}unmatched hotels: {s.result.countriesSummary.unmatchedHotels.join(", ")}
                            </span>
                          )}
                        </p>
                      )}
                      {s.result.questionSummary && (
                        <p>
                          {s.result.questionSummary.metrics?.map((m: any) => `${m.label}: ${m.hotels} hotels`).join(" · ")}
                          {" · "}{s.result.questionSummary.commentsInserted} comments added
                        </p>
                      )}
                      {s.result.errors?.length > 0 && (
                        <p className="text-amber-700 dark:text-amber-400">
                          {s.result.errors.length} row warning{s.result.errors.length === 1 ? "" : "s"} (first:{" "}
                          {s.result.errors[0].message})
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {questionFile && !importResult && (
        <Card>
          <CardHeader>
            <CardTitle>3. Detected Question Blocks</CardTitle>
            <CardDescription>
              The file was split into question blocks automatically — review what will be imported.
              {questionFile.periodEnd && (
                <> Report period: <span className="font-semibold text-foreground">
                  {questionFile.periodStart ?? "?"} → {questionFile.periodEnd}
                </span>.</>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {questionFile.blocks.length === 0 ? (
              <p className="text-sm text-rose-600 dark:text-rose-400">
                No question blocks were recognized in this file. Check that it is a ReviewPro
                "Results By Questions" export.
              </p>
            ) : (
              <div className="border rounded-md overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Question</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Rows</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {questionFile.blocks.map((b, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium text-sm">
                          {b.title}
                          {b.context && <div className="text-xs text-muted-foreground font-normal">{b.context}</div>}
                        </TableCell>
                        <TableCell className="text-sm">
                          {b.kind === "comment" ? "Guest comments" : b.kind === "score" ? "Score (1-5)" : "Choice (Yes/No)"}
                        </TableCell>
                        <TableCell className="text-right text-sm">
                          {b.kind === "comment"
                            ? `${b.comments.length} comments`
                            : `${b.stats.filter(s => !s.isGroupTotal).length} hotels${b.stats.some(s => s.isGroupTotal) ? " + group total" : ""}`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <div className="flex justify-end">
              <Button onClick={handleImportQuestions} size="lg" disabled={importRows.isPending || questionFile.blocks.length === 0}>
                <Upload className="h-4 w-4 mr-2" />
                {importRows.isPending ? "Importing..." : "Process Import"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {headers.length > 0 && !importResult && (
        <Card>
          <CardHeader>
            <CardTitle>3. Map Columns</CardTitle>
            <CardDescription>Map your CSV columns to the DimoDash data model. Columns were auto-matched where possible - review before importing.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between gap-4 rounded-md border bg-muted/40 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Using <span className="font-semibold text-foreground">row {headerRowIndex + 1}</span> as column headers
                {headerRowIndex > 0 && <> — {headerRowIndex} row{headerRowIndex > 1 ? "s" : ""} above it will be discarded</>}.
                {reportDate && <> Report period end date detected: <span className="font-semibold text-foreground">{reportDate}</span>.</>}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground whitespace-nowrap">Header row:</span>
                <Select
                  value={String(headerRowIndex)}
                  onValueChange={(val) => applyHeaderRow(rawRows, Number(val))}
                >
                  <SelectTrigger className="w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {rawRows.slice(0, 15).map((row, i) => (
                      <SelectItem key={i} value={String(i)}>
                        Row {i + 1}: {row.filter(c => (c ?? "").trim() !== "").slice(0, 3).join(", ").slice(0, 40) || "(empty)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="border rounded-md overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead className="w-1/2">CSV Column</TableHead>
                    <TableHead className="w-1/2">Map To Field</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {headers.map(header => (
                    <TableRow key={header}>
                      <TableCell className="font-medium text-sm">
                        {header}
                        <div className="text-xs text-muted-foreground font-normal mt-1 truncate max-w-xs">
                          e.g., {parsedData[0]?.[header]}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Select 
                          value={localMapping[header] || "ignore"} 
                          onValueChange={(val) => handleMappingChange(header, val)}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Ignore" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ignore">-- Ignore --</SelectItem>
                            {targetFields.map(tf => (
                              <SelectItem key={tf} value={tf}>{tf}</SelectItem>
                            ))}
                            {/* Allow dynamic indicators mapping for surveys */}
                            {feedType === "surveys" && (
                              <SelectItem value={`indicator:${header.toLowerCase().replace(/\s+/g, '')}`}>
                                Dynamic Indicator: {header}
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            
            <div className="flex justify-end">
              <Button onClick={handleImport} size="lg" disabled={importRows.isPending}>
                <Upload className="h-4 w-4 mr-2" />
                {importRows.isPending ? "Importing..." : "Process Import"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {importResult && (
        <Card className="border-emerald-200 dark:border-emerald-900 overflow-hidden">
          <div className="bg-emerald-50 dark:bg-emerald-950/40 p-6">
            <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400 mb-4">
              <CheckCircle2 className="h-6 w-6" />
              <h2 className="text-xl font-bold tracking-tight">Import Complete</h2>
            </div>
            <div className="grid grid-cols-3 gap-4 text-emerald-800 dark:text-emerald-300">
              <div className="bg-emerald-100/50 dark:bg-emerald-900/50 p-4 rounded-lg">
                <p className="text-sm font-medium opacity-80">Inserted</p>
                <p className="text-2xl font-bold">{importResult.inserted}</p>
              </div>
              <div className="bg-emerald-100/50 dark:bg-emerald-900/50 p-4 rounded-lg">
                <p className="text-sm font-medium opacity-80">Updated</p>
                <p className="text-2xl font-bold">{importResult.updated}</p>
              </div>
              <div className="bg-emerald-100/50 dark:bg-emerald-900/50 p-4 rounded-lg">
                <p className="text-sm font-medium opacity-80">Skipped</p>
                <p className="text-2xl font-bold">{importResult.skipped}</p>
              </div>
            </div>
            <div className="mt-4 text-sm text-emerald-800 dark:text-emerald-300 space-y-1">
              <p>
                Hotels matched to existing: <span className="font-semibold">{importResult.propertiesMatched ?? 0}</span>
                {" · "}New hotels created: <span className="font-semibold">{importResult.propertiesCreated?.length ?? 0}</span>
              </p>
              {importResult.propertiesCreated?.length > 0 && (
                <p className="text-xs opacity-80">Created: {importResult.propertiesCreated.join(", ")}</p>
              )}
            </div>
            {importResult.questionSummary && (
              <div className="mt-4 text-sm text-emerald-800 dark:text-emerald-300 space-y-1">
                {importResult.questionSummary.periodEnd && (
                  <p>
                    Reporting period: <span className="font-semibold">
                      {importResult.questionSummary.periodStart ?? "?"} → {importResult.questionSummary.periodEnd}
                    </span>
                  </p>
                )}
                {importResult.questionSummary.metrics?.map((m: any) => (
                  <p key={m.key}>
                    {m.label}: <span className="font-semibold">{m.hotels}</span> hotels updated
                  </p>
                ))}
                <p>
                  Guest comments: <span className="font-semibold">{importResult.questionSummary.commentsInserted}</span> added
                  {importResult.questionSummary.commentsUpdated > 0 && (
                    <>, <span className="font-semibold">{importResult.questionSummary.commentsUpdated}</span> updated (re-import)</>
                  )}
                </p>
                {importResult.questionSummary.unmatchedHotels?.length > 0 && (
                  <p className="text-amber-700 dark:text-amber-400">
                    Unmatched hotels (no existing hotel, rows skipped):{" "}
                    <span className="font-semibold">{importResult.questionSummary.unmatchedHotels.join(", ")}</span>
                  </p>
                )}
              </div>
            )}
            {importResult.errors?.length > 0 && (
              <div className="mt-6">
                <h4 className="font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-2 mb-2">
                  <AlertTriangle className="h-4 w-4" /> Errors ({importResult.errors.length})
                </h4>
                <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-md p-3 max-h-48 overflow-auto text-sm text-rose-800 dark:text-rose-300 space-y-1">
                  {importResult.errors.map((e: any, i: number) => (
                    <div key={i}>Row {e.row}: {e.message}</div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}