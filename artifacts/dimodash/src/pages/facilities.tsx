import { useGetFacilitiesAnalytics, getGetFacilitiesAnalyticsQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, getStatusColor, cn } from "@/lib/utils";
import { Waves, Briefcase, Target } from "lucide-react";

export default function FacilitiesPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: analytics, isLoading } = useGetFacilitiesAnalytics({ areaId }, { query: { queryKey: getGetFacilitiesAnalyticsQueryKey({ areaId }) } });

  if (isLoading || !analytics) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="h-[400px] bg-muted rounded-lg"></div>
        <div className="h-[400px] bg-muted rounded-lg"></div>
      </div>
    </div>;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Facility Performance</h1>
        <p className="text-muted-foreground mt-1">Satisfaction scores for specialized property facilities.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Waves className="h-5 w-5 text-blue-500" />
              Wellness Centers
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
             <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="font-semibold text-foreground">Property</TableHead>
                  <TableHead className="text-right font-semibold text-foreground">Responses</TableHead>
                  <TableHead className="text-right font-semibold text-foreground">Satisfaction</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {analytics.wellness.map(f => (
                  <TableRow key={f.propertyId}>
                    <TableCell className="font-medium">{f.name}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{formatNumber(f.responseCount, 0)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-col items-end">
                        <span className={cn("font-bold", getStatusColor(f.status, 'text'))}>
                          {formatNumber(f.satisfaction)}
                        </span>
                        <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                          <Target className="h-3 w-3" /> {formatNumber(f.target)}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {analytics.wellness.length === 0 && (
                   <TableRow>
                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">No wellness data available.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-amber-500" />
              Meeting Rooms
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
             <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="font-semibold text-foreground">Property</TableHead>
                  <TableHead className="text-right font-semibold text-foreground">Responses</TableHead>
                  <TableHead className="text-right font-semibold text-foreground">Satisfaction</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {analytics.meeting.map(f => (
                  <TableRow key={f.propertyId}>
                    <TableCell className="font-medium">{f.name}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{formatNumber(f.responseCount, 0)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-col items-end">
                        <span className={cn("font-bold", getStatusColor(f.status, 'text'))}>
                          {formatNumber(f.satisfaction)}
                        </span>
                        <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                          <Target className="h-3 w-3" /> {formatNumber(f.target)}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {analytics.meeting.length === 0 && (
                   <TableRow>
                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">No meeting room data available.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}