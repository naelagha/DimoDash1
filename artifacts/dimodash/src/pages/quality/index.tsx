import { useListQiProjects, getListQiProjectsQueryKey, useCreateQiProject, useGetOverview, useListProperties, getListPropertiesQueryKey, useListIndicators, getListIndicatorsQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber, cn } from "@/lib/utils";
import { FolderKanban, Plus, Target, Clock, CheckCircle2, AlertTriangle, AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

export default function QualityPage() {
  const { data: projects, isLoading } = useListQiProjects({ query: { queryKey: getListQiProjectsQueryKey() } });
  const { data: overview } = useGetOverview({});
  const { data: properties } = useListProperties({ query: { queryKey: getListPropertiesQueryKey() } });
  const { data: indicators } = useListIndicators({ query: { queryKey: getListIndicatorsQueryKey() } });
  const createQiProject = useCreateQiProject();
  const queryClient = useQueryClient();

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newProp, setNewProp] = useState("");
  const [newMetric, setNewMetric] = useState("");

  if (isLoading || !projects) {
    return <div className="animate-pulse h-64 bg-muted rounded-lg"></div>;
  }

  const handleCreate = () => {
    if (!newTitle || !newProp || !newMetric) return;
    createQiProject.mutate({ 
      data: { title: newTitle, propertyId: parseInt(newProp, 10), metricKey: newMetric } 
    }, {
      onSuccess: () => {
        setIsDialogOpen(false);
        setNewTitle("");
        setNewProp("");
        setNewMetric("");
        queryClient.invalidateQueries({ queryKey: getListQiProjectsQueryKey() });
      }
    });
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'on_track': return <CheckCircle2 className="h-5 w-5 text-emerald-500" />;
      case 'at_risk': return <AlertTriangle className="h-5 w-5 text-amber-500" />;
      case 'off_track': return <AlertCircle className="h-5 w-5 text-rose-500" />;
      case 'completed': return <CheckCircle2 className="h-5 w-5 text-blue-500" />;
      default: return null;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Quality Improvement</h1>
          <p className="text-muted-foreground mt-1">Guided DMAIC projects to systematically resolve performance gaps.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              New Project
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Start Improvement Project</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Project Title</label>
                <Input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="e.g. Reduce Check-in wait times" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Property</label>
                <Select value={newProp} onValueChange={setNewProp}>
                  <SelectTrigger><SelectValue placeholder="Select Property" /></SelectTrigger>
                  <SelectContent>
                    {(properties ?? []).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Target Metric</label>
                <Select value={newMetric} onValueChange={setNewMetric}>
                  <SelectTrigger><SelectValue placeholder="Select Metric" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nps">NPS</SelectItem>
                    <SelectItem value="problemResolution">Problem Resolution</SelectItem>
                    <SelectItem value="cleanliness">Cleanliness</SelectItem>
                    <SelectItem value="gri">Global Review Index</SelectItem>
                    {(indicators ?? []).map((ind) => (
                      <SelectItem key={ind.key} value={`indicator:${ind.key}`}>{ind.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleCreate} disabled={!newTitle || !newProp || !newMetric}>Create Project</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {projects.map(project => (
          <Card key={project.id} className="flex flex-col hover-elevate transition-shadow">
            <CardHeader className="pb-4">
              <div className="flex justify-between items-start">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-semibold px-2 py-1 rounded bg-secondary text-secondary-foreground uppercase tracking-wider">
                    {project.phase} Phase
                  </span>
                  {getStatusIcon(project.status)}
                </div>
              </div>
              <CardTitle className="text-xl line-clamp-2 leading-tight">{project.title}</CardTitle>
              <p className="text-sm text-muted-foreground mt-2 font-medium">{project.propertyName}</p>
            </CardHeader>
            <CardContent className="flex-1">
              <div className="bg-muted/50 rounded-md p-3 mb-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Metric</p>
                  <p className="font-medium text-sm">{project.metricLabel}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Baseline → Target</p>
                  <p className="font-medium text-sm">
                    {formatNumber(project.baseline)} → {formatNumber(project.target)}
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter className="pt-0 border-t mt-auto px-6 py-4 bg-muted/20">
              <div className="flex justify-between w-full items-center">
                <p className="text-xs text-muted-foreground">Owner: {project.ownerName || 'Unassigned'}</p>
                <Link href={`/quality/${project.id}`}>
                  <Button variant="secondary" size="sm">Open Workbook</Button>
                </Link>
              </div>
            </CardFooter>
          </Card>
        ))}
        {projects.length === 0 && (
          <div className="col-span-full py-16 text-center text-muted-foreground border-2 border-dashed rounded-lg bg-card">
            <FolderKanban className="h-12 w-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <p className="text-lg font-medium">No active improvement projects.</p>
            <p className="text-sm mt-1">Start a DMAIC project to structurally address underperforming areas.</p>
          </div>
        )}
      </div>
    </div>
  );
}