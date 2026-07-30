import { useListRestaurants, getListRestaurantsQueryKey, useGetRestaurantPerformance, getGetRestaurantPerformanceQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, cn } from "@/lib/utils";
import { Utensils } from "lucide-react";

export default function RestaurantsPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: performance, isLoading } = useGetRestaurantPerformance({ areaId }, { query: { queryKey: getGetRestaurantPerformanceQueryKey({ areaId }) } });

  if (isLoading || !performance) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="h-[400px] bg-muted rounded-lg"></div>
    </div>;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">F&B Performance</h1>
        <p className="text-muted-foreground mt-1">Restaurant Reputation (GRI) across the portfolio.</p>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="font-semibold text-foreground">Restaurant</TableHead>
                <TableHead className="font-semibold text-foreground">Property</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Reviews</TableHead>
                <TableHead className="text-right font-semibold text-foreground">GRI Score</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Trend</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {performance.map(r => (
                <TableRow key={r.restaurantId}>
                  <TableCell className="font-medium flex items-center gap-2">
                    <Utensils className="h-4 w-4 text-muted-foreground" />
                    {r.name}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.propertyName}</TableCell>
                  <TableCell className="text-right font-medium">{formatNumber(r.reviewCount, 0)}</TableCell>
                  
                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className="font-bold text-lg">
                        {formatNumber(r.gri)}
                      </span>
                      {r.delta !== null && (
                        <span className={cn("text-[11px] font-medium flex items-center gap-1", r.delta > 0 ? "text-emerald-600" : r.delta < 0 ? "text-rose-600" : "text-muted-foreground")}>
                          {r.delta > 0 ? '+' : ''}{formatNumber(r.delta)} vs last
                        </span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell className="text-right align-middle w-32">
                    {/* Simplified sparkline representation using a pure flex container */}
                    <div className="flex items-end justify-end h-8 gap-[2px] opacity-70">
                      {r.spark.map((val, i) => {
                        const min = Math.min(...r.spark);
                        const max = Math.max(...r.spark);
                        const heightPct = max === min ? 50 : ((val - min) / (max - min)) * 100;
                        return (
                          <div 
                            key={i} 
                            className="w-1.5 bg-primary rounded-t-sm" 
                            style={{ height: `${Math.max(10, heightPct)}%` }}
                            title={`Score: ${val.toFixed(1)}`}
                          />
                        )
                      })}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {performance.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                    No restaurant data available for this selection.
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