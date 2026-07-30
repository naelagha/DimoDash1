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

export default function UploadPage() {
  const [feedType, setFeedType] = useState<"surveys" | "reviews">("surveys");
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedData, setParsedData] = useState<any[]>([]);
  const [localMapping, setLocalMapping] = useState<Record<string, string>>({});
  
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
  const targetFields = feedType === "surveys" ? surveyFields : reviewFields;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = e.target.files?.[0];
    if (!uploaded) return;
    setFile(uploaded);
    setImportResult(null);

    Papa.parse(uploaded, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.meta.fields) {
          setHeaders(results.meta.fields);
        }
        setParsedData(results.data);
        
        // Init local mapping from saved
        if (mappingData?.mapping) {
          setLocalMapping(mappingData.mapping);
        }
      }
    });
  };

  const handleMappingChange = (header: string, targetField: string) => {
    setLocalMapping(prev => ({ ...prev, [header]: targetField }));
  };

  const handleImport = async () => {
    // 1. Save mapping
    await saveMapping.mutateAsync({ 
      feedType, 
      data: { mapping: localMapping } 
    });

    // 2. Transform rows based on mapping
    const mappedRows = parsedData.map(row => {
      const mappedRow: Record<string, any> = {};
      Object.entries(localMapping).forEach(([header, target]) => {
        if (target && target !== "ignore" && row[header] !== undefined) {
          mappedRow[target] = row[header];
        }
      });
      return mappedRow;
    });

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
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Upload File</CardTitle>
          <CardDescription>Supports .csv files exported from ReviewPro or standard PMS dumps.</CardDescription>
        </CardHeader>
        <CardContent>
           <div className="flex items-center justify-center w-full">
            <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 bg-card border-border transition-colors">
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <FileSpreadsheet className="w-8 h-8 mb-3 text-muted-foreground" />
                <p className="mb-2 text-sm text-muted-foreground"><span className="font-semibold text-foreground">Click to upload</span> or drag and drop</p>
                <p className="text-xs text-muted-foreground">{file ? file.name : "CSV files only"}</p>
              </div>
              <Input type="file" className="hidden" accept=".csv" onChange={handleFileUpload} />
            </label>
          </div>
        </CardContent>
      </Card>

      {headers.length > 0 && !importResult && (
        <Card>
          <CardHeader>
            <CardTitle>3. Map Columns</CardTitle>
            <CardDescription>Map your CSV columns to the Dimora data model.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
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