export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", then a date. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return iso;
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(then).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const OMISSION_TEXT: Record<string, string> = {
  binary: 'it is a binary file',
  too_large: 'it is larger than the per-file size limit',
  generated: 'it looks generated (lock file or generated code)',
  minified: 'it is minified',
  not_utf8: 'it is not valid UTF-8 text',
  total_size_limit: 'the total size limit for the scan was reached',
  ignored_directory: 'this folder is always skipped (dependencies, build output or caches)',
  symlink: 'it is a symbolic link',
  unreadable: 'it could not be read',
  retention_limit: 'the limit for keeping full text was reached (only a preview was kept)',
  kind_not_retained: 'full text is only kept for source, documentation and configuration files',
};

/** Plain-language explanation of why a file (or its full text) was left out. */
export function omissionText(reason: string | null | undefined): string {
  if (!reason) return 'the reason was not recorded';
  return OMISSION_TEXT[reason] ?? reason.replace(/_/g, ' ');
}

/** "1 file", "2 files", "1,234 files". */
export function plural(count: number, word: string, pluralWord = `${word}s`): string {
  return `${formatNumber(count)} ${count === 1 ? word : pluralWord}`;
}
