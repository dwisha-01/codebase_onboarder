import { Link } from 'wouter';
import { useHealth } from '@/lib/queries';
import { cn } from '@/lib/utils';

/** Header link to the status page, worded for people rather than for the server. */
export function SystemBadge() {
  const health = useHealth();
  const state = health.isPending ? 'checking' : health.isError ? 'offline' : health.data.status;
  const label = {
    checking: 'Checking…',
    offline: 'Server offline',
    ok: 'All set',
    degraded: 'Optional setup',
    error: 'Server problem',
  }[state];
  const dot = {
    checking: 'bg-muted-foreground',
    offline: 'bg-destructive',
    ok: 'bg-success',
    degraded: 'bg-warning',
    error: 'bg-destructive',
  }[state];
  return (
    <Link
      href="/system"
      className="text-muted-foreground hover:text-foreground hover:bg-muted flex h-9 items-center gap-2 rounded-md px-2.5 text-sm"
      aria-label={`Status: ${label}. Open the status page.`}
      title="Status"
    >
      <span className={cn('size-2 rounded-full', dot)} aria-hidden="true" />
      <span className="hidden md:inline">{label}</span>
    </Link>
  );
}
