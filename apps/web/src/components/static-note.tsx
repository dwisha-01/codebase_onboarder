import { Info } from 'lucide-react';
import { STATIC_RELATIONSHIPS_NOTE } from '@onboarder/shared';

/** Reminder that every relationship shown comes from reading code, not running it. */
export function StaticNote({ text = STATIC_RELATIONSHIPS_NOTE }: { text?: string }) {
  return (
    <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
      <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
