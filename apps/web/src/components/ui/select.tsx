import * as React from 'react';
import { cn } from '@/lib/utils';

/** Styled native select: accessible and keyboard-friendly on every platform, including phones. */
function Select({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'border-input h-9 rounded-md border bg-transparent px-2 text-sm shadow-sm',
        ' dark:bg-background',
        className,
      )}
      {...props}
    />
  );
}

export { Select };
