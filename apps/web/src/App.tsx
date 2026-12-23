import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import { Link, Redirect, Route, Switch, useLocation } from 'wouter';
import { AccountMenu } from '@/components/account-menu';
import { AuthGate } from '@/components/auth-gate';
import { KeyboardShortcuts } from '@/components/keyboard-shortcuts';
import { LogoMark } from '@/components/logo';
import { SystemBadge } from '@/components/system-badge';
import { ThemeProvider } from '@/components/theme-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Toaster } from '@/components/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { meKey, useMe } from '@/lib/auth';
import { isApiError } from '@/lib/errors';
import { useHealth } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { AnalysisLayout } from '@/pages/analysis/layout';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from '@/pages/auth';
import { SettingsPage } from '@/pages/settings';
import { HomePage } from '@/pages/home';
import { NotFoundPage } from '@/pages/not-found';
import { SystemPage } from '@/pages/system';

function HeaderLink({
  href,
  match,
  children,
}: {
  href: string;
  /** Path prefix that also counts as this section (for aria-current). */
  match?: string;
  children: React.ReactNode;
}) {
  const [location] = useLocation();
  const active = match ? location.startsWith(match) : location === href;
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap',
        active ? 'text-foreground bg-muted' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </Link>
  );
}

/** Only servers started with DEMO_MODE have the bundled example analysis. */
function DemoLink() {
  const health = useHealth();
  if (!health.data?.demoMode) return null;
  return (
    <HeaderLink
      href={`/analysis/${DEMO_ANALYSIS_ID}/overview`}
      match={`/analysis/${DEMO_ANALYSIS_ID}`}
    >
      Example
    </HeaderLink>
  );
}

/** Main navigation appears once someone can use the app (signed in, or no accounts needed). */
function Header() {
  const me = useMe();
  const signedIn = !!me.data && (!me.data.authRequired || !!me.data.user);
  return (
    <header className="bg-card border-b border-border">
      <div className="mx-auto flex h-15 max-w-7xl items-center gap-2 px-4">
        <Link
          href="/"
          className="mr-2 flex items-center gap-2.5 rounded-md text-[1.0625rem] font-semibold tracking-tight whitespace-nowrap"
        >
          <LogoMark className="size-7" />
          <span className="hidden sm:inline">Codebase Onboarder</span>
          <span className="sr-only sm:hidden">Codebase Onboarder, home</span>
        </Link>
        {signedIn && (
          <nav aria-label="Main" className="flex items-center gap-1">
            <HeaderLink href="/">
              <span className="sm:hidden">Analyze</span>
              <span className="hidden sm:inline">Analyze a repo</span>
            </HeaderLink>
            <DemoLink />
          </nav>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {signedIn && <SystemBadge />}
          {signedIn && <KeyboardShortcuts />}
          <ThemeToggle />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false } },
    // A session that ended (logged out elsewhere, expired) sends people back to the login page.
    queryCache: new QueryCache({
      onError: (error) => {
        if (isApiError(error, 'login_required')) void client.invalidateQueries({ queryKey: meKey });
      },
    }),
  });
  return client;
}

export function App() {
  const [queryClient] = useState(createQueryClient);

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
            <Header />
            <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
              <AuthGate>
                <Switch>
                  <Route path="/login" component={LoginPage} />
                  <Route path="/signup" component={SignupPage} />
                  <Route path="/forgot-password" component={ForgotPasswordPage} />
                  <Route path="/reset-password" component={ResetPasswordPage} />
                  <Route path="/settings" component={SettingsPage} />
                  <Route path="/" component={HomePage} />
                  <Route path="/system" component={SystemPage} />
                  <Route path="/analysis/:id">
                    {(params) => <Redirect to={`/analysis/${params.id}/overview`} replace />}
                  </Route>
                  {/* Sections that moved: Modules is the folder view of Architecture; Search was removed. */}
                  <Route path="/analysis/:id/modules">
                    {(params) => (
                      <Redirect to={`/analysis/${params.id}/architecture?view=folders`} replace />
                    )}
                  </Route>
                  <Route path="/analysis/:id/search">
                    {(params) => <Redirect to={`/analysis/${params.id}/files`} replace />}
                  </Route>
                  <Route path="/analysis/:id/:tab">
                    {(params) => <AnalysisLayout key={params.id} id={params.id} tab={params.tab} />}
                  </Route>
                  <Route component={NotFoundPage} />
                </Switch>
              </AuthGate>
            </main>
            <Toaster />
          </div>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
