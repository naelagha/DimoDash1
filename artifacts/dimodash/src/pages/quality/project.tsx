import {
  useGetQiProject,
  getGetQiProjectQueryKey,
  useUpdateQiProject,
  useGetQiControlChart,
  getGetQiControlChartQueryKey,
  getListQiProjectsQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine } from "recharts";
import { useParams, Link } from "wouter";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Save, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const PHASES = ["define", "measure", "analyze", "improve", "control"] as const;
const PHASE_LABELS: Record<string, string> = {
  define: "1. Define",
  measure: "2. Measure",
  analyze: "3. Analyze",
  improve: "4. Improve",
  control: "5. Control",
};
const STATUS_LABELS: Record<string, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
  completed: "Completed",
};

interface Countermeasure {
  action: string;
  owner: string;
  dueDate: string;
  status: string;
  expectedImpact: string;
}

function PhaseIntro({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm text-muted-foreground bg-muted/60 border border-border rounded-lg p-4 leading-relaxed">
      {children}
    </p>
  );
}

export default function QualityProjectPage() {
  const { id } = useParams();
  const projectId = id ? parseInt(id, 10) : 0;
  const { data: project, isLoading } = useGetQiProject(projectId, {
    query: { enabled: !!projectId, queryKey: getGetQiProjectQueryKey(projectId) },
  });
  const { data: controlChart } = useGetQiControlChart(projectId, {
    query: { enabled: !!projectId, queryKey: getGetQiControlChartQueryKey(projectId) },
  });

  const updateProject = useUpdateQiProject();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [phase, setPhase] = useState("define");
  const [status, setStatus] = useState("on_track");
  const [define, setDefine] = useState<any>({});
  const [measure, setMeasure] = useState<any>({});
  const [analyze, setAnalyze] = useState<any>({});
  const [improve, setImprove] = useState<any>({});
  const [control, setControl] = useState<any>({});
  const [activeTab, setActiveTab] = useState("define");
  const initRef = useRef(0);

  useEffect(() => {
    if (project && initRef.current !== project.id) {
      initRef.current = project.id;
      setPhase(project.phase);
      setStatus(project.status);
      setDefine(project.define || {});
      setMeasure(project.measure || {});
      setAnalyze(project.analyze || {});
      setImprove(project.improve || {});
      setControl(project.control || {});
      setActiveTab(project.phase);
    }
  }, [project]);

  const handleSave = (overrides?: { phase?: string; status?: string }) => {
    updateProject.mutate(
      {
        id: projectId,
        data: {
          phase: (overrides?.phase ?? phase) as any,
          status: (overrides?.status ?? status) as any,
          define,
          measure,
          analyze,
          improve,
          control,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetQiProjectQueryKey(projectId) });
          queryClient.invalidateQueries({ queryKey: getListQiProjectsQueryKey() });
          toast({ title: "Project saved", description: "Workbook changes have been stored." });
        },
        onError: () => {
          toast({ title: "Save failed", description: "Could not save the workbook. Try again.", variant: "destructive" as any });
        },
      },
    );
  };

  if (isLoading || !project) {
    return <div className="animate-pulse h-64 bg-muted rounded-lg"></div>;
  }

  const fiveWhys: string[] = Array.isArray(analyze.fiveWhys)
    ? analyze.fiveWhys
    : analyze.fiveWhys
      ? [String(analyze.fiveWhys)]
      : ["", "", "", "", ""];
  const rootCauses: string[] = Array.isArray(analyze.rootCauses) ? analyze.rootCauses : [];
  const countermeasures: Countermeasure[] = Array.isArray(improve.countermeasures)
    ? improve.countermeasures
    : [];
  const sipoc = define.sipoc || {};
  const fishbone = analyze.fishbone || {};
  const heldAtTarget =
    project.currentValue != null && project.target != null
      ? project.currentValue >= project.target
      : null;

  const listField = (label: string, placeholder: string) => ({ label, placeholder });

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/quality">
          <Button variant="ghost" size="icon"><ArrowLeft className="h-5 w-5" /></Button>
        </Link>
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground truncate">{project.title}</h1>
          <p className="text-muted-foreground mt-1">
            {project.propertyName} • {project.metricLabel} — baseline {project.baseline ?? "–"}, target {project.target ?? "–"},
            current {project.currentValue ?? "–"}
            {heldAtTarget != null && (
              <Badge variant="outline" className={`ml-2 ${heldAtTarget ? "text-emerald-600 border-emerald-300" : "text-rose-600 border-rose-300"}`}>
                {heldAtTarget ? "At target" : "Below target"}
              </Badge>
            )}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <Select value={phase} onValueChange={(v) => { setPhase(v); setActiveTab(v); handleSave({ phase: v }); }}>
            <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PHASES.map((p) => <SelectItem key={p} value={p}>{PHASE_LABELS[p]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => { setStatus(v); handleSave({ status: v }); }}>
            <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={() => handleSave()} disabled={updateProject.isPending}>
            <Save className="h-4 w-4 mr-2" />
            Save
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-5 h-12">
          {PHASES.map((p) => (
            <TabsTrigger key={p} value={p} className="h-10">{PHASE_LABELS[p]}</TabsTrigger>
          ))}
        </TabsList>

        {/* DEFINE */}
        <TabsContent value="define" className="space-y-4 mt-6">
          <PhaseIntro>
            Define is where you agree on what the problem actually is. Write it in plain words: what is wrong,
            where, since when, and why it matters. Set a clear goal and mark what is inside and outside the scope
            so the team does not boil the ocean.
          </PhaseIntro>
          <Card>
            <CardHeader><CardTitle>Problem & Goal</CardTitle></CardHeader>
            <CardContent className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Problem Statement</label>
                  <Textarea className="min-h-[120px]" placeholder="What is the problem, where does it occur, and what is the impact on guests?"
                    value={define.problemStatement || ""} onChange={(e) => setDefine({ ...define, problemStatement: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Goal Statement</label>
                  <Textarea className="min-h-[120px]" placeholder="A specific, measurable target with a deadline, e.g. 'Reach NPS ≥ 50 within 90 days.'"
                    value={define.goal || ""} onChange={(e) => setDefine({ ...define, goal: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">In Scope</label>
                  <Textarea placeholder="Processes, departments, and guest segments this project WILL address."
                    value={define.scopeIn || ""} onChange={(e) => setDefine({ ...define, scopeIn: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Out of Scope</label>
                  <Textarea placeholder="What this project will deliberately NOT touch."
                    value={define.scopeOut || ""} onChange={(e) => setDefine({ ...define, scopeOut: e.target.value })} />
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>SIPOC Map</CardTitle>
              <CardDescription>A one-line view of the process: who supplies what, what happens, and who receives the result.</CardDescription>
            </CardHeader>
            <CardContent className="grid md:grid-cols-5 gap-4">
              {[
                ["suppliers", "Suppliers", "Who provides inputs?"],
                ["inputs", "Inputs", "What goes in?"],
                ["process", "Process", "Key steps, start to end"],
                ["outputs", "Outputs", "What comes out?"],
                ["customers", "Customers", "Who receives it?"],
              ].map(([key, label, ph]) => (
                <div key={key} className="space-y-2">
                  <label className="text-sm font-medium">{label}</label>
                  <Textarea className="min-h-[100px]" placeholder={ph}
                    value={sipoc[key] || ""} onChange={(e) => setDefine({ ...define, sipoc: { ...sipoc, [key]: e.target.value } })} />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Team</CardTitle></CardHeader>
            <CardContent className="grid md:grid-cols-3 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">Project Owner</label>
                <Input value={project.ownerName || ""} readOnly className="bg-muted/50" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Sponsor</label>
                <Input value={project.sponsor || ""} readOnly className="bg-muted/50" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Team Members</label>
                <Textarea placeholder="One per line" className="min-h-[40px]"
                  value={Array.isArray(define.team) ? define.team.join("\n") : define.team || ""}
                  onChange={(e) => setDefine({ ...define, team: e.target.value.split("\n") })} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* MEASURE */}
        <TabsContent value="measure" className="space-y-4 mt-6">
          <PhaseIntro>
            Measure establishes the facts before anyone jumps to solutions. Your baseline is calculated
            automatically from the dashboard. Decide what extra data you will collect and define exactly how each
            thing is measured, so two people counting the same thing get the same number.
          </PhaseIntro>
          <Card>
            <CardHeader><CardTitle>Measure Phase</CardTitle></CardHeader>
            <CardContent className="space-y-6">
              <div className="bg-primary/5 border border-primary/20 p-4 rounded-lg flex justify-between items-center">
                <div>
                  <h4 className="font-semibold text-primary">System Baseline</h4>
                  <p className="text-sm text-muted-foreground mt-1">Calculated automatically from {project.metricLabel} history at {project.propertyName}.</p>
                </div>
                <div className="text-2xl font-bold text-primary">{project.baseline?.toFixed(1) ?? "–"}</div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Baseline Notes</label>
                <Textarea placeholder="Context on the baseline: sample size, time window, known caveats."
                  value={measure.baselineNote || ""} onChange={(e) => setMeasure({ ...measure, baselineNote: e.target.value })} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Data Collection Plan</label>
                <Textarea className="min-h-[100px]" placeholder="What will you measure, how often, and who collects it?"
                  value={measure.dataCollectionPlan || measure.dataCollection || ""}
                  onChange={(e) => setMeasure({ ...measure, dataCollectionPlan: e.target.value, dataCollection: undefined })} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Operational Definitions</label>
                <Textarea className="min-h-[100px]" placeholder="Precise definitions, e.g. 'Check-in time = queue join to key handover.'"
                  value={measure.operationalDefinitions || ""} onChange={(e) => setMeasure({ ...measure, operationalDefinitions: e.target.value })} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ANALYZE */}
        <TabsContent value="analyze" className="space-y-4 mt-6">
          <PhaseIntro>
            Analyze digs for the root cause. Ask "why" five times until you reach something you can actually fix.
            Use the fishbone to check every angle, and pull evidence from the Sentiment page — the top negative
            themes for this hotel are strong candidates.
          </PhaseIntro>
          <Card>
            <CardHeader><CardTitle>5 Whys</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {Array.from({ length: Math.max(5, fiveWhys.length) }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-muted-foreground w-16 shrink-0">Why {i + 1}</span>
                  <Input placeholder={i === 0 ? "Why is the metric below target?" : "Why is that?"}
                    value={fiveWhys[i] || ""}
                    onChange={(e) => {
                      const next = [...fiveWhys];
                      while (next.length <= i) next.push("");
                      next[i] = e.target.value;
                      setAnalyze({ ...analyze, fiveWhys: next });
                    }} />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Fishbone (Cause Categories)</CardTitle></CardHeader>
            <CardContent className="grid md:grid-cols-2 gap-6">
              {[
                ["people", "People"],
                ["process", "Process"],
                ["equipment", "Equipment"],
                ["environment", "Environment"],
              ].map(([key, label]) => (
                <div key={key} className="space-y-2">
                  <label className="text-sm font-medium">{label}</label>
                  <Textarea placeholder={`Possible ${label.toLowerCase()}-related causes`}
                    value={fishbone[key] || ""}
                    onChange={(e) => setAnalyze({ ...analyze, fishbone: { ...fishbone, [key]: e.target.value } })} />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Confirmed Root Causes</CardTitle>
              <CardDescription>One per line — only causes backed by evidence, not hunches.</CardDescription>
            </CardHeader>
            <CardContent>
              <Textarea className="min-h-[100px]" placeholder={"Rostering ignores arrival forecast peaks\nInspection cycle starts too late"}
                value={rootCauses.join("\n")}
                onChange={(e) => setAnalyze({ ...analyze, rootCauses: e.target.value.split("\n") })} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* IMPROVE */}
        <TabsContent value="improve" className="space-y-4 mt-6">
          <PhaseIntro>
            Improve turns root causes into countermeasures. Every action needs an owner and a due date — an action
            without an owner is a wish. Pilot on a small scale first, measure the effect, then roll out.
          </PhaseIntro>
          <Card>
            <CardHeader>
              <CardTitle>Countermeasures & Action Plan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {countermeasures.length === 0 && (
                <div className="py-8 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                  No countermeasures yet. Add the first action that attacks a confirmed root cause.
                </div>
              )}
              {countermeasures.map((cm, i) => (
                <div key={i} className="grid md:grid-cols-[2fr_1fr_130px_130px_2fr_40px] gap-3 items-start border border-border rounded-lg p-3">
                  <Input placeholder="Action" value={cm.action || ""}
                    onChange={(e) => { const next = [...countermeasures]; next[i] = { ...cm, action: e.target.value }; setImprove({ ...improve, countermeasures: next }); }} />
                  <Input placeholder="Owner" value={cm.owner || ""}
                    onChange={(e) => { const next = [...countermeasures]; next[i] = { ...cm, owner: e.target.value }; setImprove({ ...improve, countermeasures: next }); }} />
                  <Input type="date" value={cm.dueDate || ""}
                    onChange={(e) => { const next = [...countermeasures]; next[i] = { ...cm, dueDate: e.target.value }; setImprove({ ...improve, countermeasures: next }); }} />
                  <Select value={cm.status || "open"}
                    onValueChange={(v) => { const next = [...countermeasures]; next[i] = { ...cm, status: v }; setImprove({ ...improve, countermeasures: next }); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="open">Open</SelectItem>
                      <SelectItem value="in_progress">In progress</SelectItem>
                      <SelectItem value="done">Done</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input placeholder="Expected impact" value={cm.expectedImpact || ""}
                    onChange={(e) => { const next = [...countermeasures]; next[i] = { ...cm, expectedImpact: e.target.value }; setImprove({ ...improve, countermeasures: next }); }} />
                  <Button variant="ghost" size="icon" onClick={() => setImprove({ ...improve, countermeasures: countermeasures.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              ))}
              <Button variant="outline" onClick={() => setImprove({ ...improve, countermeasures: [...countermeasures, { action: "", owner: "", dueDate: "", status: "open", expectedImpact: "" }] })}>
                <Plus className="h-4 w-4 mr-2" />
                Add Countermeasure
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Pilot</CardTitle></CardHeader>
            <CardContent>
              <Textarea className="min-h-[100px]" placeholder="Where and when will you pilot the change, and how will you judge success?"
                value={improve.pilot || ""} onChange={(e) => setImprove({ ...improve, pilot: e.target.value })} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* CONTROL */}
        <TabsContent value="control" className="space-y-4 mt-6">
          <PhaseIntro>
            Control makes the improvement stick. Write down how the process will be monitored, update the SOP so
            the fix survives staff turnover, and watch the control chart — the metric should hold at or above the
            target line week after week.
          </PhaseIntro>
          <Card>
            <CardHeader>
              <CardTitle>Control Chart — {project.metricLabel}</CardTitle>
              <CardDescription>Weekly values over the last 12 weeks vs target and baseline.</CardDescription>
            </CardHeader>
            <CardContent>
              {controlChart && controlChart.points.some((p) => p.value != null) ? (
                <div className="h-[360px] w-full mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={controlChart.points}>
                      <XAxis dataKey="date" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
                      <Tooltip contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: "8px" }} />
                      {controlChart.target != null && (
                        <ReferenceLine y={controlChart.target} stroke="#10b981" strokeDasharray="3 3" label="Target" />
                      )}
                      {controlChart.baseline != null && (
                        <ReferenceLine y={controlChart.baseline} stroke="#f43f5e" strokeDasharray="3 3" label="Baseline" />
                      )}
                      <Line type="monotone" dataKey="value" stroke="hsl(var(--primary))" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="py-12 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                  Not enough recent data to draw the control chart yet.
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Control Plan</CardTitle></CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">Control Plan</label>
                <Textarea className="min-h-[100px]" placeholder="What gets reviewed, by whom, and what triggers escalation?"
                  value={control.controlPlan || ""} onChange={(e) => setControl({ ...control, controlPlan: e.target.value })} />
              </div>
              <div className="grid md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium">SOP Update</label>
                  <Textarea placeholder="Which standard operating procedures were updated?"
                    value={control.sop || ""} onChange={(e) => setControl({ ...control, sop: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Monitoring Cadence</label>
                  <Select value={control.monitoringCadence || ""} onValueChange={(v) => setControl({ ...control, monitoringCadence: v })}>
                    <SelectTrigger><SelectValue placeholder="How often is the metric reviewed?" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Daily</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
