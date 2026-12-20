import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Route, Switch } from 'wouter';
import { ThemeProvider } from '@/components/theme-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { HomePage } from '@/pages/home';
import { NotFoundPage } from '@/pages/not-found';

export function App() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <div className="min-h-dvh">
          <header className="border-b">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
              <Link href="/" className="font-semibold">
                Codebase Onboarder
              </Link>
              <ThemeToggle />
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-8">
            <Switch>
              <Route path="/" component={HomePage} />
              <Route component={NotFoundPage} />
            </Switch>
          </main>
        </div>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
