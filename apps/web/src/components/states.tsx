import { AlertTriangle, Inbox, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/errors';
import { cn } from '@/lib/utils';

export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const { title, message } = describeError(error);
  return (
    <div
      role="alert"
      className={cn(
        'border-destructive/30 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-4',
        className,
      )}
    >
      <div className="flex items-center gap-2 font-medium">
        <AlertTriangle className="text-destructive size-4" aria-hidden="true" />
        {title}
      </div>
      <p className="text-muted-foreground text-sm">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw aria-hidden="true" /> Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  className,
}: {
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm',
        className,
      )}
    >
      <Inbox className="size-6" aria-hidden="true" />
      <p className="text-foreground font-medium">{title}</p>
      {children}
    </div>
  );
}

export type LoadingShape =
  'cards' | 'list' | 'dashboard' | 'diagram' | 'chat' | 'document' | 'page';

function Lines({ rows }: { rows: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton
          key={i}
          className={cn('h-5', i % 3 === 0 ? 'w-2/3' : i % 3 === 1 ? 'w-full' : 'w-5/6')}
        />
      ))}
    </>
  );
}

/**
 * Placeholder shaped like the content that is loading (so the page does not jump), announced
 * once to screen readers.
 */
export function LoadingBlock({
  rows = 4,
  label = 'Loading',
  shape = 'list',
}: {
  rows?: number;
  label?: string;
  shape?: LoadingShape;
}) {
  let body;
  if (shape === 'cards')
    body = (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  else if (shape === 'dashboard')
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-28 rounded-xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-56 rounded-xl" />
        </div>
      </>
    );
  else if (shape === 'diagram')
    body = (
      <>
        <div className="flex flex-wrap gap-2">
          {[24, 28, 20, 32].map((w, i) => (
            <Skeleton key={i} className="h-9 rounded-lg" style={{ width: `${w * 4}px` }} />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <Skeleton className="h-[60vh] min-h-80 rounded-xl" />
          <Skeleton className="hidden h-[60vh] rounded-xl lg:block" />
        </div>
      </>
    );
  else if (shape === 'chat')
    body = (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="mt-6 h-24 w-full rounded-xl" />
      </div>
    );
  else if (shape === 'document')
    body = (
      <>
        <Skeleton className="h-9 w-64 rounded-lg" />
        <Skeleton className="h-32 rounded-xl" />
        {Array.from({ length: Math.max(2, Math.ceil(rows / 3)) }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        ))}
      </>
    );
  else if (shape === 'page')
    body = (
      <>
        <Skeleton className="h-8 w-72" />
        <div className="flex gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-lg" />
          ))}
        </div>
        <Lines rows={rows} />
      </>
    );
  else body = <Lines rows={rows} />;
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      {body}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
