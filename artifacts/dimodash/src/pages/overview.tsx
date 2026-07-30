import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useGetOverview, getGetOverviewQueryKey, useCreateQiProject } from "@workspace/api-client-react";
import { formatNumber, getStatusColor, cn } from "@/lib/utils";
import { Link, useLocation } from "wouter";
import { Target, TrendingUp, FolderKanban } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

// Plain SVG trend chart: a polyline through the points plus visible dots and
// value labels. No chart library involved, so it always draws.
function TrendChart({ data, domain }: { data: { date: string; value: number }[]; domain: [number, number] }) {
  const W = 720;
  const H = 300;
  const PAD = { top: 24, right: 24, bottom: 32, left: 44 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const [min, max] = domain;
  const span = max - min || 1;

  const x = (i: number) => PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => PAD.top + (1 - (Math.min(Math.max(v, min), max) - min) / span) * innerH;

  const points = data.map((p, i) => ({ ...p, cx: x(i), cy: y(p.value) }));
  const ticks = [max, min + span / 2, min];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Performance trend">
      {/* gridlines + y labels */}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
          <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="#64748b">{formatNumber(t)}</text>
        </g>
      ))}
      {/* line */}
      {points.length > 1 && (
        <polyline
          points={points.map((p) => `${p.cx},${p.cy}`).join(' ')}
          fill="none"
          stroke="#2563eb"
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {/* dots + labels */}
      {points.map((p) => (
        <g key={p.date}>
          <circle cx={p.cx} cy={p.cy} r={5} fill="#2563eb" stroke="#ffffff" strokeWidth={2} />
          <text x={p.cx} y={p.cy - 12} textAnchor="middle" fontSize={13} fontWeight={600} fill="#0f172a">{formatNumber(p.value)}</text>
          <text x={p.cx} y={H - 10} textAnchor="middle" fontSize={11} fill="#64748b">{p.date}</text>
        </g>
      ))}
    </svg>
  );
}

export default function OverviewPage() {
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: overview, isLoading } = useGetOverview({ areaId }, { query: { queryKey: getGetOverviewQueryKey({ areaId }) } });
  const [selectedMetric, setSelectedMetric] = useState<string>("nps");
  
  const createQiProject = useCreateQiProject();

  if (isLoading || !overview) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {[1,2,3,4].map(i => <div key={i} className="h-32 bg-muted rounded-lg"></div>)}
      </div>
    </div>;
  }

  const handleStartProject = (propertyId: number, metricKey: string) => {
    createQiProject.mutate({ data: { propertyId, metricKey, title: `Improve ${metricKey}` } }, {
      onSuccess: (project) => {
        setLocation(`/quality/${project.id}`);
      }
    });
  };

  // The API returns fixed time buckets with `value: null` when a bucket has
  // no data; Recharts draws nothing across nulls, so keep only real points.
  const rawTrend = overview.trends[selectedMetric as keyof typeof overview.trends] || [];
  const chartData = rawTrend
    .filter((p) => p.value !== null && p.value !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date));
  const METRIC_DOMAINS: Record<string, [number, number]> = {
    nps: [-100, 100],
    gri: [0, 100],
    problemResolution: [0, 5],
    cleanliness: [0, 5],
  };
  const yDomain = METRIC_DOMAINS[selectedMetric] ?? [0, 100];

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Command Center</h1>
          <p className="text-muted-foreground mt-1">Period: {overview.period}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {overview.kpis.map(kpi => (
          <Card key={kpi.key} className={cn("overflow-hidden border-t-4", getStatusColor(kpi.status, 'border'))}>
            <CardContent className="p-6">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">{kpi.label}</p>
                  <div className="flex items-baseline gap-2 mt-2">
                    <h2 className="text-3xl font-bold tracking-tight">{formatNumber(kpi.value)}</h2>
                    {kpi.delta !== null && (
                      <span className={cn("text-sm font-medium", kpi.delta > 0 ? "text-emerald-600" : kpi.delta < 0 ? "text-rose-600" : "text-muted-foreground")}>
                        {kpi.delta > 0 ? '+' : ''}{formatNumber(kpi.delta)}
                      </span>
                    )}
                  </div>
                </div>
                <div className={cn("px-2.5 py-1 rounded-full text-xs font-semibold", getStatusColor(kpi.status, 'bg'), getStatusColor(kpi.status, 'text'))}>
                  {kpi.target ? `Target: ${formatNumber(kpi.target)}` : 'No Target'}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="col-span-1 lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle>Performance Trends</CardTitle>
            <div className="w-48">
              <Select value={selectedMetric} onValueChange={setSelectedMetric}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nps">NPS</SelectItem>
                  <SelectItem value="problemResolution">Problem Resolution</SelectItem>
                  <SelectItem value="cleanliness">Cleanliness</SelectItem>
                  <SelectItem value="gri">GRI</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="mt-4 w-full" style={{ height: 300 }}>
              {chartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground border-2 border-dashed rounded-lg">
                  No data for this metric yet.
                </div>
              ) : (
                <TrendChart data={chartData as { date: string; value: number }[]} domain={yDomain} />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>NPS Composition</CardTitle>
          </CardHeader>
          <CardContent>
            {(() => {
              const c = overview.npsComposition;
              const total = c.promoters + c.passives + c.detractors;
              const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
              const rows = [
                { label: "Promoters", value: pct(c.promoters), text: "text-emerald-600", bar: "bg-emerald-500" },
                { label: "Passives", value: pct(c.passives), text: "text-amber-600", bar: "bg-amber-500" },
                { label: "Detractors", value: pct(c.detractors), text: "text-rose-600", bar: "bg-rose-500" },
              ];
              return (
                <div className="space-y-4 mt-2">
                  {rows.map((r, i) => (
                    <div key={r.label} className={i > 0 ? "pt-2" : undefined}>
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-muted-foreground">{r.label}</span>
                        <span className={`font-medium ${r.text}`}>{r.value}%</span>
                      </div>
                      <div className="w-full bg-secondary rounded-full h-2">
                        <div className={`${r.bar} h-2 rounded-full`} style={{ width: `${r.value}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Priority Actions</CardTitle>
          </CardHeader>
          <CardContent>
            {overview.priorityActions.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                No priority actions right now. Excellent!
              </div>
            ) : (
              <div className="space-y-4">
                {overview.priorityActions.map((action, idx) => (
                  <div key={idx} className="flex items-center justify-between p-4 rounded-lg border bg-card hover:bg-muted/50 transition-colors">
                    <div>
                      <h4 className="font-medium">{action.propertyName}</h4>
                      <p className="text-sm text-muted-foreground mt-1">
                        <span className="font-medium text-foreground">{action.metricLabel}</span>: {formatNumber(action.value)} (Target: {formatNumber(action.target)})
                      </p>
                    </div>
                    <Button size="sm" onClick={() => handleStartProject(action.propertyId, action.metricKey)}>
                      <FolderKanban className="h-4 w-4 mr-2" />
                      Start Project
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Area Leaderboard</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {overview.leaderboard.map(row => (
                <div key={row.areaId} className="flex items-center justify-between p-3 border-b last:border-0">
                  <div>
                    <h4 className="font-medium">{row.areaName}</h4>
                    <p className="text-xs text-muted-foreground">{row.vpName} - {row.propertyCount} properties</p>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-lg">{formatNumber(row.nps)} <span className="text-xs font-normal text-muted-foreground">NPS</span></div>
                    <div className="text-sm text-muted-foreground">{formatNumber(row.gri)} GRI</div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}