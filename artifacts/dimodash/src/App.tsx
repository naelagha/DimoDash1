import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/lib/theme-provider';
import { AuthGuard } from '@/components/auth-guard';
import { AppShell } from '@/components/app-shell';
import NotFound from '@/pages/not-found';
import LoginPage from '@/pages/login';
import OverviewPage from '@/pages/overview';
import PropertiesPage from '@/pages/properties';
import SentimentPage from '@/pages/sentiment';
import RestaurantsPage from '@/pages/restaurants';
import FacilitiesPage from '@/pages/facilities';
import ResponsesPage from '@/pages/responses';
import QualityPage from '@/pages/quality/index';
import QualityProjectPage from '@/pages/quality/project';
import UploadPage from '@/pages/upload';
import SettingsPage from '@/pages/settings';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthenticatedRoutes() {
  return (
    <AuthGuard>
      <AppShell>
        <Switch>
          <Route path="/" component={OverviewPage} />
          <Route path="/properties" component={PropertiesPage} />
          <Route path="/sentiment" component={SentimentPage} />
          <Route path="/restaurants" component={RestaurantsPage} />
          <Route path="/facilities" component={FacilitiesPage} />
          <Route path="/responses" component={ResponsesPage} />
          <Route path="/quality" component={QualityPage} />
          <Route path="/quality/:id" component={QualityProjectPage} />
          <Route path="/upload" component={UploadPage} />
          <Route path="/settings" component={SettingsPage} />
          <Route component={NotFound} />
        </Switch>
      </AppShell>
    </AuthGuard>
  );
}

function Router() {
  const [location] = useLocation();
  if (location === '/login') {
    return <LoginPage />;
  }
  return <AuthenticatedRoutes />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
