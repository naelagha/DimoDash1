import { useGetSettings, getGetSettingsQueryKey, useUpdateSettings, useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";

export default function SettingsPage() {
  const { data: settings, isLoading } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });
  const updateSettings = useUpdateSettings();
  const queryClient = useQueryClient();

  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });

  const [formData, setFormData] = useState<any>({});
  const initRef = useRef(false);

  useEffect(() => {
    if (settings && !initRef.current) {
      setFormData(JSON.parse(JSON.stringify(settings)));
      initRef.current = true;
    }
  }, [settings]);

  if (user && user.role !== "admin") {
    return (
      <Card className="max-w-lg mx-auto mt-16">
        <CardHeader>
          <CardTitle>Settings are admin-only</CardTitle>
          <CardDescription>
            Portfolio configuration is managed by the Corporate Director of Operations. Contact them if a
            target, band, or facility flag needs to change.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (isLoading || !settings || !formData.targets) {
    return <div className="animate-pulse h-64 bg-muted rounded-lg"></div>;
  }

  const handleSave = () => {
    // Coerce numeric inputs
    const payload = {
      reportingPeriod: formData.reportingPeriod,
      targets: {
        npsBands: {
          onTarget: Number(formData.targets.npsBands.onTarget),
          exceeding: Number(formData.targets.npsBands.exceeding),
          outstanding: Number(formData.targets.npsBands.outstanding),
        },
        problemResolutionDefault: Number(formData.targets.problemResolutionDefault),
        responseRate: Number(formData.targets.responseRate),
        responseSlaHours: Number(formData.targets.responseSlaHours),
        amberMarginPct: Number(formData.targets.amberMarginPct),
      }
    };

    updateSettings.mutate({ data: payload as any }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      }
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Settings</h1>
          <p className="text-muted-foreground mt-1">Configure global targets and reporting parameters.</p>
        </div>
        <Button onClick={handleSave} disabled={updateSettings.isPending}>
          <Save className="h-4 w-4 mr-2" />
          Save Settings
        </Button>
      </div>

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Reporting & Global</CardTitle>
            <CardDescription>General dashboard preferences.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Reporting Period</label>
                <Select 
                  value={formData.reportingPeriod} 
                  onValueChange={v => setFormData({...formData, reportingPeriod: v})}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7d">Last 7 Days</SelectItem>
                    <SelectItem value="30d">Last 30 Days</SelectItem>
                    <SelectItem value="90d">Last 90 Days</SelectItem>
                    <SelectItem value="qtd">Quarter to Date</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Amber Margin %</label>
                <Input 
                  type="number" 
                  value={formData.targets.amberMarginPct} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {...formData.targets, amberMarginPct: e.target.value}
                  })} 
                />
                <p className="text-xs text-muted-foreground">Percentage below target to show as amber instead of red.</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>NPS Color Bands</CardTitle>
            <CardDescription>Define the threshold for each status color on the NPS scale (-100 to 100).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
             <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-amber-600">On Target (Amber)</label>
                <Input 
                  type="number" 
                  value={formData.targets.npsBands.onTarget} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {
                      ...formData.targets, 
                      npsBands: {...formData.targets.npsBands, onTarget: e.target.value}
                    }
                  })} 
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-emerald-600">Exceeding (Green)</label>
                <Input 
                  type="number" 
                  value={formData.targets.npsBands.exceeding} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {
                      ...formData.targets, 
                      npsBands: {...formData.targets.npsBands, exceeding: e.target.value}
                    }
                  })} 
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-blue-600">Outstanding (Blue)</label>
                <Input 
                  type="number" 
                  value={formData.targets.npsBands.outstanding} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {
                      ...formData.targets, 
                      npsBands: {...formData.targets.npsBands, outstanding: e.target.value}
                    }
                  })} 
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground pt-2">Anything below "On Target" is colored Red.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Service Recovery SLAs</CardTitle>
            <CardDescription>Expectations for responding to negative feedback.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
             <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Target Response Rate (%)</label>
                <Input 
                  type="number" 
                  value={formData.targets.responseRate} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {...formData.targets, responseRate: e.target.value}
                  })} 
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">SLA Time (Hours)</label>
                <Input 
                  type="number" 
                  value={formData.targets.responseSlaHours} 
                  onChange={e => setFormData({
                    ...formData, 
                    targets: {...formData.targets, responseSlaHours: e.target.value}
                  })} 
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}