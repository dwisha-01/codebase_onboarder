import { SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * The side panel every diagram uses for the selected node or edge: same header, close button,
 * spacing and scroll behaviour. Below the lg breakpoint it sits under the diagram.
 */
export function DetailsPanel({
  label,
  title,
  subtitle,
  closeLabel = 'Close details',
  onClose,
  children,
  className,
}: {
  /** Accessible name of the panel. */
  label: string;
  title: ReactNode;
  subtitle?: ReactNode;
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <aside
      aria-label={label}
      className={cn(
        'bg-card flex max-h-[60vh] min-h-0 flex-col overflow-hidden rounded-xl border border-border text-sm shadow-sm lg:max-h-none',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-sm font-semibold break-words">{title}</h3>
          {subtitle && <p className="text-muted-foreground text-xs">{subtitle}</p>}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="-mr-1 shrink-0"
          aria-label={closeLabel}
          title={`${closeLabel} (Esc)`}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-auto px-4 py-3">{children}</div>
    </aside>
  );
}

/** A titled section inside a DetailsPanel. */
export function DetailsSection({
  title,
  label,
  children,
}: {
  title: ReactNode;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{title}</h4>
      {children}
    </section>
  );
}

function useWideScreen(query = '(min-width: 1024px)'): boolean {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : true,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, [query]);
  return wide;
}

/**
 * Diagram filters: open on wide screens, folded behind a "Filters" button on phones and tablets so
 * the diagram itself is visible without scrolling. Shows how many filters are active.
 */
export function FilterPanel({
  active,
  children,
}: {
  /** Number of filters that differ from their defaults. */
  active: number;
  children: ReactNode;
}) {
  const wide = useWideScreen();
  const [open, setOpen] = useState(wide);
  // Follow the screen size when it crosses the breakpoint (state adjusted during render).
  const [lastWide, setLastWide] = useState(wide);
  if (wide !== lastWide) {
    setLastWide(wide);
    setOpen(wide);
  }
  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="group bg-card rounded-xl border border-border"
    >
      <summary className="hover:bg-muted flex cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="size-4" aria-hidden="true" />
        Filters
        {active > 0 && (
          <Badge variant="info" className="tabular-nums">
            {active} active
          </Badge>
        )}
        <span className="text-muted-foreground ml-auto text-xs group-open:hidden">Show</span>
        <span className="text-muted-foreground ml-auto hidden text-xs group-open:inline">Hide</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-border p-3">{children}</div>
    </details>
  );
}
