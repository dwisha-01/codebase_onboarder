import type { ReactNode } from 'react';
import { Redirect, useLocation, useSearch } from 'wouter';
import { LoadingBlock } from '@/components/states';
import { Button } from '@/components/ui/button';
import { PUBLIC_PATHS, safeNext, useMe } from '@/lib/auth';

/**
 * Sends signed-out people to the login page (remembering where they were going) and signed-in
 * people away from it. Does nothing when the server runs without accounts.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const [location] = useLocation();
  const search = useSearch();
  const isPublic = PUBLIC_PATHS.includes(location);

  if (me.isPending) return <LoadingBlock rows={3} label="Checking your session" />;
  if (me.isError)
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-start gap-3 py-16">
        <h1 className="text-2xl font-semibold">The server is not running</h1>
        <p className="text-muted-foreground">
          Start it from the project folder with <code className="font-mono">pnpm dev</code>, then
          try again.
        </p>
        <Button onClick={() => void me.refetch()}>Try again</Button>
      </div>
    );

  const { authRequired, user } = me.data;
  if (!authRequired) return isPublic ? <Redirect to="/" replace /> : <>{children}</>;
  if (!user && !isPublic) {
    const here = `${location}${search ? `?${search}` : ''}`;
    return (
      <Redirect to={here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`} replace />
    );
  }
  if (user && isPublic && location !== '/reset-password')
    return <Redirect to={safeNext(new URLSearchParams(search).get('next'))} replace />;
  return <>{children}</>;
}
