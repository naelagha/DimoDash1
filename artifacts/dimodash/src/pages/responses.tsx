import { useGetResponsesAnalytics, getGetResponsesAnalyticsQueryKey, useUpdateQueueItem, useDraftResponse } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber, cn } from "@/lib/utils";
import { Clock, MessageSquareWarning, Reply, RefreshCw, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

export default function ResponsesPage() {
  const searchParams = new URLSearchParams(window.location.search);
  const areaIdParam = searchParams.get('areaId');
  const areaId = areaIdParam && areaIdParam !== 'all' ? parseInt(areaIdParam, 10) : undefined;

  const { data: analytics, isLoading } = useGetResponsesAnalytics({ areaId }, { query: { queryKey: getGetResponsesAnalyticsQueryKey({ areaId }) } });
  const updateQueueItem = useUpdateQueueItem();
  const { toast } = useToast();
  const draftResponse = useDraftResponse();
  const queryClient = useQueryClient();

  const [activeDrafts, setActiveDrafts] = useState<Record<number, string>>({});
  const [isDrafting, setIsDrafting] = useState<Record<number, boolean>>({});

  if (isLoading || !analytics) {
    return <div className="animate-pulse space-y-6">
      <div className="h-8 w-48 bg-muted rounded"></div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[1,2,3].map(i => <div key={i} className="h-32 bg-muted rounded-lg"></div>)}
      </div>
    </div>;
  }

  const handleGenerateDraft = async (id: number, tone = 'professional') => {
    setIsDrafting(prev => ({ ...prev, [id]: true }));
    try {
      const result = await draftResponse.mutateAsync({ id, data: { tone } });
      setActiveDrafts(prev => ({ ...prev, [id]: result.draft }));
    } catch (e) {
      console.error(e);
    } finally {
      setIsDrafting(prev => ({ ...prev, [id]: false }));
    }
  };

  const handleMarkResponded = (id: number) => {
    updateQueueItem.mutate({ id, data: { status: 'responded', draft: activeDrafts[id] } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetResponsesAnalyticsQueryKey({ areaId }) });
        toast({ title: "Marked as responded", description: "The item has been moved out of the open queue." });
      },
      onError: () => {
        toast({ title: "Update failed", description: "Could not update the queue item. Try again." });
      }
    });
  };

  const openQueue = analytics.queue.filter(q => q.status === 'open');

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Service Recovery</h1>
        <p className="text-muted-foreground mt-1">Manage negative feedback and detractor surveys requiring attention.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded-lg">
              <Reply className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Response Rate</p>
              <h2 className="text-2xl font-bold">{formatNumber(analytics.responseRate)}%</h2>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 rounded-lg">
              <Clock className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Median Time</p>
              <h2 className="text-2xl font-bold">{formatNumber(analytics.medianResponseHours)} hrs <span className="text-sm font-normal text-muted-foreground">/ {analytics.slaHours} SLA</span></h2>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 flex items-center gap-4">
            <div className="p-3 bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 rounded-lg">
              <MessageSquareWarning className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Open Items</p>
              <h2 className="text-2xl font-bold">{openQueue.length}</h2>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <h3 className="text-xl font-semibold tracking-tight">Open Recovery Queue</h3>
        {openQueue.length === 0 ? (
           <div className="py-12 text-center text-muted-foreground border-2 border-dashed rounded-lg bg-card">
             <CheckCircle2 className="h-12 w-12 mx-auto text-emerald-500 mb-4 opacity-50" />
             <p className="text-lg font-medium">All caught up!</p>
             <p className="text-sm">No pending items in the service recovery queue.</p>
           </div>
        ) : (
          openQueue.map(item => (
            <Card key={item.id} className={cn("overflow-hidden border-l-4", item.severity === 'high' ? 'border-l-rose-500' : 'border-l-amber-500')}>
              <div className="p-6">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant={item.sourceType === 'survey' ? 'default' : 'secondary'}>{item.sourceType}</Badge>
                      <span className="font-semibold">{item.propertyName}</span>
                      <span className="text-sm text-muted-foreground">{new Date(item.date).toLocaleDateString()}</span>
                    </div>
                    <p className="text-lg font-medium">{item.summary}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.nps !== null && <Badge variant="outline">NPS: {item.nps}</Badge>}
                    {item.rating !== null && <Badge variant="outline">Rating: {item.rating}/5</Badge>}
                    {item.sentiment && (
                      <Badge className={cn(
                        item.sentiment === 'negative' ? 'bg-rose-100 text-rose-700 hover:bg-rose-200 border-none' : 
                        item.sentiment === 'neutral' ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-none' :
                        'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border-none'
                      )}>{item.sentiment}</Badge>
                    )}
                  </div>
                </div>
                
                <div className="bg-muted/50 p-4 rounded-md text-sm mb-4 border text-foreground/90">
                  "{item.text}"
                </div>

                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="text-sm font-semibold">Response Draft</h4>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => handleGenerateDraft(item.id, 'empathetic')} disabled={isDrafting[item.id]}>
                        <RefreshCw className={cn("h-3 w-3 mr-2", isDrafting[item.id] && "animate-spin")} />
                        AI Draft
                      </Button>
                    </div>
                  </div>
                  <Textarea 
                    placeholder="Write or generate a response..."
                    value={activeDrafts[item.id] ?? item.draft ?? ''}
                    onChange={(e) => setActiveDrafts({ ...activeDrafts, [item.id]: e.target.value })}
                    className="min-h-[100px]"
                  />
                  <div className="flex justify-end">
                    <Button onClick={() => handleMarkResponded(item.id)}>
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Mark Responded
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}