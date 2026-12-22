import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { useState } from 'react';
import { Link, Redirect, Route, Switch } from 'wouter';
import { KeyboardShortcuts } from '@/components/keyboard-shortcuts';
import { SystemBadge } from '@/components/system-badge';
import { ThemeProvider } from '@/components/theme-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Toaster } from '@/components/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AnalysisLayout } from '@/pages/analysis/layout';
import { HomePage } from '@/pages/home';
import { NotFoundPage } from '@/pages/not-found';
import { SystemPage } from '@/pages/system';

export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider delayDuration={200}>
          <div className="min-h-dvh">
            <a
              href="#main"
              className="bg-background sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
            >
              Skip to content
            </a>
            <header className="border-b border-border">
              <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
                <Link
                  href="/"
                  className="flex items-center gap-2 rounded font-semibold whitespace-nowrap"
                >
                  <span
                    aria-hidden="true"
                    className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-md"
                  >
                    <Compass className="size-4" />
                  </span>
                  Codebase Onboarder
                </Link>
                <div className="flex items-center gap-1">
                  <SystemBadge />
                  <KeyboardShortcuts />
                  <ThemeToggle />
                </div>
              </div>
            </header>
            <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
              <Switch>
                <Route path="/" component={HomePage} />
                <Route path="/system" component={SystemPage} />
                <Route path="/analysis/:id">
                  {(params) => <Redirect to={`/analysis/${params.id}/overview`} replace />}
                </Route>
                <Route path="/analysis/:id/:tab">
                  {(params) => <AnalysisLayout key={params.id} id={params.id} tab={params.tab} />}
                </Route>
                <Route component={NotFoundPage} />
              </Switch>
            </main>
            <Toaster />
          </div>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
