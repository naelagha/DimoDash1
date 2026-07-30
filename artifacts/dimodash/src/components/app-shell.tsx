import { Link, useLocation } from "wouter";
import { useGetCurrentUser, useLogout, useListAreas, getListAreasQueryKey, useGetDataStatus, useClearSampleData } from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Activity, Building, LayoutDashboard, Settings, MessageSquare, Utensils, Waves, FolderKanban, UploadCloud, LogOut, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/properties", label: "Properties", icon: Building },
  { href: "/sentiment", label: "Sentiment", icon: MessageSquare },
  { href: "/restaurants", label: "Restaurants", icon: Utensils },
  { href: "/facilities", label: "Facilities", icon: Waves },
  { href: "/responses", label: "Responses", icon: Activity },
  { href: "/quality", label: "Quality Improvement", icon: FolderKanban },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const { data: user } = useGetCurrentUser();
  const { data: areas } = useListAreas({ query: { enabled: user?.role === 'admin', queryKey: getListAreasQueryKey() } });
  const { data: dataStatus } = useGetDataStatus();
  const logout = useLogout();
  const clearSampleData = useClearSampleData();
  const queryClient = useQueryClient();

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        setLocation('/login');
        queryClient.clear();
      }
    });
  };

  const handleClearSampleData = () => {
    clearSampleData.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries();
      }
    });
  };

  // Get current area filter from URL
  const searchParams = new URLSearchParams(window.location.search);
  const currentAreaId = searchParams.get('areaId') || 'all';

  const handleAreaChange = (val: string) => {
    const url = new URL(window.location.href);
    if (val === 'all') {
      url.searchParams.delete('areaId');
    } else {
      url.searchParams.set('areaId', val);
    }
    // We update via history pushState to avoid full re-render, then wouter location
    window.history.pushState({}, '', url.toString());
    setLocation(url.pathname + url.search);
  };

  const hasSampleData = dataStatus ? dataStatus.sampleSurveys > 0 || dataStatus.sampleReviews > 0 : false;

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-40 w-full border-b bg-card">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 font-bold text-lg text-primary tracking-tight">
              <Activity className="h-5 w-5" />
              DimoDash
            </Link>
            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const isActive = location === item.href || (item.href !== '/' && location.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    )}
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          
          <div className="flex items-center gap-4">
            {hasSampleData && user?.role === 'admin' && (
              <Button variant="outline" size="sm" onClick={handleClearSampleData} className="text-amber-600 border-amber-200 bg-amber-50 hover:bg-amber-100">
                <Trash2 className="h-4 w-4 mr-2" />
                Clear Sample Data
              </Button>
            )}
            
            {user?.role === 'admin' ? (
              <div className="w-48">
                <Select value={currentAreaId} onValueChange={handleAreaChange}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All Areas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Areas</SelectItem>
                    {areas?.map(area => (
                      <SelectItem key={area.id} value={area.id.toString()}>{area.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="text-sm font-medium text-muted-foreground px-3 py-1.5 bg-accent rounded-md">
                {user?.areaName} Area
              </div>
            )}
            
            <div className="h-6 w-px bg-border mx-1" />

            {user?.role === 'admin' && (
              <Link href="/upload" className="text-muted-foreground hover:text-foreground">
                <Button variant="ghost" size="icon" className="h-9 w-9">
                  <UploadCloud className="h-4 w-4" />
                </Button>
              </Link>
            )}
            {user?.role === 'admin' && (
              <Link href="/settings" className="text-muted-foreground hover:text-foreground">
                <Button variant="ghost" size="icon" className="h-9 w-9">
                  <Settings className="h-4 w-4" />
                </Button>
              </Link>
            )}
            
            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>
      <main className="flex-1 container mx-auto p-4 md:p-6 lg:p-8">
        {children}
      </main>
    </div>
  );
}