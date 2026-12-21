import { Link } from 'wouter';
import { useHealth } from '@/lib/queries';
import { cn } from '@/lib/utils';

/** Small header indicator from /healthz; links to the full status page. */
export function SystemBadge() {
  const health = useHealth();
  const state = health.isPending ? 'checking' : health.isError ? 'offline' : health.data.status;
  const label = {
    checking: 'Checking…',
    offline: 'API offline',
    ok: 'Ready',
    degraded: 'Partly ready',
    error: 'Storage error',
  }[state];
  const dot = {
    checking: 'bg-muted-foreground',
    offline: 'bg-destructive',
    ok: 'bg-emerald-500',
    degraded: 'bg-amber-500',
    error: 'bg-destructive',
  }[state];
  return (
    <Link
      href="/system"
      className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-1.5 rounded-md px-2 py-1 text-xs outline-none focus-visible:ring-[3px]"
      aria-label={`System status: ${label}. Open details.`}
    >
      <span className={cn('size-2 rounded-full', dot)} aria-hidden="true" />
      <span className="text-muted-foreground hidden sm:inline">{label}</span>
    </Link>
  );
}
