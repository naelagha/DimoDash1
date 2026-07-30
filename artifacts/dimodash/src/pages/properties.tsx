import { useGetPropertyScores, getGetPropertyScoresQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, getStatusColor, cn } from "@/lib/utils";
import { Building, Target } from "lucide-react";

export default function PropertiesPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: properties, isLoading } = useGetPropertyScores({ areaId }, { query: { queryKey: getGetPropertyScoresQueryKey({ areaId }) } });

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
                <TableRow key={p.propertyId}>
                  <TableCell className="font-medium flex items-center gap-2">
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