import { useGetSentiment, getGetSentimentQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

  const overallTotal = sentiment.breakdown.positive + sentiment.breakdown.neutral + sentiment.breakdown.negative;
  const overallRows = [
    { name: 'Positive', value: sentiment.breakdown.positive, color: '#10b981', text: 'text-emerald-600' },
    { name: 'Neutral', value: sentiment.breakdown.neutral, color: '#94a3b8', text: 'text-slate-500' },
    { name: 'Negative', value: sentiment.breakdown.negative, color: '#f43f5e', text: 'text-rose-600' },
  ];
  const overallPct = (n: number) => (overallTotal > 0 ? (n / overallTotal) * 100 : 0);

  const paretoData = sentiment.priorities
    .filter((p) => p.negativeMentions > 0)
    .sort((a, b) => b.negativeMentions - a.negativeMentions);
  const maxMentions = paretoData.length > 0 ? paretoData[0].negativeMentions : 0;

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
          <CardContent>
            {overallTotal === 0 ? (
              <div className="py-12 text-center text-muted-foreground text-sm">No comments in this period yet.</div>
            ) : (
              <div className="space-y-6 mt-2">
                {/* Stacked split bar — same plain-div pattern as the per-property bars */}
                <div className="flex w-full h-3 rounded-full overflow-hidden">
                  {overallRows.map((r) => (
                    <div key={r.name} style={{ width: `${overallPct(r.value)}%`, backgroundColor: r.color }} />
                  ))}
                </div>
                <div className="space-y-4">
                  {overallRows.map((r) => (
                    <div key={r.name}>
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-muted-foreground flex items-center gap-2">
                          <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: r.color }} />
                          {r.name}
                        </span>
                        <span className={`font-medium ${r.text}`}>
                          {Math.round(overallPct(r.value))}% <span className="text-muted-foreground font-normal">({r.value})</span>
                        </span>
                      </div>
                      <div className="w-full bg-secondary rounded-full h-2">
                        <div className="h-2 rounded-full" style={{ width: `${overallPct(r.value)}%`, backgroundColor: r.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-1 md:col-span-2">
          <CardHeader>
            <CardTitle>Priority Improvement Themes (Pareto)</CardTitle>
          </CardHeader>
          <CardContent>
            {paretoData.length === 0 ? (
              <div className="py-12 flex items-center justify-center text-muted-foreground border-2 border-dashed rounded-lg">
                No negative themes in this period. Excellent!
              </div>
            ) : (
              <div className="space-y-4 mt-2">
                {paretoData.map((p, index) => (
                  <div key={p.theme ?? p.label} className="flex items-center gap-3">
                    <span className="w-40 shrink-0 text-sm text-foreground truncate" title={p.label}>{p.label}</span>
                    <div className="flex-1 bg-secondary rounded-full h-4">
                      <div
                        className="h-4 rounded-full"
                        style={{
                          width: `${maxMentions > 0 ? (p.negativeMentions / maxMentions) * 100 : 0}%`,
                          minWidth: p.negativeMentions > 0 ? 6 : 0,
                          backgroundColor: index < 3 ? '#f43f5e' : '#fb7185',
                        }}
                      />
                    </div>
                    <span className="w-8 shrink-0 text-right text-sm font-medium text-rose-600">{p.negativeMentions}</span>
                  </div>
                ))}
              </div>
            )}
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