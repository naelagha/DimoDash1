import { Fragment, useState } from "react";
import {
  useGetPropertyScores,
  getGetPropertyScoresQueryKey,
  useGetPropertyChannels,
  getGetPropertyChannelsQueryKey,
  useGetPropertyCountries,
  getGetPropertyCountriesQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, getStatusColor, cn } from "@/lib/utils";
import { Building, Target, ChevronDown, ChevronRight, TrendingDown, TrendingUp } from "lucide-react";

function Delta({ value }: { value: number | null | undefined }) {
  if (value == null || value === 0) return null;
  const up = value > 0;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[11px]", up ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
      {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {up ? "+" : ""}{formatNumber(value)}
    </span>
  );
}

/** Guest-origin (country/market) breakdown (from the "Countries Areas" sheet import). */
function CountryPanel({ propertyId }: { propertyId: number }) {
  const { data, isLoading } = useGetPropertyCountries(propertyId, {
    query: { queryKey: getGetPropertyCountriesQueryKey(propertyId) },
  });
  if (isLoading) return <div className="h-10 animate-pulse bg-muted rounded" />;
  if (!data || data.countries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-1">
        No guest-origin data yet — import a ReviewPro "Reviews / Results" workbook (Countries Areas sheet) to see top markets.
      </p>
    );
  }
  const top = data.countries.slice(0, 10);
  const maxReviews = Math.max(...top.map((c) => c.reviews ?? 0), 1);
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        Top guest markets{data.periodEnd ? ` — period ending ${data.periodEnd}` : ""}
        {data.countries.length > top.length ? ` (top ${top.length} of ${data.countries.length})` : ""}
      </p>
      <div className="grid grid-cols-[minmax(9rem,1.2fr)_minmax(8rem,1fr)_6rem_5rem_5rem] gap-x-4 gap-y-1.5 items-center text-sm">
        <span className="text-[11px] font-medium text-muted-foreground">Country</span>
        <span className="text-[11px] font-medium text-muted-foreground">Share of reviews</span>
        <span className="text-[11px] font-medium text-muted-foreground text-right">Index</span>
        <span className="text-[11px] font-medium text-muted-foreground text-right">Reviews</span>
        <span className="text-[11px] font-medium text-muted-foreground text-right">Mentions</span>
        {top.map((c) => (
          <Fragment key={c.country}>
            <span className="font-medium truncate">{c.country}</span>
            <span className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
              <span className="bg-sky-500" style={{ width: `${((c.reviews ?? 0) / maxReviews) * 100}%` }} />
            </span>
            <span className="text-right">
              <span className="font-semibold">{formatNumber(c.gri)}</span> <Delta value={c.griChange} />
            </span>
            <span className="text-right">
              {c.reviews ?? "–"} <Delta value={c.reviewsChange} />
            </span>
            <span className="text-right">
              {c.mentions != null ? formatNumber(c.mentions) : "–"} <Delta value={c.mentionsChange} />
            </span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** Per-review-channel reputation breakdown (from the "Sources" sheet import). */
function ChannelBreakdown({ propertyId, colSpan }: { propertyId: number; colSpan: number }) {
  const { data, isLoading } = useGetPropertyChannels(propertyId, {
    query: { queryKey: getGetPropertyChannelsQueryKey(propertyId) },
  });
  return (
    <TableRow className="bg-muted/30 hover:bg-muted/30">
      <TableCell colSpan={colSpan} className="p-4 space-y-5">
        {isLoading ? (
          <div className="h-16 animate-pulse bg-muted rounded" />
        ) : !data || data.channels.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">
            No per-channel data yet — import a ReviewPro "Reviews / Results" workbook (Sources sheet) to see the breakdown by Google, Booking.com, Tripadvisor, etc.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Review channels{data.periodEnd ? ` — period ending ${data.periodEnd}` : ""}
            </p>
            <div className="grid grid-cols-[minmax(7rem,1fr)_6rem_5rem_minmax(8rem,1.2fr)_5rem] gap-x-4 gap-y-1.5 items-center text-sm">
              <span className="text-[11px] font-medium text-muted-foreground">Channel</span>
              <span className="text-[11px] font-medium text-muted-foreground text-right">Index</span>
              <span className="text-[11px] font-medium text-muted-foreground text-right">Reviews</span>
              <span className="text-[11px] font-medium text-muted-foreground">Pos / Neu / Neg</span>
              <span className="text-[11px] font-medium text-muted-foreground text-right">Mentions</span>
              {data.channels.map((c) => {
                const pos = c.positivePct ?? 0;
                const neu = c.neutralPct ?? 0;
                const neg = c.negativePct ?? 0;
                const total = pos + neu + neg;
                const belowGoal = c.gri != null && c.goal != null && c.gri < c.goal;
                return (
                  <Fragment key={c.channel}>
                    <span className="font-medium truncate">{c.channel}</span>
                    <span className="text-right">
                      <span className={cn("font-semibold", belowGoal ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                        {formatNumber(c.gri)}
                      </span>
                      {c.goal != null && <span className="text-[10px] text-muted-foreground"> /{formatNumber(c.goal)}</span>}
                      {" "}<Delta value={c.griChange} />
                    </span>
                    <span className="text-right">
                      {c.reviews ?? "–"} <Delta value={c.reviewsChange} />
                    </span>
                    <span>
                      {total > 0 ? (
                        <span className="flex items-center gap-2">
                          <span className="flex h-2 w-full max-w-[8rem] overflow-hidden rounded-full bg-muted">
                            <span className="bg-emerald-500" style={{ width: `${(pos / total) * 100}%` }} />
                            <span className="bg-slate-400" style={{ width: `${(neu / total) * 100}%` }} />
                            <span className="bg-rose-500" style={{ width: `${(neg / total) * 100}%` }} />
                          </span>
                          <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                            {Math.round(pos)}/{Math.round(neu)}/{Math.round(neg)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">–</span>
                      )}
                    </span>
                    <span className="text-right">
                      {c.mentions != null ? formatNumber(c.mentions) : "–"} <Delta value={c.mentionsChange} />
                    </span>
                  </Fragment>
                );
              })}
            </div>
          </div>
        )}
        <CountryPanel propertyId={propertyId} />
      </TableCell>
    </TableRow>
  );
}

export default function PropertiesPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: properties, isLoading } = useGetPropertyScores({ areaId }, { query: { queryKey: getGetPropertyScoresQueryKey({ areaId }) } });
  const [expandedId, setExpandedId] = useState<number | null>(null);

  if (isLoading || !properties) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="h-[400px] bg-muted rounded-lg"></div>
    </div>;
  }

  // Find all unique indicator keys to create dynamic columns
  const indicatorKeys = new Set<string>();
  properties.forEach(p => {
    Object.keys(p.indicators).forEach(k => indicatorKeys.add(k));
  });
  const indicatorCols = Array.from(indicatorKeys);

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Property Scorecards</h1>
        <p className="text-muted-foreground mt-1">Detailed breakdown of all KPIs per hotel.</p>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="font-semibold text-foreground">Property</TableHead>
                <TableHead className="font-semibold text-foreground">Area</TableHead>
                <TableHead className="text-right font-semibold text-foreground">NPS</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Resolution</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Cleanliness</TableHead>
                <TableHead className="text-right font-semibold text-foreground">GRI</TableHead>
                {indicatorCols.map(col => (
                  <TableHead key={col} className="text-right text-xs capitalize">{col.replace(/([A-Z])/g, ' $1').trim()}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {properties.map(p => (
                <Fragment key={p.propertyId}>
                <TableRow
                  className="cursor-pointer"
                  onClick={() => setExpandedId(expandedId === p.propertyId ? null : p.propertyId)}
                >
                  <TableCell className="font-medium flex items-center gap-2">
                    {expandedId === p.propertyId
                      ? <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                      : <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />}
                    <Building className="h-4 w-4 text-muted-foreground" />
                    {p.name}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{p.areaName}</TableCell>
                  
                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className={cn("font-bold", getStatusColor(p.statuses['nps'], 'text'))}>
                        {formatNumber(p.nps)}
                      </span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Target className="h-3 w-3" /> {formatNumber(p.targets.nps)}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className={cn("font-bold", getStatusColor(p.statuses['problemResolution'], 'text'))}>
                        {formatNumber(p.problemResolution)}
                      </span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Target className="h-3 w-3" /> {formatNumber(p.targets.problemResolution)}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className={cn("font-bold", getStatusColor(p.statuses['cleanliness'], 'text'))}>
                        {formatNumber(p.cleanliness)}
                      </span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Target className="h-3 w-3" /> {formatNumber(p.targets.cleanliness)}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className={cn("font-bold", getStatusColor(p.statuses['gri'], 'text'))}>
                        {formatNumber(p.gri)}
                      </span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Target className="h-3 w-3" /> {formatNumber(p.targets.gri)}
                      </span>
                    </div>
                  </TableCell>

                  {indicatorCols.map(col => {
                    const val = p.indicators[col];
                    const target = p.targets.indicators[col];
                    // We don't have explicit status for each indicator in the top level object, but we can compute or just show value.
                    // The API doesn't return indicator statuses per property score directly in a separate map, wait, they might be in `statuses`.
                    const status = p.statuses[`indicator:${col}`] || 'none';
                    return (
                      <TableCell key={col} className="text-right">
                         <div className="flex flex-col items-end">
                          <span className={cn("font-medium", getStatusColor(status, 'text'))}>
                            {formatNumber(val)}
                          </span>
                          {target && (
                            <span className="text-[10px] text-muted-foreground">T: {formatNumber(target)}</span>
                          )}
                        </div>
                      </TableCell>
                    );
                  })}
                </TableRow>
                {expandedId === p.propertyId && (
                  <ChannelBreakdown propertyId={p.propertyId} colSpan={6 + indicatorCols.length} />
                )}
                </Fragment>
              ))}
              {properties.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6 + indicatorCols.length} className="text-center py-8 text-muted-foreground">
                    No properties found for this area.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}