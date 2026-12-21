import * as React from 'react';
import { cn } from '@/lib/utils';

/** Styled native select: accessible and keyboard-friendly on every platform, including phones. */
function Select({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'border-input h-9 rounded-md border bg-transparent px-2 text-sm shadow-xs outline-none',
        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] dark:bg-background',
        className,
      )}
      {...props}
    />
  );
}

export { Select };
