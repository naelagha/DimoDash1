import { useGetSentiment, getGetSentimentQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, PieChart, Pie, Cell as PieCell } from "recharts";
import { MessageSquare } from "lucide-react";

export default function SentimentPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: sentiment, isLoading } = useGetSentiment({ areaId }, { query: { queryKey: getGetSentimentQueryKey({ areaId }) } });

  if (isLoading || !sentiment) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="h-[400px] bg-muted rounded-lg"></div>
    </div>;
  }

  // Zero-value slices break Recharts pie rendering (a single remaining slice
  // with a paddingAngle degenerates and draws nothing), so drop them and only
  // pad when there is more than one slice.
  const pieData = [
    { name: 'Positive', value: sentiment.breakdown.positive, color: '#10b981' },
    { name: 'Neutral', value: sentiment.breakdown.neutral, color: '#94a3b8' },
    { name: 'Negative', value: sentiment.breakdown.negative, color: '#f43f5e' },
  ].filter((s) => s.value > 0);

  const paretoData = sentiment.priorities
    .filter((p) => p.negativeMentions > 0)
    .sort((a, b) => b.negativeMentions - a.negativeMentions);

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Sentiment Analysis</h1>
        <p className="text-muted-foreground mt-1">Based on {sentiment.totalComments} total comments in the period.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Overall Sentiment</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-center items-center" style={{ height: 300 }}>
            {pieData.length === 0 ? (
              <div className="text-muted-foreground text-sm">No comments in this period yet.</div>
            ) : (
              /* Explicit pixel height: percentage-based sizing can collapse the
                 responsive container to 0px when the parent's height isn't
                 resolved at mount, leaving a blank chart. */
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={pieData.length > 1 ? 5 : 0} dataKey="value">
                    {pieData.map((entry, index) => (
                      <PieCell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip 
                    contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px' }}
                    itemStyle={{ color: 'hsl(var(--foreground))' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 md:col-span-2">
          <CardHeader>
            <CardTitle>Priority Improvement Themes (Pareto)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="w-full" style={{ height: 300 }}>
              {paretoData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground border-2 border-dashed rounded-lg">
                  No negative themes in this period. Excellent!
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={paretoData} layout="vertical" margin={{ top: 8, right: 16, left: 40, bottom: 8 }} barCategoryGap="25%">
                    <XAxis type="number" hide allowDecimals={false} domain={[0, 'auto']} />
                    <YAxis dataKey="label" type="category" axisLine={false} tickLine={false} tick={{fill: 'hsl(var(--foreground))'}} width={120} />
                    <Tooltip 
                      cursor={{fill: 'hsl(var(--muted))'}}
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px' }}
                    />
                    <Bar dataKey="negativeMentions" name="Negative Mentions" radius={[0, 4, 4, 0]} maxBarSize={32}>
                      {paretoData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={index < 3 ? '#f43f5e' : '#fb7185'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {sentiment.perProperty.map(prop => (
          <Card key={prop.propertyId}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-muted-foreground" />
                {prop.name}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex w-full h-2 rounded-full overflow-hidden mt-2 mb-4">
                {(() => {
                  const total = prop.breakdown.positive + prop.breakdown.neutral + prop.breakdown.negative;
                  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0);
                  return (
                    <>
                      <div style={{ width: `${pct(prop.breakdown.positive)}%`, backgroundColor: '#10b981' }} />
                      <div style={{ width: `${pct(prop.breakdown.neutral)}%`, backgroundColor: '#94a3b8' }} />
                      <div style={{ width: `${pct(prop.breakdown.negative)}%`, backgroundColor: '#f43f5e' }} />
                    </>
                  );
                })()}
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Top Negative Themes</p>
                {prop.topThemes.slice(0, 3).map(t => (
                  <div key={t.theme} className="flex justify-between text-sm">
                    <span>{t.label}</span>
                    <span className="text-rose-600 font-medium">{t.negativeMentions}</span>
                  </div>
                ))}
                {prop.topThemes.length === 0 && <p className="text-sm text-muted-foreground">No significant negative themes.</p>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}