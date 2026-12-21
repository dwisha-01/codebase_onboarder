import { Link } from 'wouter';
import { fileHref, type LineRange } from '@/lib/deep-link';
import { cn } from '@/lib/utils';

/** A repository path that opens the Files tab (optionally at a line). */
export function FileLink({
  analysisId,
  path,
  line,
  className,
  children,
}: {
  analysisId: string;
  path: string;
  line?: number | LineRange | null;
  className?: string;
  children?: React.ReactNode;
}) {
  const suffix = typeof line === 'number' ? `:${line}` : line ? `:${line.start}-${line.end}` : '';
  return (
    <Link
      href={fileHref(analysisId, path, line)}
      className={cn(
        'font-mono text-xs break-all text-sky-700 underline-offset-2 hover:underline dark:text-sky-300',
        className,
      )}
    >
      {children ?? `${path}${suffix}`}
    </Link>
  );
}
